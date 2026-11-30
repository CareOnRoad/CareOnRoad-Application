# Tasks: Mobile Map — Nearby Repair Garages

**Input**: Design documents from `specs/023-mobile-map-garage-nearby/`
**Feature Directory**: `specs/023-mobile-map-garage-nearby`
**Created**: 2026-11-28

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/nearby-garages.openapi.yaml, quickstart.md

**Tests**: REQUIRED. Moi ticket phai co test chung minh dung truoc khi chuyen ticket ke tiep. Test phai FAIL truoc khi implement va PASS sau.

**Organization**: 4 ticket doc lap, theo thu tu phu thuoc:

- **Ticket 1 - Backend Proxy** (`apps/api`): GET /api/v1/places/nearby. BLOCKS Ticket 4.
- **Ticket 2 - Mobile Native & Dependency** (`apps/mobile`): react-native-maps + cau hinh native. BLOCKS Ticket 3 va 4.
- **Ticket 3 - Mobile Navigation & Location Hook** (`apps/mobile`): tab bar + hook quyen. Phu thuoc Ticket 2.
- **Ticket 4 - Mobile Map UI & List** (`apps/mobile`): map + markers + bottom sheet + call/directions. Phu thuoc Ticket 1 + 2 + 3.

> Ticket 3 lam song song voi Ticket 1 (file khac nhau, khac app).

**Quy tac bat buoc** (nhanh lai o tung task lien quan):

1. Ranh gioi dependency apps/api <-> apps/mobile <-> apps/web: khong import cheo. Dependency moi CHI cai trong apps/mobile qua `pnpm.cmd --dir apps/mobile add ...` - TUYET DOI KHONG `pnpm add` o root.
2. TUYET DOI KHONG sua apps/web - khong nav entry, khong API wrapper, khong page.
3. Khong test nao goi Google Places that, khong goi network that. Fake `fetch`.
4. `GOOGLE_PLACES_API_KEY` la secret backend-only. `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` la client key duoc Google restriction bao ve - khong phai secret.
5. Moi thay doi apps/mobile/app.config.ts -> bat buoc `pnpm.cmd --dir apps/mobile run prebuild:android` VA `pnpm.cmd run check:mobile-native-sync`.
6. Moi UI moi dung design token san co (app/global.css + src/lib/theme-tokens.ts + useThemeColors()) - khong hardcode hex moi, ho tro light + dark.
7. Feature la read-only: khong tao service request, assignment, quote, payment. Khong migration DB.

---

## Phase 1: Setup (Shared)

**Purpose**: Nen tang chung cho ca 4 ticket

- [x] T001 Doc `AGENTS.md`, `apps/mobile/AGENTS.md`, va `specs/023-mobile-map-garage-nearby/{spec.md,plan.md,research.md,data-model.md,contracts/nearby-garages.openapi.yaml,quickstart.md}` truoc khi sua code
- [x] T002 Ghi baseline: `pnpm.cmd run test` (API) va `pnpm.cmd --dir apps/mobile run test` - ghi so file/test pass
- [x] T003 [P] Xac nhan version map lib theo `apps/mobile/node_modules/expo/bundledNativeModules.json` -> `react-native-maps` phai la `1.27.2`; khong doan version
- [x] T004 [P] Xac nhan `apps/mobile/src/lib/location-service.ts` export `ensureLocationPermission`, `requestLocationPermissionOnce`, `openLocationSettings`, `captureCurrentLocation`, `LocationCaptureError` - va `app.config.ts` da co `ACCESS_FINE_LOCATION` + `NSLocationWhenInUseUsageDescription`
- [x] T005 [P] Xac nhan `apps/api/src/features/route-eta/` co du 6 file mau (types, provider, google adapter, cache, service, route-handlers) de copy pattern; xac nhan `apps/api/src/server/repositories/contracts/mechanic.repository.ts` co `latestLocation`, `isAvailable`, `ratingAvg`, `ratingCount`

**Checkpoint**: Baseline xong.

---

# TICKET 1 - Backend Proxy (`apps/api`)

**Goal**: `GET /api/v1/places/nearby` - goi Google Places (New) Nearby Search, normalize, cache, rate-limit, merge mechanic markers. Key Places chi o backend.

**Independent Test**: `pnpm.cmd run test` - provider fake tra 2 garage -> response co `provider_status: "available"` va 2 garage; key rong -> `provider_status: "disabled"`; 2 request giong nhau -> chi 1 provider call.

## Tests for Ticket 1 (viet TRUOC, phai FAIL)

- [x] T006 [P] [T1] Test `apps/api/src/features/places/__tests__/google-places.provider.test.ts` voi fake `fetch`:
  - POST dung `https://places.googleapis.com/v1/places:searchNearby`
  - Header `X-Goog-Api-Key` + `X-Goog-FieldMask` co `places.rating` va `places.nationalPhoneNumber`
  - Body co `includedTypes: ["car_repair"]`, `maxResultCount <= 20`, `locationRestriction.circle.radius` bang radius
  - Payload hop le -> 2 garage, `distance_meters` fallback ve tinh Haversine khi provider khong tra
  - `rating` thieu -> `null` (KHONG phai 0); `nationalPhoneNumber` thieu -> `phone_number: null`
  - HTTP 401/403 -> `provider_auth`; 429 -> `provider_quota`; 5xx -> `provider_error`; network reject -> `provider_unavailable`; timeout abort -> `provider_timeout`
  - Body sai schema -> `provider_invalid_response`
  - Khong co key -> `provider_disabled`, **khong** goi fetch
  - Assert **khong** co key raw trong log (spy `serverLogger`/`console`)
- [x] T007 [P] [T1] Test `apps/api/src/features/places/__tests__/places.service.test.ts`:
  - Cache hit: 2 request cung key trong TTL -> chi **1** provider call, `cached: true` lan 2
  - Concurrent 2 request cung key -> **1** provider call (single-flight)
  - TTL het -> goi provider lai
  - Rate limit > 60 req/min cung rider -> `RATE_LIMITED` + `Retry-After`
  - Rate limit **khong** ap cho rider khac
  - Merge mechanic: co `latestLocation` -> vao `mechanics[]`; khong co -> bi loai
  - `provider_status: "disabled"` -> `mechanics[]` van duoc tra (du lieu internal khong can provider)
  - Ban ca 400: `lat=999`, `lng` thieu, `radius=50000`
- [x] T008 [P] [T1] Test route `apps/api/src/features/places/__tests__/places.routes.test.ts`:
  - Rider token -> 200 + shape dung contract
  - Khong token -> 401
  - Mechanic/admin token -> 403
  - `lat`/`lng` invalid -> 400 `INVALID_INPUT`
  - Provider failure -> van 200 voi `provider_status` tuong ung + `provider_message` tieng Viet

## Implementation for Ticket 1

- [x] T009 [P] [T1] Tao `apps/api/src/features/places/places.types.ts`: type `NearbyGarage`, `CareOnRoadMechanicMarker`, `NearbyGarageResult`, `ProviderStatus`; `PlacesProviderStatus = "available" | "disabled" | "quota_exceeded" | "rate_limited" | "timeout" | "unavailable" | "invalid_response"`
- [x] T010 [P] [T1] Tao `apps/api/src/features/places/places.schemas.ts`: Zod cho query (`lat`, `lng`, `radius`) + Zod schema parse payload provider; `radiusBuckets = [1000,2000,3000,5000,10000]`, `snapRadius()`
- [x] T011 [T1] Tao `apps/api/src/features/places/places.provider.ts`: interface `PlacesProvider { searchNearby(input): Promise<PlacesProviderResult> }` + error taxonomy `PlacesProviderError` co `status` field
- [x] T012 [T1] Tao `apps/api/src/features/places/google-places.provider.ts`: `createGooglePlacesProvider(environment)`; `fetch` native + `AbortController` timeout; field mask Enterprise (khong `reviews`); `regionCode: "VN"`, `languageCode: "vi"`; **khong** log key raw
- [x] T013 [T1] Tao `apps/api/src/features/places/places.cache.ts`: `ExpiringSingleFlightCache` (copy pattern tu `route-eta.cache.ts`); key = `${lat.toFixed(3)}:${lng.toFixed(3)}:${radiusBucket}`
- [x] T014 [T1] Tao `apps/api/src/features/places/places.service.ts`: `getNearbyGarages({ repositories, latitude, longitude, radius })`; thu tu: validate -> rate limit -> cache -> provider -> normalize -> merge mechanics -> cache set; moi `provider_status` -> `provider_message` tieng Viet
- [x] T015 [T1] Tao `apps/api/src/features/places/places.route-handlers.ts`: `createDefaultPlacesRouteHandlers()` theo pattern `route-eta.route-handlers.ts`; `authenticateSupabaseRequest` + `loadActiveActor` + check role `rider`
- [x] T016 [T1] Tao `apps/api/app/api/v1/places/nearby/route.ts`: `export async function GET(request: Request)` -> handler
- [x] T017 [T1] Them `GOOGLE_PLACES_API_KEY`, `GOOGLE_PLACES_BASE_URL`, `GOOGLE_PLACES_ENABLED`, `PLACES_TIMEOUT_MS`, `PLACES_CACHE_TTL_SECONDS`, `PLACES_MAX_RADIUS_METERS`, `PLACES_RATE_LIMIT_PER_MINUTE` vao `apps/api/.env.example` (gia tri rong) va `apps/api/.env.local` (khong commit)
- [x] T018 [T1] Chay `pnpm.cmd run test` - T006/T007/T008 chuyen tu do sang xanh; `pnpm.cmd run typecheck`; `pnpm.cmd run lint`

**Checkpoint**: Ticket 1 xong. Endpoint tra duoc du lieu va xu ly duoc moi trang thai provider.

---

# TICKET 2 - Mobile Native & Dependency (`apps/mobile`)

**Goal**: Cai `react-native-maps`, cau hinh `app.config.ts`, prebuild, dong bo native.

**Independent Test**: `pnpm.cmd run check:mobile-native-sync` pass; `git diff apps/mobile/android` chi co thay doi expected; map render tren device voi key.

## Tests for Ticket 2

- [x] T019 [P] [T2] Test static `apps/mobile/src/lib/__tests__/map-config.test.mts`: doc `apps/mobile/app.config.ts` va assert co plugin `react-native-maps` va `androidGoogleMapsApiKey` lay tu `process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` (khong hardcode literal string)

## Implementation for Ticket 2

- [x] T020 [T2] Cai dependency CHI trong mobile: `pnpm.cmd --dir apps/mobile add react-native-maps@1.27.2` - verify `apps/mobile/package.json` co package moi va `apps/mobile/pnpm-lock.yaml` chi doi trong scope mobile; **KHONG** `pnpm add` o root
- [x] T021 [T2] Sua `apps/mobile/app.config.ts`: them plugin `['react-native-maps', { androidGoogleMapsApiKey: process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY ?? '' }]`; **KHONG** doi permission (da co `ACCESS_FINE_LOCATION`)
- [x] T022 [T2] Them `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` vao `apps/mobile/.env.example` (gia tri rong) va `apps/mobile/.env` (khong commit)
- [x] T023 [T2] Chay `pnpm.cmd --dir apps/mobile run prebuild:android` - **bat buoc**
- [x] T024 [T2] Chay `pnpm.cmd run check:mobile-native-sync` - **bat buoc**, phai pass
- [x] T025 [T2] Review `git diff apps/mobile/android` - xac nhan co `com.google.android.geo.API_KEY` meta-data trong `AndroidManifest.xml`, co dependency Maps SDK trong `app/build.gradle`, khong co thay doi ngoai y muon
- [x] T026 [T2] Chay `pnpm.cmd run typecheck:mobile` va `pnpm.cmd --dir apps/mobile run lint` - baseline pass

**Checkpoint**: Ticket 2 xong. Native project co Maps SDK.

---

# TICKET 3 - Mobile Navigation & Location Hook (`apps/mobile`)

**Goal**: Them tab `map` vao tab bar rider (6 tab, map o giua) + hook quan ly quyen + vi tri.

**Independent Test**: Mo app voi rider da login -> thay tab "Ban do" o vi tri giua; tab bao "Ban do" -> hook bao `permissionState: "undetermined"` truoc khi hoi quyen.

## Tests for Ticket 3 (viet TRUOC, phai FAIL)

- [x] T027 [P] [T3] Test `apps/mobile/src/lib/__tests__/map-permissions.test.mts`: mock `expo-location`:
  - `undetermined` -> `describePermissionState()` tra `undetermined`
  - `granted` -> `granted`
  - `denied` -> `denied`
  - Khong bao gio hoi quyen khi state = `granted`
  - `denied` -> ham gui huong dan mo settings, khong hoi lai
  - `captureCurrentLocation` nem `LocationCaptureError` code `PERMISSION_DENIED` -> state `denied`
  - `LOCATION_UNAVAILABLE` / `TIMEOUT` -> state `unavailable`
- [x] T028 [P] [T3] Test static `apps/mobile/src/lib/__tests__/map-directions.test.mts`:
  - `buildDirectionsUrl(lat,lng)` tra `google.navigation:q=<lat>,<lng>&mode=d`
  - `buildWebDirectionsUrl(lat,lng)` tra `https://www.google.com/maps/dir/?api=1&destination=<lat>,<lng>`
  - `buildTelUrl(phone)` tra `tel:<phone>`
  - `phone` rong/null -> `buildTelUrl` tra `null` (nut goi khong render)
- [x] T029 [P] [T3] Test `apps/mobile/src/hooks/__tests__/use-nearby-garages.test.mts`: mock service:
  - Load -> `loading: true` -> ket qua -> `loading: false` + `result` non-null
  - Provider status `disabled` -> `error` = message tieng Viet, `result` van co `provider_status`
  - Request moi phai bo response cu (request sequence guard): request A slow, request B fast -> chi B commit
  - `radius` snapshot, `refresh()` goi lai

## Implementation for Ticket 3

- [x] T030 [P] [T3] Tao `apps/mobile/src/lib/map-permissions.ts`: `MapPermissionState = "unknown" | "undetermined" | "granted" | "denied" | "unavailable"`; `describePermissionState()`, `requestMapPermission()`, `openMapSettings()`, `resolveMapErrorState(error)`
- [x] T031 [P] [T3] Tao `apps/mobile/src/lib/map-directions.ts`: `buildDirectionsUrl`, `buildWebDirectionsUrl`, `buildTelUrl`, `openDirections()`, `openDialer()`
- [x] T032 [P] [T3] Tao `apps/mobile/src/lib/places-service.ts`: `fetchNearbyGarages({ lat, lng, radius })` dung `apiGet` tu `@/lib/api`; type `NearbyGarageResult`, `NearbyGarage`, `CareOnRoadMechanicMarker` khop contract
- [x] T033 [T3] Tao `apps/mobile/src/hooks/use-nearby-garages.ts`: state machine `permissionState`, `position`, `result`, `loading`, `error`, `refresh(center?)`, `requestSequence` guard
- [x] T034 [T3] Tao `apps/mobile/app/rider/(tabs)/map.tsx`: placeholder tam thoi - hien text "Ban do" + hook, de Ticket 4 thay the UI. KHONG dung component UI thuoc Ticket 4
- [x] T035 [T3] Sua `apps/mobile/app/rider/(tabs)/_layout.tsx`: them tab `map` -> `app/rider/(tabs)/map.tsx`, ten hien thi "Ban do", icon `Map`/`MapPinned` tu `lucide-react-native`, dat o **vi tri giua** (index, vehicles, map, chat, reminders, profile)
- [x] T036 [T3] Chay `pnpm.cmd --dir apps/mobile run test` - T027/T028/T029 chuyen tu do sang xanh; `pnpm.cmd run typecheck:mobile`

**Checkpoint**: Ticket 3 xong. Tab ton tai, hook quyen hoat dong.

---

# TICKET 4 - Mobile Map UI & List (`apps/mobile`)

**Goal**: Map surface voi markers + bottom sheet danh sach + nut goi/di duong + dark mode.

**Independent Test**: Mo tab Ban do tren device -> ban do hien vi tri rider + marker garage; list ben duoi hien tung garage; bam goi -> mo dialer; bam chi duong -> mo maps app; doi sang dark mode -> mau doi dung.

## Tests for Ticket 4 (viet TRUOC, phai FAIL)

- [x] T037 [P] [T4] Test `apps/mobile/src/components/map/__tests__/garage-marker.test.mts`: helper phan loai marker:
  - Garage -> `kind: "garage"`, `iconKey: "wrench"`, `accent` (khac `mechanic`)
  - Mechanic -> `kind: "mechanic"`, `iconKey: "shield"`
  - Rider -> `kind: "rider"`, `iconKey: "navigation"`
  - `formatDistanceLabel(m)` -> `"245 m"` / `"1,2 km"` (dau phay decimal, khong phai `1.2 km`)
  - `formatRatingLabel(null)` -> `"Chua co danh gia"` (KHONG phai `0`)
  - `formatOpenLabel(null)` -> `"-"` (KHONG doan)

## Implementation for Ticket 4

- [x] T038 [P] [T4] Tao `apps/mobile/src/components/map/garage-marker.tsx`: helper `buildMarkerData`, `formatDistanceLabel`, `formatRatingLabel`, `formatOpenLabel`; `MarkerKind` + `iconKey` (phan biet bang icon, khong chi bang mau - FR-025)
- [x] T039 [P] [T4] Tao `apps/mobile/src/components/map/map-permission-gate.tsx`: 4 trang thai UI
  - `undetermined`: giai thich vi sao can quyen + nut chinh "Cho phep vi tri"
  - `denied`: huong dan + nut "Mo cai dat he thong" + nut "Thu lai"
  - `unavailable`: "Khong lay duoc vi tri" + nut "Thu lai"
  - `unknown`: loading
  - Dung `EmptyState`/`Banner` co san, token cua app, icon `lucide-react-native`
- [x] T040 [P] [T4] Tao `apps/mobile/src/components/map/garage-map.tsx`: `react-native-maps` `MapView` + `PROVIDER_GOOGLE`; `Marker` cho rider / garage / mechanic voi `customView` icon rieng; `showsUserLocation` + `showsMyLocationButton={false}`; nut "Ve vi tri cua toi" (NutronIcon) + "Tim lai khu vuc nay"; `ref` camera de focus; `accessibilityLabel` + `accessible` cho map surface (FR-024)
- [x] T041 [P] [T4] Tao `apps/mobile/src/components/map/garage-card.tsx`: card 1 garage - ten, khoang cach, dia chi, trang thai mo/dong, sao + so danh gia, nut goi (chi khi co `phone_number`), nut chi duong
- [x] T042 [P] [T4] Tao `apps/mobile/src/components/map/garage-sheet.tsx`: bottom sheet 2 trang thai (collapsed/expanded) bang `Animated` + `PanResponder`, `useNativeDriver: true`; dung `FlatList` (KHONG `ScrollView` long voi map - anti-pattern); empty state "Khong tim thay tieu sua xe gan day"; trang thai provider: `disabled` -> "Dang duoc cau hinh", `quota_exceeded` -> "Thu lai sau", `unavailable`/`timeout` -> loi + nut "Thu lai"
- [x] T043 [T4] Sua `apps/mobile/app/rider/(tabs)/map.tsx`: ghep `MapPermissionGate` + `GarageMap` + `GarageSheet`; an toan state machine; tay marker -> chon garage -> focus camera + expand sheet; nut goi/di duong goi `map-directions.ts`
- [x] T044 [T4] Chay `pnpm.cmd --dir apps/mobile run test` - T037 chuyen tu do sang xanh; `pnpm.cmd run typecheck:mobile`; `pnpm.cmd --dir apps/mobile run lint`

**Checkpoint**: UI xong.

---

## Phase 8: Polish & Cross-Cutting

- [x] T045 [P] Cap nhat `apps/mobile/AGENTS.md`: them muc ve Map tab, `src/lib/map-permissions.ts`, `src/lib/map-directions.ts`, `src/lib/places-service.ts`, `src/hooks/use-nearby-garages.ts`, `src/components/map/*`
- [x] T046 [P] Cap nhat `apps/mobile/DEVICE-SMOKE-TEST.md`: them checklist Map tab (cap quyen, marker, list, goi, chi duong, dark mode, cache)
- [x] T047 [P] Cap nhat `AGENTS.md` (root): them route `GET /api/v1/places/nearby` vao muc "API Routes"; them env `GOOGLE_PLACES_API_KEY` vao "Environment Variables"; ghi ro provider key backend-only
- [x] T048 Chay day du: `pnpm.cmd run typecheck`, `pnpm.cmd run lint`, `pnpm.cmd run test`, `pnpm.cmd run typecheck:mobile`, `pnpm.cmd --dir apps/mobile run lint`, `pnpm.cmd --dir apps/mobile run test`, `pnpm.cmd --dir apps/mobile run prebuild:android`, `pnpm.cmd run check:mobile-native-sync`
- [x] T049 [P] Gate: `rg -n "GOOGLE_PLACES_API_KEY" apps/mobile` -> chi khop trong **tai lieu** (khong co secret trong code/bundle); `rg -n "SUPABASE_SERVICE_ROLE_KEY|GEMINI_API_KEY|INTERNAL_WORKER_SECRET|DATABASE_URL" apps/mobile` -> chi khop trong tai lieu + `.env` local
- [x] T050 [P] Gate: `git diff apps/web` -> **khong co thay doi nao lien quan map/places** (chi ton tai thay doi cua feature admin-notifications da co truoc)
- [ ] T051 Smoke test thuc te tren device theo `quickstart.md` Section D - ghi model, Android version, Expo SDK, thoi diem, anh chup. **CHUA LAM** - can thiet bi that + `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` da cau hinh (hien key trong `apps/mobile/.env` dang RONG)
- [x] T052 [P] Gate: xac nhan khong co file migration moi cho feature nay (feature read-only)

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 (Setup)**: khong dependency -> lam truoc.
- **Ticket 1**: phu thuoc Phase 1. Doc lap voi Ticket 2 va 3.
- **Ticket 2**: phu thuoc Phase 1. **BLOOCKS** Ticket 3 va 4.
- **Ticket 3**: phu thuoc Ticket 2. Co the chay song song voi Ticket 1.
- **Ticket 4**: phu thuoc Ticket 1 + 2 + 3.
- **Phase 8 (Polish)**: phu thuoc tat ca.

### Parallel Opportunities

- T006/T007/T008 (test Ticket 1) -> chay song song.
- T009/T010 (types + schemas) -> chay song song.
- T019 (test config) -> chay song song voi T020.
- T027/T028/T029 (test Ticket 3) -> chay song song.
- T038/T039/T040/T041/T042 -> chay song song (file khac nhau).

### Within Each Ticket

- Test **phai FAIL** truoc khi implement.
- Schema/contract -> provider -> service -> route -> test.

---

## Implementation Strategy

### MVP First (Ticket 1 + 2 + 3 + 4)

1. Phase 1 Setup
2. Ticket 1 Backend proxy
3. Ticket 2 Mobile native
4. Ticket 3 Tab + hook
5. Ticket 4 UI map + list
6. STOP & VALIDATE: smoke test tren device

---

## Notes

- [P] = chay song song duoc (file khac nhau, khong phu thuoc).
- Moi task test phai fail truoc, pass sau.
- **Khong** them dependency o root workspace.
- **Khong** sua `apps/web` - bat buoc.
- **Khong** commit `apps/mobile/.env`, `apps/api/.env.local`, hay bat ky secret nao.
- **Khong** tao migration DB cho feature nay.
- Moi thay doi `apps/mobile/app.config.ts` -> `prebuild:android` + `check:mobile-native-sync`.
- Khong push, commit hay deploy neu chua duoc phep.
