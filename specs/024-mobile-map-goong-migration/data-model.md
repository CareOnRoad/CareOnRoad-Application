# Data Model: Goong Map Migration

**Feature**: `specs/024-mobile-map-goong-migration`

All shapes are JSON-serializable. `snake_case` on the wire, `camelCase` in TypeScript source.

## 1. Backend provider layer (`apps/api/src/features/places/`)

### 1.1 `PlacesProviderPlace` — capability-based

The provider normalizes whatever it actually received. A field the provider did not supply is **absent**, not `null`.

```ts
export type PlacesProviderPlace = {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  /** Present only when the provider supplied an address. */
  address?: string;
  /** Present only when the provider supplied a rating (0..5). */
  rating?: number;
  /** Present only when the provider supplied a rating count. */
  ratingCount?: number;
  /** Present only when the provider supplied an open/closed state. */
  isOpen?: boolean;
  /** Present only when the provider supplied a phone number. */
  phoneNumber?: string;
  /** Device maps-app deep link. Present when the backend could build one. */
  mapsUri?: string;
  /** Provider-specific type token, when the provider exposes one. */
  primaryType?: string;
  /** Provider-reported distance from the search origin, when the provider computed one. */
  distanceMeters?: number;
};
```

### 1.2 `PlacesProvider` interface (extended)

```ts
export interface PlacesProvider {
  readonly source: "goong" | "google_places" | "mock" | "none";
  searchNearby(input: PlacesProviderInput): Promise<PlacesProviderResult>;
}
```

`source` widens from `"google_places" | "none"` to include `"goong"` and `"mock"`. The service never branches on `source`; it only records it for diagnostics.

### 1.3 `PlacesProviderInput` (unchanged)

```ts
export type PlacesProviderInput = {
  latitude: number;
  longitude: number;
  radiusMeters: number;
};
```

## 2. Wire contract — `GET /api/v1/places/nearby`

### 2.1 `NearbyGarage` (capability-based)

```jsonc
{
  "id": "lqtHcLCBkwdsiW1Vllir7TVywQSWmXb-wSLNMUnRxvY2i1WY0d1qP1HOnai6IYLfTcKA",
  "name": "Tiệm sửa xe Minh Phát",
  "latitude": 10.8251,
  "longitude": 106.6311,
  "distance_meters": 245,

  // Optional fields — present ONLY when the active provider supplied them.
  "address": "123 Nguyễn Văn Cừ, Quận 5, TP. Hồ Chí Minh",
  "rating": 4.6,
  "rating_count": 128,
  "is_open": true,
  "phone_number": "+84901234567",
  "maps_uri": "google.navigation:q=10.8251,106.6311&mode=d",
  "primary_type": "establishment",

  // Which optional fields this object actually carries.
  "fields": ["address", "distance_meters", "maps_uri"]
}
```

Invariants:

- `id`, `name`, `latitude`, `longitude`, `distance_meters`, `fields` are **always present**.
- `distance_meters` is always a number: the provider-reported distance when available, otherwise the locally computed straight-line distance.
- `rating` is never defaulted to `0`; `rating_count` is never defaulted to `0`; `is_open` is never defaulted to `false`.
- `fields` lists the optional keys that are present, so a client can render affordances without probing for `undefined`.

### 2.2 `NearbyGarageResult`

```jsonc
{
  "center": { "latitude": 10.8231, "longitude": 106.6297 },
  "radius_meters": 3000,
  "garages": [ /* NearbyGarage[] */ ],
  "mechanics": [ /* CareOnRoadMechanicMarker[] — unchanged */ ],
  "provider_status": "available",
  "provider_message": null,
  "cached": false,
  "mock": false,
  "generated_at": "2026-12-01T09:40:00.000Z"
}
```

New field: `mock` (boolean, always present). `true` only when the response came from the mock provider.

`provider_status` keeps the existing union: `available | disabled | quota_exceeded | rate_limited | timeout | unavailable | invalid_response`.

## 3. Wire contract — `GET /api/v1/places/directions`

### 3.1 Request

| Query | Type | Required | Notes |
|---|---|---|---|
| `from_lat` | number, -90..90 | yes | rider / origin latitude |
| `from_lng` | number, -180..180 | yes | rider / origin longitude |
| `to_lat` | number, -90..90 | yes | destination latitude |
| `to_lng` | number, -180..180 | yes | destination longitude |
| `vehicle` | enum | no | `motorcycle` (default) \| `car` |

The route accepts `vehicle` so the fallback is visible to the client instead of being a silent downgrade. The default is `motorcycle`.

### 3.2 Response

```jsonc
{
  "origin": { "latitude": 10.8231, "longitude": 106.6297 },
  "destination": { "latitude": 10.8251, "longitude": 106.6311 },
  "vehicle": "motorcycle",
  "vehicle_fallback": false,
  "distance_meters": 2830,
  "duration_seconds": 420,
  "geometry": {
    "type": "LineString",
    "coordinates": [
      [106.6297, 10.8231],
      [106.6301, 10.8240],
      [106.6311, 10.8251]
    ]
  },
  "cached": false,
  "generated_at": "2026-12-01T09:40:00.000Z"
}
```

Invariants:

- `geometry.coordinates` is a GeoJSON `LineString` in `[longitude, latitude]` order (GeoJSON order, not the `[lat, lng]` the app uses elsewhere). This is stated explicitly because it is an easy mistake.
- `distance_meters` and `duration_seconds` are always numbers, taken from `routes[0].legs[0].distance.value` / `duration.value`.
- `vehicle_fallback` is `true` when the provider rejected `motorcycle` and the adapter retried with `car`.
- On provider failure the response is HTTP 200 with `provider_status` + `provider_message`, matching the nearby-garage convention, so the client has one failure path instead of two.

### 3.3 Failure response

```jsonc
{
  "origin": { "latitude": 10.8231, "longitude": 106.6297 },
  "destination": { "latitude": 10.8251, "longitude": 106.6311 },
  "vehicle": "motorcycle",
  "vehicle_fallback": false,
  "distance_meters": null,
  "duration_seconds": null,
  "geometry": { "type": "LineString", "coordinates": [] },
  "provider_status": "unavailable",
  "provider_message": "Không thể tìm đường lúc này. Vui lòng thử lại sau.",
  "cached": false,
  "generated_at": "2026-12-01T09:40:00.000Z"
}
```

`provider_status` / `provider_message` are the same union and the same Vietnamese messages as the nearby-garage route, so the client reuses one renderer.

## 4. Goong provider payload schemas (internal)

### 4.1 Autocomplete response

```ts
{
  predictions?: Array<{
    place_id?: string;
    description?: string;
    reference?: string;
    structured_formatting?: { main_text?: string; secondary_text?: string };
    compound?: { commune?: string; district?: string; province?: string };
    types?: string[];
    distance_meters?: number | null;
  }>;
}
```

All fields optional except the identity. A prediction without `place_id` or without a usable name is dropped.

### 4.2 Place detail response

```ts
{
  result?: {
    place_id?: string;
    name?: string;
    formatted_address?: string;
    geometry?: { location?: { lat?: number; lng?: number } };
    // The provider may add fields not currently documented. The schema is
    // `.passthrough()`-tolerant so an undocumented field never breaks parsing.
  };
  status?: string;
}
```

The adapter reads `contact_number` / `formatted_phone_number` / `opening_hours` **if they appear** (they are not in the documented payload) and marks them as capabilities when present. This keeps the door open for Goong to publish them without a code change.

### 4.3 Directions response

```ts
{
  routes?: Array<{
    legs?: Array<{
      distance?: { text?: string; value?: number };
      duration?: { text?: string; value?: number };
    }>;
    overview_polyline?: { points?: string };
  }>;
}
```

## 5. Polyline decoding

Pure function, no I/O:

```ts
export function decodeEncodedPolyline(encoded: string): Array<[number, number]>;
```

- Standard 5-bit encoded-polyline algorithm, `precision = 5` (i.e. `1e-5`).
- Returns `[longitude, latitude]` pairs (GeoJSON order).
- Returns `[]` for an empty string or a malformed body rather than throwing.
- Caps the output at a bounded point count to protect the client and the cache.

## 6. Mobile-side types (`apps/mobile/src/lib/places-service.ts`)

```ts
export interface NearbyGarage {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  distance_meters: number;
  address?: string;
  rating?: number;
  rating_count?: number;
  is_open?: boolean;
  phone_number?: string;
  maps_uri?: string;
  primary_type?: string;
  fields?: readonly string[];
}
```

And the directions response:

```ts
export interface PlaceDirectionsResult {
  origin: { latitude: number; longitude: number };
  destination: { latitude: number; longitude: number };
  vehicle: 'motorcycle' | 'car';
  vehicle_fallback: boolean;
  distance_meters: number | null;
  duration_seconds: number | null;
  geometry: { type: 'LineString'; coordinates: Array<[number, number]> };
  provider_status?: PlacesProviderStatus;
  provider_message?: string | null;
  cached: boolean;
  generated_at: string;
}
```

## 7. Goong style URL resolution (`apps/mobile/src/lib/goong-map-style.ts`)

Pure helper, unit-testable:

```ts
export type GoongMapStyleId = 'street' | 'dark' | 'light' | 'satellite';

export function goongMapStyleUrl(styleId: GoongMapStyleId, apiKey: string): string;
export function goongMapStyleIdForScheme(scheme: 'light' | 'dark'): GoongMapStyleId;
```

| `styleId` | URL |
|---|---|
| `street` | `https://tiles.goong.io/assets/goong_map_web.json?api_key=` |
| `dark` | `https://tiles.goong.io/assets/goong_map_dark.json?api_key=` |
| `light` | `https://tiles.goong.io/assets/goong_light_v2.json?api_key=` |
| `satellite` | `https://tiles.goong.io/assets/goong_satellite.json?api_key=` |

`goongMapStyleIdForScheme('dark')` → `'dark'`; `goongMapStyleIdForScheme('light')` → `'street'`.

## 8. Persistence

None. No migration. Both caches are in-process and TTL-bounded.

| Cache | Key | TTL | Notes |
|---|---|---|---|
| `placesCacheKey` (existing) | `lat.toFixed(3) + ":" + lng.toFixed(3) + ":" + radiusBucket` | 10 min | unchanged |
| `directionsCacheKey` (new) | `fromLat.toFixed(4) + ":" + fromLng.toFixed(4) + ":" + toLat.toFixed(4) + ":" + toLng.toFixed(4) + ":" + vehicle` | 10 min | 4 decimals ≈ 11 m — tight enough that two different garages do not share a route |
