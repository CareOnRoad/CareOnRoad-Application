# Data Model: Mobile Map — Nearby Repair Garages

**Feature**: `specs/023-mobile-map-garage-nearby`
**Date**: 2026-11-28

## Persistence Decision

**No database tables, no migrations.**

| Data | Storage | Lifetime |
|---|---|---|
| Rider position | Device only (never transmitted beyond the one search request) | Request |
| Nearby garage results | Backend in-process cache | 10-minute TTL |
| CareOnRoad mechanic markers | Existing `mechanic_profiles` table (read-only) | Existing row lifetime |

Rationale: the feature is read-only discovery. Nothing here is a workflow record, nothing needs to survive a restart, and a table would only add staleness and migration scope.

---

## Entities

### RiderPosition

The device-captured coordinate pair that centers the search.

| Field | Type | Notes |
|---|---|---|
| `latitude` | number | -90..90 |
| `longitude` | number | -180..180 |
| `accuracy` | number \| null | Metres, reported by the device. Advisory only — never blocks the search. |

Not persisted. Sent as query parameters to the backend, used for the provider search and for distance computation.

### NearbyGarage

A third-party repair shop returned by the provider.

| Field | Type | Nullable | Notes |
|---|---|---|---|
| `id` | string | no | Provider place id. Stable dedup key. |
| `name` | string | no | From `displayName.text`. |
| `latitude` | number | no | From `location.latitude`. |
| `longitude` | number | no | From `location.longitude`. |
| `address` | string | yes | From `formattedAddress`. Null when the provider omits it. |
| `distance_meters` | number | no | Provider-reported distance when available, otherwise the locally computed straight-line distance. Always a number. |
| `rating` | number | yes | 0..5. Null when the provider omits it. **Never defaulted to 0.** |
| `rating_count` | number | yes | Null when omitted. |
| `is_open` | boolean | yes | Null when the open/closed state cannot be determined unambiguously. |
| `phone_number` | string | yes | From `nationalPhoneNumber`, normalized to E.164-ish digits with a leading `+` when the source carries a country code. |
| `google_maps_uri` | string | yes | Provider deep link to the place. |
| `primary_type` | string | yes | e.g. `car_repair`. |

### CareOnRoadMechanicMarker

An in-house mechanic, read from the existing `mechanic_profiles` record.

| Field | Type | Nullable | Notes |
|---|---|---|---|
| `id` | string | no | `userId`. |
| `name` | string | no | Derived from the actor's display name. |
| `latitude` | number | no | From `latest_location`. |
| `longitude` | number | no | From `latest_location`. |
| `distance_meters` | number | no | Computed straight-line distance from the rider position. |
| `rating_avg` | number | yes | 0..5. Null when `rating_count` is 0. |
| `rating_count` | number | no | |
| `is_available` | boolean | no | From `is_available`. |
| `profile_status` | string | no | `MechanicProfileStatus`. |

Mechanics are included only when they have a latest position. A stale position is still shown but the mobile UI marks it as "vị trí có thể cũ".

### NearbyGarageResult

The aggregate backend response.

| Field | Type | Notes |
|---|---|---|
| `center` | `{ latitude, longitude }` | The search centre actually used. |
| `radius_meters` | number | The radius actually used. |
| `garages` | `NearbyGarage[]` | May be empty. |
| `mechanics` | `CareOnRoadMechanicMarker[]` | May be empty. |
| `provider_status` | enum | `available` \| `disabled` \| `quota_exceeded` \| `rate_limited` \| `timeout` \| `unavailable` \| `invalid_response` |
| `provider_message` | string \| null | Vietnamese, rider-safe. Null when `provider_status` is `available`. |
| `cached` | boolean | True when served from the backend cache (no provider request was made). |
| `generated_at` | string | ISO-8601 timestamp. |

### CacheEntry

In-process, backend-only.

| Field | Type | Notes |
|---|---|---|
| `key` | string | `${lat.toFixed(3)}:${lng.toFixed(3)}:${radiusBucket}` |
| `value` | `NearbyGarageResult` | |
| `expiresAt` | number | Epoch millis. TTL 10 minutes by default. |

Radius buckets: `1000`, `2000`, `3000`, `5000`, `10000`. A requested radius snaps to the nearest bucket so the key space stays bounded.

---

## Distance Computation

Straight-line distance via the Haversine formula, computed on the backend for mechanics and as a fallback for garages.

```
R = 6371000  // mean Earth radius in metres
dLat = (lat2 - lat1) * PI / 180
dLon = (lon2 - lon1) * PI / 180
a = sin(dLat/2)^2 + cos(lat1*PI/180) * cos(lat2*PI/180) * sin(dLon/2)^2
c = 2 * atan2(sqrt(a), sqrt(1-a))
d = R * c
```

This matches the existing `distanceMeters` helper in `apps/api/src/features/dispatch/dispatch-ranking.ts`, which the codebase already uses for the same purpose.

The provider's own reported distance wins when present. The Haversine value is the fallback and is always available.

---

## Validation Rules

### Request

| Field | Rule | Error |
|---|---|---|
| `lat` | Required, finite, -90..90 | `INVALID_INPUT` (400) |
| `lng` | Required, finite, -180..180 | `INVALID_INPUT` (400) |
| `radius` | Optional. Default 3000. Snapped to the nearest bucket. Rejected outside 1000..10000. | `INVALID_INPUT` (400) |

### Provider Response

Parsed with Zod before any value reaches the response. A payload that fails the schema becomes `provider_status = "invalid_response"` and an empty garage list — never a partially-parsed result.

---

## Response Shape

```json
{
  "center": { "latitude": 10.8231, "longitude": 106.6297 },
  "radius_meters": 3000,
  "garages": [
    {
      "id": "ChIJ...",
      "name": "Tiệm sửa xe Minh Phát",
      "latitude": 10.8251,
      "longitude": 106.6311,
      "address": "123 Nguyễn Văn Cừ, Quận 5, TP. Hồ Chí Minh",
      "distance_meters": 245,
      "rating": 4.6,
      "rating_count": 128,
      "is_open": true,
      "phone_number": "+84901234567",
      "google_maps_uri": "https://maps.google.com/?cid=...",
      "primary_type": "car_repair"
    }
  ],
  "mechanics": [
    {
      "id": "uuid",
      "name": "An Nguyễn",
      "latitude": 10.8261,
      "longitude": 106.6333,
      "distance_meters": 410,
      "rating_avg": 4.8,
      "rating_count": 37,
      "is_available": true,
      "profile_status": "active"
    }
  ],
  "provider_status": "available",
  "provider_message": null,
  "cached": false,
  "generated_at": "2026-11-28T03:40:00.000Z"
}
```

### Failure shape

```json
{
  "center": { "latitude": 10.8231, "longitude": 106.6297 },
  "radius_meters": 3000,
  "garages": [],
  "mechanics": [],
  "provider_status": "disabled",
  "provider_message": "Tính năng tìm tiệm sửa xe đang được cấu hình. Vui lòng thử lại sau.",
  "cached": false,
  "generated_at": "2026-11-28T03:40:00.000Z"
}
```

The HTTP status stays `200` for provider-level states so the mobile app can render the specific state without treating it as a transport failure. Input validation and authentication failures use `400` and `401`/`403`.

---

## Client-Side Model

The mobile app keeps no persisted state for this feature. It holds:

- `permissionState`: `unknown` | `granted` | `denied` | `unavailable`
- `position`: `{ latitude, longitude, accuracy } | null`
- `result`: `NearbyGarageResult | null`
- `loading`: boolean
- `error`: string | null
- `selectedGarageId`: string | null — drives the map camera and the expanded list row
- `sheetExpanded`: boolean — drives the bottom sheet snap position

`selectedGarageId` and `sheetExpanded` are component state only and reset when the tab unmounts.

---

## Relationship Diagram

```text
RiderPosition (device)
    |
    | query: lat, lng, radius
    v
GET /api/v1/places/nearby  ---------------------------+
    |                                                   |
    |--> cache lookup (key = lat/lng cell + radius)     |
    |        | miss                                     |
    |        v                                          |
    |    Google Places Nearby Search                   |
    |        | normalize (Zod)                          |
    |        v                                          |
    |    CacheEntry (10 min TTL)                        |
    |                                                   |
    |--> mechanic_profiles (read-only)                  |
    |                                                   |
    v                                                   v
NearbyGarageResult  <---- merged ----  CareOnRoadMechanicMarker[]
    |
    v
Mobile Map tab: map markers + FlatList garage sheet
```
