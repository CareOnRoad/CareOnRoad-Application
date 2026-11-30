# Phase 0 Research: Mobile Map — Nearby Repair Garages

**Feature**: `specs/023-mobile-map-garage-nearby`
**Date**: 2026-11-28

All findings below were verified against the repository and against Google's live documentation. Sources are cited inline.

---

## R1 — Current repository state (verified by inspection)

### Existing mobile location capability

`apps/mobile/src/lib/location-service.ts` already provides everything the permission flow needs:

| Export | Purpose |
|---|---|
| `ensureLocationPermission()` | Requests foreground permission, returns boolean |
| `isLocationPermissionGranted()` | Read-only check, no dialog |
| `requestLocationPermissionOnce()` | Idempotent request (already-granted returns immediately) |
| `openLocationSettings()` | Opens OS settings via `Linking.openSettings()` |
| `captureCurrentLocation()` | Foreground fix + best-effort reverse geocode; throws `LocationCaptureError` with codes `PERMISSION_DENIED`, `PERMISSION_UNDETERMINED`, `LOCATION_UNAVAILABLE`, `TIMEOUT`, `UNKNOWN` |

**Conclusion**: No new permission primitive is needed. The Map tab reuses these. `captureCurrentLocation()` is the right call because the map tab needs a single fresh fix, not a continuous watch.

### Existing native permissions

`apps/mobile/app.config.ts` already declares:

- `android.permissions`: `ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION`, `POST_NOTIFICATIONS`
- `ios.infoPlist.NSLocationWhenInUseUsageDescription`: "CareOnRoad needs location to find nearby mechanics"

No permission changes are required. `ACCESS_FINE_LOCATION` is already present and is not in `blockedPermissions`.

### Missing dependencies

| Package | Expo 57 bundled version | Installed | Action |
|---|---|---|---|
| `expo-location` | `~57.0.21` | ✅ yes | reuse |
| `react-native-maps` | `1.27.2` | ❌ no | **install** |
| `expo-maps` | `~57.0.4` | ❌ no | not used (see R6) |

### Existing map/key state

- No `react-native-maps` config plugin in `app.config.ts`
- No `android.config.googleMaps.apiKey` anywhere
- `apps/api` has `GOOGLE_ROUTES_API_KEY` (Routes API — a different API and a different key restriction set) but **no** Places key
- `apps/api/.env.example` and `apps/mobile/.env.example` have no Places / Maps SDK variables

### Existing backend pattern to mirror

`apps/api/src/features/route-eta/` is the template for this feature:

```
route-eta.types.ts       — response contracts
route-eta.provider.ts    — provider-neutral interface + error taxonomy
google-routes.provider.ts — concrete adapter (Zod-validated, timeout, error classification)
route-eta.cache.ts       — ExpiringSingleFlightCache (TTL + in-flight dedup)
route-eta.service.ts     — orchestration (authorization → cache → provider → response)
route-eta.route-handlers.ts — Next route orchestration
app/api/v1/assignments/[assignmentId]/route-eta/route.ts — thin route file
```

The new `places` feature folder copies this shape exactly.

### Existing in-house mechanic data

`apps/api/src/server/repositories/contracts/mechanic.repository.ts`:

```ts
export type MechanicProfile = {
  userId: string;
  profileStatus: MechanicProfileStatus;
  isAvailable: boolean;
  serviceRadiusKm: number;
  latestLocation?: GeoPoint;
  locationUpdatedAt?: Date;
  availabilityUpdatedAt: Date;
  ratingAvg: number;
  ratingCount: number;
  serviceTypes: ServiceType[];
  ...
};
```

**Conclusion**: position, availability, and rating aggregates already exist. The in-house markers cost nothing and need no migration.

### Auth model

`authenticateSupabaseRequest(request)` returns `VerifiedSupabaseIdentity` with `subject`. `loadActiveActor(repositories, subject)` resolves roles and active status. The endpoint must reject non-rider roles.

---

## R2 — Google Places API (New) Nearby Search request shape

Source: https://developers.google.com/maps/documentation/places/web-service/nearby-search and the `places.searchNearby` REST reference.

- Endpoint: `POST https://places.googleapis.com/v1/places:searchNearby`
- **Only POST** is supported (unlike the legacy API).
- `includedTypes`: up to 50 Table A types.
- `maxResultCount`: 1–20 (default 20).
- `locationRestriction.circle`: `{ center: { latitude, longitude }, radius }` where radius is in metres and must be `> 0` and `<= 50000`.
- Headers: `X-Goog-Api-Key`, `X-Goog-FieldMask`. The field mask is **required** — omitting it returns an error.
- `languageCode` and `regionCode` control localization. `regionCode` takes a CLDR code; `VN` is appropriate.

Request body shape used by this feature:

```json
{
  "languageCode": "vi",
  "regionCode": "VN",
  "includedTypes": ["car_repair"],
  "maxResultCount": 20,
  "locationRestriction": {
    "circle": { "center": { "latitude": 10.8231, "longitude": 106.6297 }, "radius": 3000 }
  },
  "rankPreference": "POPULARITY"
}
```

### Place type filter

Source: https://developers.google.com/maps/documentation/places/web-service/place-types (Table A)

- `car_repair` **is** a valid Table A type (Automotive group).
- `motorcycle_repair`, `auto_body_workshop`, `vehicle_repair` **do not exist** in Table A and MUST NOT be sent as filters — an unknown type is rejected with `INVALID_ARGUMENT`.

**Decision**: use `includedTypes: ["car_repair"]`. This is the only supported filter for repair shops. Pure motorcycle-only shops may be missing from the provider's taxonomy; the in-house CareOnRoad markers (R1) mitigate that gap.

---

## R3 — Field mask and the cost ceiling

Source: https://developers.google.com/maps/documentation/places/web-service/data-fields and https://developers.google.com/maps/billing-and-pricing/pricing

### Field → SKU mapping (Nearby Search column)

| Field | Nearby Search SKU |
|---|---|
| `id`, `name`, `photos`, `attributions`, `consumerAlert`, `movedPlace`, `movedPlaceId` | Essentials (IDs Only) |
| `displayName`, `formattedAddress`, `shortFormattedAddress`, `location`, `types`, `primaryType`, `primaryTypeDisplayName`, `businessStatus`, `googleMapsUri`, `googleMapsLinks`, `googleMapsTypeLabel`, `iconBackgroundColor`, `iconMaskBaseUri`, `addressComponents`, `subDestinations`, `timeZone`, `utcOffsetMinutes`, `accessibilityOptions`, `openingDate` | **Pro** |
| `rating`, `userRatingCount`, `currentOpeningHours`, `regularOpeningHours`, `nationalPhoneNumber`, `internationalPhoneNumber`, `priceLevel`, `priceRange`, `websiteUri` | **Enterprise** |
| `reviews`, `reviewSummary`, `delivery`, `dineIn`, `takeout`, `goodForChildren`, ... | Enterprise + Atmosphere |

A request is billed at the **highest** SKU among the requested fields.

### Pricing (global list, as of 2026-11-11)

| SKU | Free/month | After free |
|---|---|---|
| Maps SDK for Android (`Maps SDK`) | **Unlimited** | **$0 — free forever** |
| Places API Nearby Search Pro | 5,000 | $32 / 1,000 |
| Places API Nearby Search Enterprise | 1,000 | $35 / 1,000 |
| Places API Nearby Search Enterprise + Atmosphere | 1,000 | $40 / 1,000 |

### The hard cost ceiling

Source: https://developers.google.com/maps/billing-and-pricing/manage-costs

> "To stay within a SKU's monthly free usage cap, divide the free usage cap by 31 (the most days in a month) and round down. Set the result as the daily limit on the quota that counts what the SKU bills for. For example, if a SKU has a 1,000 billable events per month, divide 1,000 by 31 to get about 32.3. A daily limit of 32 keeps usage at or below 992 in any month."

**Decision**: Enterprise field mask + provider-side daily quota of **32** for `Places API (New)`.
- 32 × 31 = 992 ≤ 1,000 free cap → **bill is $0 permanently**.
- When the quota is hit, Google returns `RESOURCE_EXHAUSTED` (HTTP 429). **Quota rejections are not billable** — the cost ceiling is enforced by Google, not by our code.
- The Maps SDK for Android itself is free and unlimited, so the map surface adds no cost.

### Field mask used by this feature

```
places.id,
places.displayName,
places.formattedAddress,
places.location,
places.types,
places.primaryType,
places.primaryTypeDisplayName,
places.businessStatus,
places.googleMapsUri,
places.rating,
places.userRatingCount,
places.currentOpeningHours,
places.nationalPhoneNumber
```

`reviews` and `reviewSummary` are deliberately **excluded** — they would escalate to the Atmosphere tier for data the UI does not render.

### Budget protection in Google Cloud

Beyond the quota, the operator should add Cloud Billing budget alerts at 50% / 90% / 100%. Budgets notify but do not cap; the quota is the hard cap.

---

## R4 — Error taxonomy and mapping

Provider HTTP status → our controlled reason:

| Provider condition | HTTP | Our reason |
|---|---|---|
| Invalid / missing key | 400 / 401 / 403 | `provider_auth` |
| Daily quota exhausted | 429 | `provider_quota` |
| Rate limited (per-minute) | 429 | `provider_rate_limited` |
| Server error | 5xx | `provider_error` |
| Network / DNS | — | `provider_unavailable` |
| Our client timeout | — | `provider_timeout` |
| Body fails Zod parse | 200 | `provider_invalid_response` |
| No API key configured | — | `provider_disabled` |
| `ZERO_RESULTS` | 200 | *(not an error — empty result set)* |

These map onto the API error codes already defined in `apps/api/src/lib/api-error.ts`: `PROVIDER_ERROR`, `RATE_LIMITED`, `INVALID_INPUT`, `INTERNAL_ERROR`.

---

## R5 — API key provisioning (two separate keys)

### Key 1 — Places API (New), server-side, SECRET

- Google Cloud Console → project → **enable billing** → enable **Places API (New)**
- Credentials → Create credentials → API key
- **API restrictions** → Restrict key → select only `Places API (New)`
- **Application restrictions** → IP addresses → backend egress IP(s). If the IP is dynamic, restrict by API only and rely on the per-rider rate limit + daily quota.
- Placement: `apps/api/.env.local` as `GOOGLE_PLACES_API_KEY` — **never** `EXPO_PUBLIC_*`, never committed.

### Key 2 — Maps SDK for Android, client-side, RESTRICTED (not a secret)

- Enable **Maps SDK for Android**
- **API restrictions** → Restrict key → select only `Maps SDK for Android`
- **Application restrictions** → **Android apps** → package `com.careonroad.app` + SHA-1 fingerprint

SHA-1 fingerprints for this repository:

| Certificate | SHA-1 | Source |
|---|---|---|
| Debug | `5E:8F:16:06:2E:A3:CD:2C:4A:0D:54:78:76:BA:A6:F3:8C:AB:F6:25` | `apps/mobile/android/app/debug.keystore` (verified with `keytool`) |
| Release | *(project-specific)* | `keytool -list -v -alias <alias> -keystore <release.keystore>` |

With Play App Signing, the Play Console's "App integrity → App signing" SHA-1 is the one that must be added — it differs from the upload-key fingerprint.

Source: https://developers.google.com/maps/api-security-best-practices — "If you place an application restriction on an API key, you cannot use that key on other platforms."

The Maps SDK key must be embedded in `AndroidManifest.xml` by design. Its protection is the application restriction, not secrecy.

### Cost summary

| Item | Monthly cost |
|---|---|
| Maps SDK for Android | $0 (unlimited free) |
| Places Nearby Search (≤ 32/day via quota) | $0 |
| Provider request volume with 10-min cache | ~1–5/day in practice |

---

## R6 — Map library decision

| | `react-native-maps@1.27.2` | `expo-maps@~57.0.4` |
|---|---|---|
| Expo 57 recommendation | ✅ **officially recommended** (docs.expo.dev/versions/v57.0.0/sdk/map-view) | alpha in SDK 57; stable only from SDK 58 |
| Included in Expo Go | ✅ yes | ❌ no — requires a fresh dev build |
| Custom React markers | ✅ yes | ❌ "React components as custom markers and annotations are not currently supported" |
| iOS | Google Maps or Apple Maps | Apple Maps only |
| iOS minimum | current app target | iOS 18 |

**Decision**: `react-native-maps@1.27.2`.

- It is in Expo Go, so the **existing dev build keeps working** — a critical practical point, because `expo-maps` would force a full rebuild before any testing.
- Custom markers are required by FR-025 (distinct icon per marker category), which `expo-maps` cannot do in SDK 57.
- Config plugin: `["react-native-maps", { "androidGoogleMapsApiKey": "<key>" }]`.
- On Android, set `provider={PROVIDER_GOOGLE}`.

Source: https://docs.expo.dev/versions/v57.0.0/sdk/map-view/ — "Recommended version: 1.27.2". Also note the documented pitfall: `app.json` cannot read env vars, so the key must be injected from `app.config.ts` (which this repo already uses) or written literally.

---

## R7 — Caching and rate limiting design

### Cache key

Rounded coordinate cell + radius bucket:

```
key = `${lat.toFixed(3)}:${lng.toFixed(3)}:${radiusBucket}`
```

`toFixed(3)` ≈ 111m cells at the equator. Two riders within ~110m of each other hit the same cache entry. Radius buckets: `{1000, 2000, 3000, 5000, 10000}` snapped to the nearest bucket so the client can vary radius without exploding the key space.

### TTL

10 minutes (`PLACES_CACHE_TTL_SECONDS`, default 600). A rider who reopens the Map tab within 10 minutes gets a cache hit — zero provider requests. This directly satisfies SC-004 and SC-005.

### Single-flight

Reuse the pattern from `apps/api/src/features/route-eta/route-eta.cache.ts`: a `Map<key, {value, expiresAt}>` plus an `Map<key, Promise>` for in-flight requests. Concurrent identical requests share one provider call.

### Rate limit

60 requests per rider per minute (in-memory, same approach as `InMemoryRateLimiter` in `apps/api/src/lib/rate-limit.ts`). Over the limit → `RATE_LIMITED` with `Retry-After`.

Why 60/min: it is far above any realistic human interaction pattern (a rider cannot pan-search 60 times a minute) but low enough that one rider cannot exhaust the daily quota alone (32/day enforced by Google).

---

## R8 — Mobile deep links

### Directions

```
google.navigation:q=<lat>,<lng>&mode=d
```

`mode=d` (driving). Android's maps application supports `driving` / `bicycling` / `transit` but **no motorcycle navigation mode**, so `bicycling` is not reliably available on all devices.

Fallback when no maps application is installed:

```
https://www.google.com/maps/dir/?api=1&destination=<lat>,<lng>
```

Implementation: try `Linking.canOpenURL` on the app scheme, then `Linking.openURL`; on failure open the web URL.

### Call

```
tel:<nationalPhoneNumber>
```

Only rendered when the provider supplies a phone number (FR-017).

### Opening-hours → open/closed state

The provider's `currentOpeningHours` contains `openNow` plus weekday `periods`. The backend derives a single boolean `is_open`:
- `currentOpeningHours.openNow` present → use it.
- Otherwise, derive from `regularOpeningHours` weekday periods against the current time in the location's timezone — **but only when the weekday periods are unambiguous**. If they are missing or span midnight ambiguously, `is_open` is `null` and the UI shows "—" rather than guessing (FR-010: never fabricate).

The timezone comes from the provider's `timeZone` field when present, else the request's `regionCode` (`Asia/Ho_Chi_Minh` for VN).

---

## R9 — Design system decisions (from `/ui-ux-pro-max`)

Tool output for a mobile location-services map (dials: variance 4, motion 3, density 6):
- **Style**: Minimalism & Swiss — clean, high contrast, dark-mode supported. Fits the project's existing flat, token-driven UI.
- **Pattern**: Funnel / progressive disclosure — the permission explanation is step 1, the map is step 2, the garage list is step 3.
- **Motion**: subtle (3/10) — sheet transitions only, no decorative animation.
- **Density**: standard (6/10) — matches existing app spacing.

Applied rules with their spec requirement:

| Rule | Severity | Applied as |
|---|---|---|
| Maps → Map Text Alternative | Critical | FR-024 — map has an accessible label; the list is the text equivalent |
| Maps → Symbology Not Color Alone | High | FR-025 — distinct icon per marker category |
| Maps → Cluster Dense Map Points | Medium | result count capped at 20 (provider max) |
| Native → Handle permissions | High | FR-004 — check-then-request, never assume granted |
| Lists → FlatList for long lists | High | garage list uses `FlatList`; the "ScrollView with map" anti-pattern is avoided |
| Touch → 44×44 min target | Critical | all list actions and map controls |
| Dark mode → runtime hex tokens | — | `useThemeColors()` for every icon; NativeWind class tokens for every container |

The tool's own color palette was **not** applied — the project already has an established token system (`app/global.css` + `src/lib/theme-tokens.ts`) and the pre-delivery checklist forbids raw hex in components. Existing tokens win.

---

## R10 — Rejected alternatives

| Alternative | Why rejected |
|---|---|
| `expo-maps` | Alpha in SDK 57, not in Expo Go, no custom React markers (R6) |
| Direct client → Places API | Exposes a billable server key in the mobile bundle; no cache, no rate limit, no stable contract |
| Places API (Legacy) | Cannot be enabled for new cloud projects since October 2026 |
| Requesting `reviews` | Escalates to Enterprise + Atmosphere ($40/1,000) for data the UI does not show |
| Database table for garages | Requires a migration, adds staleness, and no offline/history use case exists |
| `@gorhom/bottom-sheet` | New dependency; the repo rule is not to add dependencies without asking, and two snap points are trivially done with `Animated` |
| Free-text search / filter chips | Out of scope per the spec; each added interaction is another provider request |
| Auto-search on pan | Burns provider quota on every pan gesture; explicit "search this area" is used instead |

---

## R11 — Open items requiring operator action

These block **production** data but NOT code completion. The feature ships in the "not configured" state until they are done.

1. Create a Google Cloud project with billing enabled.
2. Enable `Places API (New)`; create the server key; set `GOOGLE_PLACES_API_KEY` in `apps/api/.env.local`.
3. Enable `Maps SDK for Android`; create the client key with the package + SHA-1 restriction; set `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` in `apps/mobile/.env`.
4. Set the `Places API (New)` daily quota to **32** in the Cloud Console.
5. Add Cloud Billing budget alerts at 50% / 90% / 100%.
6. Add the release-certificate SHA-1 to the Maps SDK key when preparing a Play release.
