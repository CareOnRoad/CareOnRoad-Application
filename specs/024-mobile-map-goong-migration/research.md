# Research: Goong Maps + MapLibre Migration

**Feature**: `specs/024-mobile-map-goong-migration`
**Date**: 2026-12-01

## 1. Goong API surface (verified against official docs + live probes)

### 1.1 Endpoints

| Purpose | Endpoint | Method |
|---|---|---|
| Place autocomplete | `https://rsapi.goong.io/v2/place/autocomplete` | GET |
| Place detail | `https://rsapi.goong.io/v2/place/detail` | GET |
| Directions | `https://rsapi.goong.io/v2/direction` | GET |
| Raster tile | `https://tiles.goong.io/{z}/{x}/{y}.png?api_key=` | GET |
| Vector style | `https://tiles.goong.io/assets/goong_map_web.json?api_key=` | GET |

Live probes without a key returned `403` with `API_KEY_INVALID` for both `tiles.goong.io` and `rsapi.goong.io`, confirming the hosts and paths.

### 1.2 Autocomplete v2

Query parameters (from the official v2 documentation):

| Parameter | Meaning |
|---|---|
| `input` | required, search text |
| `location` | preferred search coordinate (`lat,lng`) |
| `limit` | max results, default 5 |
| `radius` | search radius — **the docs state "đơn vị km. Mặc định là 50" but the example shows `2000`** |
| `more_compound` | include district/commune/province breakdown |
| `has_deprecated_administrative_unit` | include pre-merger administrative names |
| `origin` | sorts suggestions by proximity **and adds `distance_meters` to each prediction** |

Response shape (`predictions[]`):

```jsonc
{
  "description": "298 Ngọc Lâm, Bồ Đề, Hà Nội",
  "place_id": "lqtHcLCBkwdsi...",
  "reference": "lqtHcLCBkwdsi...",
  "structured_formatting": { "main_text": "298 Ngọc Lâm", "secondary_text": "Bồ Đề, Hà Nội" },
  "has_children": false,
  "plus_code": { "compound_code": "+69NYS ...", "global_code": "LOEJ+69NYS" },
  "compound": { "commune": "Bồ Đề", "province": "Hà Nội" },
  "terms": [ { "offset": 0, "value": "298 Ngọc Lâm" } ],
  "types": [ "house_number" ],
  "distance_meters": null,
  "deprecated_description": "...",
  "deprecated_compound": { "district": "Long Biên", "commune": "Ngọc Lâm", "province": "Hà Nội" }
}
```

Two facts drive the design:

1. **`origin` is the only way to get `distance_meters`.** Without it the field is `null`, and the backend must fall back to a locally computed straight-line distance.
2. **`compound` carries the current administrative units** (`commune`, `province`), which is exactly the "đơn vị hành chính mới" requirement. The `has_deprecated_administrative_unit=false` default means no pre-merger names leak into the app.

### 1.3 Place Detail v2

Query: `place_id` (required), `api_key` (required), `has_deprecated_administrative_unit` (optional).

**Documented response fields — and this is the critical finding:**

```jsonc
{
  "result": {
    "place_id": "ceemb00pVO95...",
    "formatted_address": "2/31 Ngô Gia Khảm, Bồ Đề, Hà Nội",
    "geometry": { "location": { "lat": 21.048178407, "lng": 105.876876580 } },
    "name": "2/31 Ngô Gia Khảm"
  },
  "status": "OK"
}
```

There is **no** `phone_number`, **no** `rating`, **no** `rating_count`, **no** `opening_hours` / `open_now`, and **no** `types` in the documented payload. The v1 documentation mentions "giá cả, đánh giá, thời gian hoạt động và thông tin liên hệ" in prose, but the v1 example response carries only the same five fields. Conclusion: the fields the current UI renders (call button, star rating, open/closed chip) **cannot be sourced from Goong** as documented.

Consequence → the contract must be capability-based (plan D3 / FR-015) instead of hard-coded nullable fields.

### 1.4 Directions v2

Query: `origin`, `destination` (both `lat,lng`), `vehicle`, `api_key`, optional `alternatives`.

Response:

```jsonc
{
  "routes": [
    {
      "bounds": { "northeast": {...}, "southwest": {...} },
      "legs": [
        {
          "distance": { "text": "2.83 km", "value": 2828 },
          "duration": { "text": "22 giờ 10 phút", "value": 79799 },
          "steps": [ ... ],
          "start_address": "...",
          "end_address": "...",
          "start_location": { "lat": ..., "lng": ... },
          "end_location": { "lat": ..., "lng": ... }
        }
      ],
      "overview_polyline": { "points": "mtm_C{cudSG@eAfDc@xAq@..." },
      "warnings": [],
      "waypoint_order": []
    }
  ]
}
```

`vehicle` accepts `car | bike | motorcycle | truck`. `motorcycle` is the correct value for this product.

### 1.5 Polyline format

Goong's `overview_polyline.points` uses the **standard Google encoded-polyline algorithm** (5-bit chunks, `value - 63`, signed zigzag deltas, `1e-5` precision). Goong's own JavaScript sample decodes it with the classic `decodePolyline` function, and the Goong Android sample uses `LineString.fromPolyline(geometry, 5)` — the same precision factor as Google's. So a single standard decoder works; no Goong-specific format handling is needed.

**Important difference from Google**: Goong's Directions response nests `overview_polyline` **inside `routes[0]`**, and the polyline is the *route geometry*, not a separate `polyline.encoded` field.

### 1.6 Map styles

Goong publishes these style URLs (all take `?api_key=<Maptiles Key>`):

| Style | URL |
|---|---|
| Street (full icons) | `https://tiles.goong.io/assets/goong_map_web.json` |
| Street (fewer icons) | `https://tiles.goong.io/assets/goong_map_highlight.json` |
| Dark | `https://tiles.goong.io/assets/goong_map_dark.json` |
| Satellite | `https://tiles.goong.io/assets/goong_satellite.json` |
| Light | `https://tiles.goong.io/assets/goong_light_v2.json` |

Plus navigation styles `navigation_day.json` / `navigation_night.json`.

A dark style exists → the app can render a genuinely dark basemap instead of a tinted light one. This changed the recommendation from "custom minimal raster style" to "official vector styles, swapped by theme".

### 1.7 Keys

Goong issues **two** key types from `account.goong.io` → Overview → API Key → Create Key:

| Key type | Used for | Free allowance |
|---|---|---|
| **Maptiles Key** | map view only (style + tile URLs) | ~1.000 map loads/month (one key doc says ~1.000/month, another says 30.000/month for REST and ~1.000 for Maptiles) |
| **API Key** | all REST services (autocomplete, detail, directions) | 30.000/month |

Both support URL restrictions, which return `403` for disallowed origins.

**Consequence**: the Maptiles Key must reach the client (it is embedded in the style URL the map view fetches). It is a client-side key by construction, protected by Goong's own restrictions — exactly like a Maps SDK key. The REST API Key must stay backend-only.

### 1.8 Rate limits

REST: 30.000 requests/month (≈1.000/day), 5 req/s. Over-limit requests return HTTP 429.

---

## 2. MapLibre React Native (the map engine)

### 2.1 Version and requirements

`@maplibre/maplibre-react-native` **11.5.2** is the latest published version.

Peer dependencies: `expo >= 54`, `react >= 19.1`, `react-native >= 0.80`, `@types/geojson ^7946.0.0`.

Repo state: Expo 57.0.28 ✅, React 19.2.3 ✅, RN 0.86.3 ✅, `newArchEnabled=true` ✅.

### 2.2 Hard constraints

| Constraint | Implication for this repo |
|---|---|
| **v11 supports only the New Architecture** | satisfied — `newArchEnabled=true` in `android/gradle.properties` |
| **Not part of Expo SDK** → cannot run in Expo Go | the Map tab needs a dev build; repo already has `expo-dev-client` ~57.0.20 and the `development` EAS profile has `developmentClient: true` |
| Android API level ≥ 23 | repo pins `android.minSdkVersion=24` ✅ |
| Needs a development build / `expo run:android` | `eas.json` development profile already targets `developmentClient: true` |

### 2.3 Native integration with a committed `android/` folder

The MapLibre package ships its own Expo config plugin (`app.plugin.js` → `withMapLibre`). Reading its source:

- **Android**: the plugin only writes `org.maplibre.reactnative.*` entries into `android/gradle.properties` (native version, variant, plugin version, turf version, okhttp version, location engine). It writes **no** manifest or Gradle file.
- **iOS**: the plugin adds `$MLRN.post_install(installer)` to the generated `Podfile` and sets Podfile global variables. Required for a future iOS prebuild; irrelevant today (no `ios/` folder).

MapLibre's `android/build.gradle` resolves its versions through `getExtOrIntegerDefault(name)`, which **prefers `rootProject.ext`** and only falls back to the `org.maplibre.reactnative.*` project properties. `rootProject.ext` is populated by Expo's `ExpoRootProjectPlugin` from the Expo version catalog:

| Property | Expo 57 catalog | MapLibre default | Verdict |
|---|---|---|---|
| `minSdkVersion` | 24 | 24 | match |
| `compileSdkVersion` | 36 | 35 | Expo wins (36 ≥ 35) |
| `targetSdkVersion` | 36 | 34 | Expo wins (36 ≥ 34) |
| `ndkVersion` | 27.1.12297006 | 27.1.12297006 | match |

`android/settings.gradle` already runs `expoAutolinking.useExpoVersionCatalog()` and `android/app/build.gradle` already runs `autolinkLibrariesWithApp()`, so the MapLibre Android module is picked up automatically. **No native file needs to change**, and nothing may depend on `expo prebuild` running (EAS Build skips it when `android/` is committed).

The MapLibre plugin is still registered in `app.config.ts` so that a future iOS prebuild produces a correct Podfile.

### 2.4 API differences from `react-native-maps` (v11 migration notes)

| `react-native-maps` | MapLibre v11 |
|---|---|
| `MapView initialRegion` / `animateToRegion` | `Map mapStyle` + `<Camera center zoom />` and `cameraRef.current.easeTo({ center: [lng, lat], duration })` |
| `<Marker coordinate={{latitude, longitude}}>` | `<Marker lngLat={[lng, lat]}>` (array, lng first) |
| `anchor={{ x: 0.5, y: 0.5 }}` | `anchor="center" \| "top" \| ...` (string) |
| `onRegionChangeComplete` | `onRegionDidChange` (payload in `event.nativeEvent`) |
| `showsUserLocation` | `<UserLocation accuracy heading />` |
| `tracksViewChanges` | not needed — MapLibre markers re-render natively |
| `PointAnnotation` | renamed `ViewAnnotation` |
| `Camera centerCoordinate` / `zoomLevel` / `animationDuration` / `animationMode` | renamed `center` / `zoom` / `duration` / `easing` (`"fly"` / `"ease"`) |
| `Layer sourceID` / `sourceLayerID` | `source` / `source-layer` |
| `Images nativeAssetImages` | unified `images` prop |

`Marker` in v11 requires exactly one React element child and supports `id`, `anchor` (string), `offset` (`[x, y]`), `onPress`, `selected`.

### 2.5 Drawing a route line

`GeoJSONSource` + `LineLayer` (or `ShapeSource`) with the decoded `[lng, lat]` coordinates. The layer must be inserted below the first symbol layer so street labels stay readable — the standard MapLibre pattern.

---

## 3. Current code that must change (verified by reading the files)

### 3.1 Backend — `apps/api/src/features/places/`

| File | What it holds today | Change |
|---|---|---|
| `places.types.ts` | `PlacesProviderPlace` with hard nullable `rating`/`ratingCount`/`isOpen`/`phoneNumber`/`googleMapsUri`; `NearbyGarage` with the same hard nullables | capability-based shapes + `maps_uri` rename + `mock` flag |
| `places.provider.ts` | `PlacesProvider.source: "google_places" \| "none"` | add `"goong"` (and keep the others) |
| `places.schemas.ts` | `googleNearbySearchResponseSchema` | add Goong autocomplete + detail schemas |
| `places.service.ts` | `ProviderSnapshot` type, `toGarages()` mapping hard nullables | capability-based mapping; keep cache/rate-limit/mechanic-merge unchanged |
| `places.cache.ts` | `ExpiringSingleFlightCache` + `placesCacheKey` | unchanged; reuse the primitive for directions |
| `places.route-handlers.ts` | `createPlacesProviderFromEnv()` wiring, `defaultCache`, `defaultRateLimiter` | provider factory switches to Goong by default; add the directions route wiring |
| `google-places.provider.ts` | the Google adapter | kept as a non-default fallback (reversible switch) |
| `app/api/v1/places/nearby/route.ts` | thin route | unchanged |
| `app/api/v1/places/directions/route.ts` | — | NEW thin route |

`isCacheablePlacesSnapshot` already encodes the rule that a provider failure must not be cached — that behaviour carries over unchanged.

### 3.2 Mobile — `apps/mobile/`

| File | What it holds today | Change |
|---|---|---|
| `package.json` | `react-native-maps: 1.27.2` | add `@maplibre/maplibre-react-native@11.5.2` + `@types/geojson`; keep `react-native-maps` for rollback (FR-033) |
| `app.config.ts` | `react-native-maps` plugin, `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` propagation | add the MapLibre plugin + `EXPO_PUBLIC_GOONG_MAPTILES_KEY` propagation; stop requiring the Google Maps key |
| `src/lib/config.ts` | `googleMapsApiKey`, `isMapConfigured()` | `goongMapTilesKey`, `isMapConfigured()` reads it |
| `src/components/map/garage-map.tsx` | `react-native-maps` `MapView` + `Marker` + `PROVIDER_GOOGLE` | rewritten against MapLibre |
| `src/components/map/garage-marker.tsx` | icon+color marker view | unchanged (the rules it encodes are still correct) |
| `src/components/map/garage-sheet.tsx` + `.logic.ts` | 3 snap points, real height change, reanimated | unchanged; protected by tests |
| `src/components/map/garage-card.tsx` | renders rating row / call button / open chip from hard nullable fields | render each affordance only when the field is present |
| `src/lib/places-service.ts` | `NearbyGarage` with hard nullables, `google_maps_uri` | capability-based type + `maps_uri` |
| `src/lib/map-directions.ts` | `buildDirectionsUrl`, `buildWebDirectionsUrl`, `openDirections`, `openDialer` | keep; add the `maps_uri` opener |
| `app/rider/(tabs)/map.tsx` | wires `GarageMap` + `GarageSheet` | add the directions hook + route overlay |
| `src/hooks/use-nearby-garages.ts` | permission + search hook | unchanged |
| `android/app/build.gradle` | `manifestPlaceholders = [googleMapsApiKey: ...]` | keep or remove per FR-016 decision; the Google Maps meta-data is only meaningful while `react-native-maps` is present |
| `android/app/src/main/AndroidManifest.xml` | `com.google.android.geo.API_KEY` placeholder | keep (harmless) or remove; **must not** break the native gate |
| `scripts/check-android-prebuild.cjs` | asserts the Google Maps manifest placeholder + gradle injection | extend: assert MapLibre is autolinkable and the Google Maps key is optional |
| `src/lib/__tests__/map-config.test.mts` | asserts the Google Maps placeholder chain | rewrite for Goong |

### 3.3 Environment files

`apps/api/.env.example` lines 86-118 hold the `GOOGLE_PLACES_*` block. `apps/mobile/.env.example` holds a long `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` block. Both need a Goong section; neither may contain a real value.

---

## 4. Open items that require a real Goong key

These cannot be settled from the documentation alone. Each is isolated behind a single named constant or a single function so the fix is one line.

| # | Item | Where it will live | How it will be settled |
|---|---|---|---|
| 1 | `radius` unit of Autocomplete (km vs metres) | `apps/api/src/features/places/goong-places.provider.ts` → `GOONG_AUTOCOMPLETE_RADIUS_KM` | one live call with a known radius, compare the returned `distance_meters` spread |
| 2 | Whether `place/detail` really omits phone / rating | same file → the detail schema | one live call per place id; if fields appear, add them to the capability list |
| 3 | Whether `distance_meters` is populated when `origin` is passed | same file | one live call |
| 4 | Whether `vehicle=motorcycle` is accepted | `goong-directions.provider.ts` | one live call; the adapter already falls back to `car` |
| 5 | The exact style URL that renders correctly with the Maptiles Key | `apps/mobile/src/lib/goong-map-style.ts` | one style load in a dev build |

Item 1 is the one with real user impact, which is why the provider keeps the radius as a named constant with an explicit unit comment rather than an inline literal.

---

## 5. Rejected alternatives

| Alternative | Why rejected |
|---|---|
| Keep `react-native-maps` and only swap the backend to Goong | The basemap would still be Google; the sovereignty requirement is not met; the Goong tile data cannot be rendered by `react-native-maps` |
| `react-native-webview` + `goong-js` | No native touch/gesture integration, no MapLibre markers, hard dark mode, and it cannot reuse the existing marker icon/color rules |
| Goong SDK for Android (`com.goong:goong-map-sdk`) | A different UI framework; the marker design and the existing MapLibre-free architecture would be duplicated; also it is Mapbox-based under the hood |
| Call Goong directly from the mobile app for autocomplete | The REST API Key would enter the mobile bundle; no server-side cache, rate limit, or normalization |
| Keep the fixed nullable contract and fill `rating: null`, `phone_number: null` | That encodes "unknown" and "not rated" as the same thing, and forces another breaking contract change on the next provider swap |
| Remove `react-native-maps` from `package.json` immediately | The user asked to keep it for a fast rollback; the source stops importing it either way (FR-033) |
| Use Goong for the "Bắt đầu dẫn đường" deep link | Turn-by-turn voice guidance is materially better in Google Maps for Vietnamese riders, and it costs no Goong quota |
| Migrate `route-eta` to Goong at the same time | Out of the agreed scope; `GOOGLE_ROUTES_API_KEY` is already configured and works |
