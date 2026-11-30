# Quickstart: Mobile Map — Nearby Repair Garages

**Feature**: `specs/023-mobile-map-garage-nearby`
**Date**: 2026-11-28

---

## Section A — Backend setup (`apps/api`)

### A1. Environment variables

Add to `apps/api/.env.local` (git-ignored):

```dotenv
# Nearby repair garages (Google Places API New). Backend-only secret.
# Leave empty to run with the provider disabled — the endpoint then returns
# provider_status = "disabled" and the mobile app shows a designed state.
GOOGLE_PLACES_API_KEY=
GOOGLE_PLACES_BASE_URL=https://places.googleapis.com
GOOGLE_PLACES_ENABLED=false
PLACES_TIMEOUT_MS=3000
PLACES_CACHE_TTL_SECONDS=600
PLACES_MAX_RADIUS_METERS=10000
PLACES_RATE_LIMIT_PER_MINUTE=60
```

Add the same variables with empty values to `apps/api/.env.example` (committed template).

**Never** name a Places variable with an `EXPO_PUBLIC_` or `NEXT_PUBLIC_` prefix.

### A2. Run the backend

```powershell
pnpm.cmd run dev:api
```

### A3. Verify the endpoint by hand

With the key absent, the endpoint must return `provider_status = "disabled"` and HTTP 200:

```powershell
$token = "<supabase access token for a rider account>"
curl.exe -s -H "Authorization: Bearer $token" `
  "http://localhost:3000/api/v1/places/nearby?lat=10.8231&lng=106.6297&radius=3000"
```

Expected (no key):

```json
{
  "center": { "latitude": 10.8231, "longitude": 106.6297 },
  "radius_meters": 3000,
  "garages": [],
  "mechanics": [],
  "provider_status": "disabled",
  "provider_message": "Tính năng tìm tiệm sửa xe đang được cấu hình. Vui lòng thử lại sau.",
  "cached": false,
  "generated_at": "..."
}
```

Negative checks:

| Input | Expected |
|---|---|
| `lat=999` | `400` with `error_code = "INVALID_INPUT"` |
| `lat` omitted | `400` with `error_code = "INVALID_INPUT"` |
| `radius=50000` | `400` with `error_code = "INVALID_INPUT"` |
| No `Authorization` header | `401` |
| A mechanic-role token | `403` |

---

## Section B — Mobile setup (`apps/mobile`)

### B1. Install the map dependency

```powershell
pnpm.cmd --dir apps/mobile add react-native-maps@1.27.2
```

**Never** run `pnpm add` at the repository root — that breaks the mobile lockfile boundary.

Verify `apps/mobile/package.json` gained `react-native-maps` and that `apps/mobile/pnpm-lock.yaml` changed only inside the mobile scope.

### B2. Environment variables

Add to `apps/mobile/.env` (git-ignored):

```dotenv
# Google Maps SDK key for Android. Restricted by package name + SHA-1.
# This key is embedded in AndroidManifest.xml by design — it is NOT a secret.
# Leave empty to run with the map surface disabled.
EXPO_PUBLIC_GOOGLE_MAPS_API_KEY=
```

Add the same variable with an empty value to `apps/mobile/.env.example`.

### B3. Configure the native project

`apps/mobile/app.config.ts` must:

1. Add the config plugin:

```ts
plugins: [
  // ...
  [
    'react-native-maps',
    {
      androidGoogleMapsApiKey: process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY ?? '',
    },
  ],
]
```

2. The key MUST come from `process.env` inside `app.config.ts`. Writing the literal string `"process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY"` into `app.json` reaches `AndroidManifest.xml` verbatim and produces a blank map.

### B4. Synchronize the native project

Any change to `app.config.ts` requires both commands:

```powershell
pnpm.cmd --dir apps/mobile run prebuild:android
pnpm.cmd run check:mobile-native-sync
```

Both must pass. Then review the diff:

```powershell
git diff apps/mobile/android
```

Expected changes: the `com.google.android.geo.API_KEY` meta-data entry in `AndroidManifest.xml`, the Maps SDK dependencies in `app/build.gradle`, and the `react-native-maps` autolinking entries. No unrelated change is acceptable.

### B5. Run the mobile app

```powershell
pnpm.cmd --dir apps/mobile start
```

`react-native-maps` is included in Expo Go, so the existing development build continues to work. However, **the Google Maps SDK key is a native manifest value** — the map will only render once the app is rebuilt after B4, or in a fresh dev build:

```powershell
pnpm.cmd --dir apps/mobile run android
```

Without a rebuild, the map surface renders a blank grid and the app shows the "map unavailable" state.

---

## Section C — Getting the Google Cloud keys

### C1. Create the project

1. Open <https://console.cloud.google.com> → create a project (e.g. `careonroad`).
2. **Enable billing.** Required. New accounts receive a $300 trial credit.
3. Enable **Places API (New)**.
4. Enable **Maps SDK for Android**.

### C2. Server key (secret)

Credentials → Create credentials → API key.

- **API restrictions** → Restrict key → tick only `Places API (New)`.
- **Application restrictions** → IP addresses → the backend's egress IP. If the IP is dynamic, leave this empty and rely on the per-rider rate limit plus the daily quota.

Copy the key into `apps/api/.env.local` as `GOOGLE_PLACES_API_KEY` and set `GOOGLE_PLACES_ENABLED=true`.

### C3. Client key (restricted, not secret)

- **API restrictions** → Restrict key → tick only `Maps SDK for Android`.
- **Application restrictions** → Android apps → package `com.careonroad.app` + SHA-1.

Debug SHA-1 for this repository:

```
5E:8F:16:06:2E:A3:CD:2C:4A:0D:54:78:76:BA:A6:F3:8C:AB:F6:25
```

Obtain it again with:

```powershell
keytool -list -v -alias androiddebugkey -keystore apps/mobile/android/app/debug.keystore -storepass android
```

For a release build, add the release keystore's SHA-1. With Play App Signing, use the SHA-1 from Google Play Console → App integrity → App signing — it differs from the upload-key fingerprint.

Copy the key into `apps/mobile/.env` as `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY`.

### C4. Enforce the cost ceiling

This is the step that makes the service permanently free.

1. Google Cloud Console → **APIs & Services → Quotas**.
2. Select `Places API (New)`.
3. Edit the daily request quota to **32**.

Rationale: the Enterprise SKU has a 1,000-events/month free cap. 32/day × 31 days = 992 ≤ 1,000. Google **rejects** over-quota requests (`RESOURCE_EXHAUSTED`) rather than billing them, so the bill stays at $0 no matter how the app is used.

4. **Billing → Budgets & alerts** → create a budget with alerts at 50%, 90%, and 100%.

---

## Section D — Manual verification (device)

| # | Step | Expected |
|---|---|---|
| D1 | Open the Map tab | Permission explanation with a primary action |
| D2 | Tap the primary action, then allow | Map centers on the rider; the rider marker is visible |
| D3 | Wait for results | Garage markers on the map, matching rows in the list below |
| D4 | Inspect a garage row | Name, distance, address, open/closed, stars, call button, directions button |
| D5 | Tap call | The dialer opens with the garage number |
| D6 | Tap directions | The maps application opens with the garage as the destination |
| D7 | Deny permission, reopen the tab | Guidance screen with an "open settings" action and a retry action |
| D8 | Return from settings after granting, tap retry | The map loads |
| D9 | Turn off location services | "Location unavailable" state with a retry action |
| D10 | Pan the map, tap "Tìm lại khu vực này" | A fresh search runs for the new area |
| D11 | Tap "Về vị trí của tôi" | The map returns to the rider's position |
| D12 | Switch the system theme to dark | Every surface, icon, and label re-colours correctly |
| D13 | Open the Map tab repeatedly within 10 minutes | The backend reports `cached: true`; the provider request count does not increase |

---

## Section E — Automated verification

```powershell
# API
pnpm.cmd run typecheck
pnpm.cmd run lint
pnpm.cmd run test

# Mobile
pnpm.cmd run typecheck:mobile
pnpm.cmd run lint:mobile
pnpm.cmd --dir apps/mobile run test

# Native sync
pnpm.cmd --dir apps/mobile run prebuild:android
pnpm.cmd run check:mobile-native-sync
```

### Secret-leak gate

```powershell
rg -n "GOOGLE_PLACES_API_KEY" apps/mobile
```

Expected: no matches, or only the `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` reference. The Places secret must not appear anywhere under `apps/mobile`.

```powershell
rg -n "SUPABASE_SERVICE_ROLE_KEY|GEMINI_API_KEY|INTERNAL_WORKER_SECRET|DATABASE_URL" apps/mobile
```

Expected: no matches outside the git-ignored local env file.

---

## Section F — Common problems

| Symptom | Cause | Fix |
|---|---|---|
| Map is a blank grid | The Maps SDK key is missing from the native manifest | Rebuild after B4: `pnpm.cmd --dir apps/mobile run android` |
| `provider_status = "disabled"` | `GOOGLE_PLACES_API_KEY` is empty or `GOOGLE_PLACES_ENABLED=false` | Set both in `apps/api/.env.local` and restart the API |
| `provider_status = "quota_exceeded"` | The daily quota was reached | Wait for the next day, or raise the quota deliberately (this breaks the $0 guarantee) |
| `provider_status = "invalid_response"` | The provider payload shape changed | Check the Zod schema in `google-places.provider.ts` against the live payload |
| `provider_status = "unavailable"` with `provider_auth` | The key is invalid or its restrictions are wrong | Confirm the key allows `Places API (New)` and that the calling IP is permitted |
| The map shows the rider but no garages | The area genuinely has no `car_repair` places | Expected behaviour; the in-house CareOnRoad mechanics still appear |
| The permission dialog does not appear again | The user already answered once | The app routes to the settings guidance instead — this is correct |
| A build fails with a Maps SDK error | The key restriction does not match the signing certificate | Re-check the SHA-1 in the Google Cloud console |
