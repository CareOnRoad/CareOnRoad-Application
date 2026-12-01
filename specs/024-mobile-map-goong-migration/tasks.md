# Tasks: Migrate Map Tab to Goong Maps

**Input**: Design documents from `specs/024-mobile-map-goong-migration/`
**Feature Directory**: `specs/024-mobile-map-goong-migration`
**Created**: 2026-12-01

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/nearby-garages.openapi.yaml, contracts/place-directions.openapi.yaml, quickstart.md, checklists/requirements.md

**Supersedes**: `specs/023-mobile-map-garage-nearby/tasks.md` (feature 023 giữ lại như lịch sử)

**Tests**: BẮT BUỘC. Mỗi ticket phải có test chứng minh đúng trước khi chuyển ticket kế tiếp. Test phải FAIL trước khi implement và PASS sau.

---

## Organization

4 ticket độc lập, theo thứ tự phụ thuộc:

- **Ticket 1 — Backend Goong provider** (`apps/api`): provider Goong Autocomplete + Place Detail, contract capability-based. BLOCKS Ticket 4 (mobile cần contract mới).
- **Ticket 2 — Backend directions** (`apps/api`): route `/api/v1/places/directions` + decoder polyline + cache riêng. Độc lập với Ticket 1 (file khác nhau, cùng thư mục feature).
- **Ticket 3 — Mobile MapLibre** (`apps/mobile`): thay `react-native-maps` bằng MapLibre, style Goong theo theme, marker/camera/control. BLOCKS Ticket 4.
- **Ticket 4 — Mobile contract + chỉ đường** (`apps/mobile`): contract capability-based ở client, card theo capability, hook + overlay chỉ đường. Phụ thuộc Ticket 1 + 2 + 3.

> Ticket 1 và Ticket 2 chạy song song được (file khác nhau, cùng feature dir).
> Ticket 3 không phụ thuộc backend → có thể chạy song song với Ticket 1/2.

---

## Quy tắc bắt buộc (nhắc lại ở từng task liên quan)

1. Ranh giới dependency `apps/api` ↔ `apps/mobile` ↔ `apps/web`: **không import chéo**. Dependency mới **CHỈ** cài trong `apps/mobile` qua `pnpm.cmd --dir apps/mobile add ...` — **TUYỆT ĐỐI KHÔNG** `pnpm add` ở root.
2. **TUYỆT ĐỐI KHÔNG sửa `apps/web`** — không nav entry, không API wrapper, không page.
3. **KHÔNG sửa `apps/api/src/features/route-eta/**`** và **KHÔNG xoá `GOOGLE_ROUTES_API_KEY`** khỏi cấu hình (FR-017).
4. Không test nào gọi Goong thật, không gọi network thật. Fake `fetch`.
5. `GOONG_API_KEY` là secret **backend-only**. `EXPO_PUBLIC_GOONG_MAPTILES_KEY` là client key — KHÔNG phải secret, KHÔNG có trong `apps/api`.
6. `react-native-maps` **được giữ** trong `apps/mobile/package.json` để rollback, nhưng **KHÔNG import** ở bất kỳ đâu trong source (FR-033).
7. Mọi thay đổi `apps/mobile/app.config.ts` → **bắt buộc** `pnpm.cmd --dir apps/mobile run prebuild:android` **VÀ** `pnpm.cmd run check:mobile-native-sync`.
8. Mọi UI mới dùng design token sẵn có (`useThemeColors()` / `theme-tokens.ts`), hỗ trợ light + dark, **không** hardcode hex mới.
9. Feature là **read-only**: không tạo service request / assignment / quote / payment. Không migration DB.
10. Không push, commit hay deploy nếu chưa được phép.

---

## Phase 1: Setup (Shared)

**Purpose**: Nền tảng chung cho cả 4 ticket

- [x] T001 Đọc `AGENTS.md`, `apps/mobile/AGENTS.md`, và `specs/024-mobile-map-goong-migration/{spec.md,plan.md,research.md,data-model.md,contracts/*.yaml,quickstart.md}` trước khi sửa code
- [x] T002 Ghi baseline: `pnpm.cmd run test` (API) và `pnpm.cmd --dir apps/mobile run test` — ghi số file/test pass
- [x] T003 [P] Xác nhận `@maplibre/maplibre-react-native@11.5.2` chưa có trong `apps/mobile/package.json`; xác nhận `react-native-maps: 1.27.2` **đang** có (giữ lại để rollback)
- [x] T004 [P] Xác nhận `apps/mobile/android/gradle.properties` có `newArchEnabled=true`, `android.minSdkVersion=24`, `android.compileSdkVersion=36`, `android.targetSdkVersion=36`
- [x] T005 [P] Xác nhận `apps/mobile/package.json` có `expo-dev-client` và `apps/mobile/eas.json` profile `development` có `developmentClient: true` (MapLibre không chạy được trong Expo Go)
- [x] T006 [P] Xác nhận `apps/api/src/features/places/` có đủ 7 file hiện có và đọc kỹ `places.cache.ts` (primitive `ExpiringSingleFlightCache` sẽ được tái sử dụng cho directions)

**Checkpoint**: Baseline xong.

---

## TICKET 1 — Backend Goong provider + capability contract (`apps/api`)

**Goal**: Provider Goong thay Google (Autocomplete + Place Detail), contract `NearbyGarage` chuyển sang capability-based, mock mode là provider thật.

**Independent Test**: `pnpm.cmd run test` — provider fake trả 2 prediction + 2 place detail → response có `provider_status: "available"`, garage có `fields` đúng; key rỗng → `provider_status: "disabled"`; 2 request giống nhau → chỉ 1 provider call; tổng số request Goong mỗi lần tìm ≤ 8.

### Tests for Ticket 1 (viết TRƯỚC, phải FAIL)

- [x] T007 [P] [T1] Test `apps/api/src/features/places/__tests__/goong-places.provider.test.ts` với fake `fetch`:
  - Gọi `GET https://rsapi.goong.io/v2/place/autocomplete` đúng 1 lần **mỗi từ khoá** (tối đa 3 từ khoá), có `input`, `location=lat,lng`, `limit=5`, `origin=lat,lng`, `api_key`
  - Gọi `GET https://rsapi.goong.io/v2/place/detail` cho **tối đa 5** place id tốt nhất; `place_id` phải được URL-encode
  - **Tổng số request provider ≤ 8** cho một lần tìm kiếm (SC-003)
  - Prediction không có `place_id` hoặc không có tên dùng được → bị loại
  - Dedupe theo `place_id` khi nhiều từ khoá trả cùng một tiệm
  - `distance_meters` từ provider được dùng; khi provider trả `null` → fallback tính local
  - Place Detail **không** có `phone`/`rating`/`opening_hours` → các field đó **vắng mặt** trong kết quả (KHÔNG phải `null`, KHÔNG phải `0`)
  - HTTP 401/403 → `provider_auth`; 429 → `provider_quota`; 5xx → `provider_error`; network reject → `provider_unavailable`; timeout abort → `provider_timeout`; body sai schema → `provider_invalid_response`
  - Không có key → `provider_disabled`, **không** gọi fetch
  - Assert **không** có key raw trong log (spy `serverLogger`)
- [x] T008 [P] [T1] Test `apps/api/src/features/places/__tests__/places.service.test.ts` (sửa file có sẵn):
  - Contract capability-based: garage không có `address`/`rating`/`phone_number` → **key đó vắng mặt** trong object, và `fields` KHÔNG chứa tên field đó
  - `fields` chứa đúng danh sách optional field có thật
  - `rating` KHÔNG BAO GIỜ bằng `0`; `is_open` KHÔNG BAO GIỜ bằng `false` khi provider không nói
  - `google_maps_uri` **không còn**; `maps_uri` có mặt khi backend dựng được deep link
  - Cache hit / single-flight / rate-limit / merge mechanic / disabled-vẫn-trả-mechanic — giữ nguyên hành vi cũ
  - `mock: true` khi dùng mock provider
- [x] T009 [P] [T1] Test `apps/api/src/features/places/__tests__/places.routes.test.ts` (sửa file có sẵn):
  - Rider token → 200 + shape đúng contract (có `mock`, có `fields`)
  - Không token → 401; mechanic/admin → 403; `lat`/`lng` invalid → 400 `INVALID_INPUT`
  - Provider failure → vẫn 200 với `provider_status` tương ứng + `provider_message` tiếng Việt
- [x] T010 [P] [T1] Test `apps/api/src/features/places/__tests__/goong-places.provider.mock.test.ts` (hoặc chung vào T007): mock provider trả garage **định vị quanh toạ độ rider**, `provider_status: "available"`, `mock: true`, và **không** phát sinh request mạng ra ngoài (SC-012)

### Implementation for Ticket 1

- [x] T011 [P] [T1] Sửa `apps/api/src/features/places/places.types.ts`: `PlacesProviderPlace` và `NearbyGarage` → **capability-based** (optional field là `T | undefined`, không phải `T | null`); `NearbyGarage.fields: string[]`; `NearbyGarageResult.mock: boolean`; đổi `googleMapsUri` → `mapsUri`; thêm `distanceMeters?`, `primaryType?`
- [x] T012 [P] [T1] Sửa `apps/api/src/features/places/places.provider.ts`: `PlacesProvider.source` → `"goong" | "google_places" | "mock" | "none"`; thêm `MockPlacesProvider` (provider thật, không phải fixture test)
- [x] T013 [P] [T1] Sửa `apps/api/src/features/places/places.schemas.ts`: thêm `goongAutocompleteResponseSchema`, `goongPlaceDetailResponseSchema`, `goongDirectionsResponseSchema` (Zod, `.passthrough()` để field chưa tài liệu không làm hỏng parse); thêm `parseDirectionsQuery()` cho `from_lat/from_lng/to_lat/to_lng/vehicle`
- [x] T014 [T1] Tạo `apps/api/src/features/places/goong-places.provider.ts`: `GoongPlacesProvider` (Autocomplete nhiều từ khoá → Place Detail top-N → merge → sort theo khoảng cách → cap 20); hằng số có tên `GOONG_AUTOCOMPLETE_RADIUS_KM` **kèm comment nêu rõ đơn vị chưa xác minh** (FR-026); `createGoongPlacesProviderFromEnv()` chọn provider theo `GOONG_PLACES_ENABLED` / `GOONG_API_KEY` / `GOONG_MOCK_ENABLED`
- [x] T015 [T1] Tạo `apps/api/src/features/places/goong-places.mock.provider.ts`: mock provider định vị quanh toạ độ, `source: "mock"`
- [x] T016 [T1] Sửa `apps/api/src/features/places/places.service.ts`: `toGarages()` map sang capability-based + dựng `fields`; dùng `distance_meters` của provider khi có, fallback tính local; `mock` flag; giữ nguyên cache / rate-limit / mechanic-merge / `isCacheablePlacesSnapshot`
- [x] T017 [T1] Sửa `apps/api/src/features/places/places.route-handlers.ts`: provider factory dùng Goong mặc định (Google giữ làm fallback **không** bật mặc định — FR-040); `ProviderSnapshot` type → capability-based
- [x] T018 [T1] Giữ `apps/api/src/features/places/google-places.provider.ts` làm fallback **không** bật mặc định; cập nhật nó sang trả capability-based (bỏ `null` cứng) để không lệch contract
- [x] T019 [T1] Thêm `GOONG_*` vào `apps/api/.env.example` (giá trị rỗng + chú thích tiếng Việt) và `apps/api/.env.local` (không commit): `GOONG_API_KEY`, `GOONG_BASE_URL`, `GOONG_PLACES_ENABLED`, `GOONG_MOCK_ENABLED`, `GOONG_SEARCH_KEYWORDS`, `GOONG_AUTOCOMPLETE_LIMIT`, `GOONG_PLACE_DETAIL_TOP_N`
- [x] T020 [T1] Chạy `pnpm.cmd run test` — T007..T010 chuyển từ đỏ sang xanh; `pnpm.cmd run typecheck`; `pnpm.cmd run lint`

**Checkpoint**: Ticket 1 xong. Endpoint trả dữ liệu Goong theo contract capability-based.

---

## TICKET 2 — Backend route chỉ đường (`apps/api`)

**Goal**: `GET /api/v1/places/directions` — gọi Goong Directions, **decode polyline ở backend**, trả GeoJSON `LineString` + km + phút, cache + rate-limit riêng.

**Independent Test**: `pnpm.cmd run test` — provider fake trả polyline → response có `geometry.coordinates` dạng `[lng, lat]`, `distance_meters`, `duration_seconds`; provider lỗi → HTTP 200 với `provider_status` + `geometry.coordinates = []`; 2 request cùng cặp toạ độ → chỉ 1 provider call.

### Tests for Ticket 2 (viết TRƯỚC, phải FAIL)

- [x] T021 [P] [T2] Test `apps/api/src/features/places/__tests__/polyline.test.ts`:
  - Decode chuẩn 5-bit, precision `1e-5` → trả mảng `[lng, lat]`
  - Chuỗi rỗng → `[]`; chuỗi hỏng → `[]` (**không** throw)
  - Chuỗi rất dài → bị cap ở số điểm tối đa
- [x] T022 [P] [T2] Test `apps/api/src/features/places/__tests__/goong-directions.provider.test.ts` với fake `fetch`:
  - Gọi `GET https://rsapi.goong.io/v2/direction` với `origin=lat,lng`, `destination=lat,lng`, `vehicle=motorcycle`, `api_key`
  - Provider **từ chối** `vehicle=motorcycle` → retry với `car`, `vehicle_fallback: true`, và **có** log cảnh báo
  - `routes[0].legs[0].distance.value` → `distance_meters`; `duration.value` → `duration_seconds`
  - `routes[0].overview_polyline.points` → geometry đã decode
  - HTTP 401/403 → `provider_auth`; 429 → `provider_quota`; 5xx → `provider_error`; network reject → `provider_unavailable`; timeout → `provider_timeout`; body sai schema → `provider_invalid_response`
  - Không có key → `provider_disabled`, **không** gọi fetch
  - Assert **không** có key raw trong log
- [x] T023 [P] [T2] Test `apps/api/src/features/places/__tests__/places-directions.service.test.ts`:
  - Cache hit: 2 request cùng cặp toạ độ trong TTL → chỉ **1** provider call, `cached: true` lần 2
  - Concurrent 2 request cùng key → **1** provider call (single-flight)
  - Provider failure **không** được cache (request sau phải gọi lại provider)
  - Rate limit theo rider → `RATE_LIMITED` + `Retry-After`; rider khác không bị ảnh hưởng
  - Không phải rider → `FORBIDDEN` 403
- [x] T024 [P] [T2] Test route `apps/api/src/features/places/__tests__/places-directions.routes.test.ts`:
  - Rider token → 200 + shape đúng contract (`geometry.type = "LineString"`, `vehicle`, `vehicle_fallback`)
  - Thiếu `to_lat` → 400 `INVALID_INPUT`; `from_lat=999` → 400
  - Không token → 401; mechanic → 403
  - Provider failure → **200** với `provider_status` + `provider_message` tiếng Việt, `distance_meters: null`, `geometry.coordinates: []`

### Implementation for Ticket 2

- [x] T025 [P] [T2] Tạo `apps/api/src/features/places/polyline.ts`: `decodeEncodedPolyline(encoded): Array<[number, number]>` — thuật toán chuẩn 5-bit, precision 5, trả **thứ tự GeoJSON** `[lng, lat]`, cap số điểm, không throw
- [x] T026 [T2] Tạo `apps/api/src/features/places/goong-directions.provider.ts`: `GoongDirectionsProvider` (`vehicle=motorcycle` → fallback `car` kèm log cảnh báo); `createGoongDirectionsProviderFromEnv()`
- [x] T027 [T2] Tạo `apps/api/src/features/places/places-directions.service.ts`: `PlacesDirectionsService.getDirections()` — validate → rate-limit → cache (key lượng tử hoá 4 chữ số thập phân) → provider → decode polyline → map contract; **dùng lại** `ExpiringSingleFlightCache`; `isCacheable` chỉ nhận `available`
- [x] T028 [T2] Tạo `apps/api/app/api/v1/places/directions/route.ts`: route mỏng gọi handler
- [x] T029 [T2] Sửa `apps/api/src/features/places/places.route-handlers.ts`: thêm handler `directions` + wiring cache/rate-limit riêng (`GOONG_DIRECTIONS_CACHE_TTL_SECONDS`, `GOONG_DIRECTIONS_RATE_LIMIT_PER_MINUTE`)
- [x] T030 [T2] Thêm `GOONG_DIRECTIONS_*` vào `apps/api/.env.example` + `.env.local`
- [x] T031 [T2] Chạy `pnpm.cmd run test` — T021..T024 chuyển từ đỏ sang xanh; `pnpm.cmd run typecheck`; `pnpm.cmd run lint`

**Checkpoint**: Ticket 2 xong. Route chỉ đường trả polyline đã decode.

---

## TICKET 3 — Mobile MapLibre + style Goong (`apps/mobile`)

**Goal**: Thay `react-native-maps` bằng `@maplibre/maplibre-react-native`, dùng style vector chính thức của Goong, đổi style theo theme, giữ nguyên marker/camera/control.

**Independent Test**: `pnpm.cmd --dir apps/mobile run test` + `pnpm.cmd run check:mobile-native-sync` pass; không còn import `react-native-maps` trong source; style URL đúng theo theme.

### Tests for Ticket 3 (viết TRƯỚC, phải FAIL)

- [x] T032 [P] [T3] Test `apps/mobile/src/lib/__tests__/goong-map-style.test.mts`:
  - `goongMapStyleUrl('street', key)` → `https://tiles.goong.io/assets/goong_map_web.json?api_key=<key>`
  - `goongMapStyleUrl('dark', key)` → `.../goong_map_dark.json?api_key=<key>`
  - `goongMapStyleIdForScheme('dark')` → `'dark'`; `('light')` → `'street'`
  - Key rỗng → trả `null` (không dựng URL hỏng)
- [x] T033 [P] [T3] Test static `apps/mobile/src/lib/__tests__/map-config.test.mts` (sửa file có sẵn):
  - `app.config.ts` đăng ký plugin MapLibre và copy `GOONG_MAPTILES_KEY` → `EXPO_PUBLIC_GOONG_MAPTILES_KEY`
  - `isMapConfigured()` trả `false` khi `EXPO_PUBLIC_GOONG_MAPTILES_KEY` rỗng, `true` khi có
  - `app.config.ts` **không** chứa literal key
- [x] T034 [P] [T3] Test static `apps/mobile/src/lib/__tests__/no-react-native-maps.test.mts`: quét `apps/mobile/src` + `apps/mobile/app` → **không** có import `react-native-maps` (FR-033 / SC-010)

### Implementation for Ticket 3

- [x] T035 [P] [T3] Cài dependency **CHỈ trong mobile**: `pnpm.cmd --dir apps/mobile add @maplibre/maplibre-react-native@11.5.2 @types/geojson` — verify `apps/mobile/package.json` + `apps/mobile/pnpm-lock.yaml` chỉ đổi trong scope mobile; **KHÔNG** `pnpm add` ở root
- [x] T036 [P] [T3] Tạo `apps/mobile/src/lib/goong-map-style.ts`: `GoongMapStyleId`, `goongMapStyleUrl()`, `goongMapStyleIdForScheme()` — thuần, không import RN
- [x] T037 [T3] Sửa `apps/mobile/src/lib/config.ts`: thêm `goongMapTilesKey`; `isMapConfigured()` đọc `EXPO_PUBLIC_GOONG_MAPTILES_KEY`; giữ `googleMapsApiKey` để rollback được nhưng **không** dùng cho Map tab
- [x] T038 [T3] Sửa `apps/mobile/app.config.ts`: đăng ký plugin `@maplibre/maplibre-react-native`; copy `GOONG_MAPTILES_KEY` → `EXPO_PUBLIC_GOONG_MAPTILES_KEY` lúc config được evaluate; **không** dựa vào `expo prebuild` để sinh thay đổi native
- [x] T039 [T3] Sửa `apps/mobile/src/components/map/garage-map.tsx`: viết lại theo MapLibre — `<Map mapStyle={styleUrl}>` + `<Camera center zoom />` + `cameraRef.current.easeTo({ center: [lng, lat] })`; `<Marker lngLat={[lng, lat]} anchor="center">` cho rider / garage / mechanic; `<UserLocation />` cho vị trí rider (FR-023); control "Về vị trí của tôi" + "Tìm lại khu vực này" (giữ nguyên); `accessibilityLabel` cho map surface (FR-024); **style đổi theo theme** (FR-021)
- [x] T040 [T3] Sửa `apps/mobile/src/components/map/garage-marker.tsx`: giữ nguyên quy tắc icon + màu (FR-022); chỉ đổi phần render cho MapLibre
- [x] T041 [T3] Sửa `apps/mobile/scripts/check-android-prebuild.cjs`: assert MapLibre **autolink được** (không cần prebuild) và assert style key không bị ghi literal vào file native
- [x] T042 [T3] Thêm `EXPO_PUBLIC_GOONG_MAPTILES_KEY` vào `apps/mobile/.env.example` (giá trị rỗng) và `apps/mobile/.env` (không commit)
- [x] T043 [T3] Chạy `pnpm.cmd --dir apps/mobile run prebuild:android` — **bắt buộc**
- [x] T044 [T3] Chạy `pnpm.cmd run check:mobile-native-sync` — **bắt buộc**, phải pass
- [x] T045 [T3] Review `git diff apps/mobile/android` — xác nhận **không** có thay đổi native bắt buộc nào từ MapLibre (autolink tự lo); thay đổi duy nhất có thể xuất hiện là entry autolinking do Expo sinh
- [x] T046 [T3] Chạy `pnpm.cmd --dir apps/mobile run test` — T032..T034 chuyển từ đỏ sang xanh; `pnpm.cmd run typecheck:mobile`; `pnpm.cmd run lint:mobile`

**Checkpoint**: Ticket 3 xong. Bản đồ render bằng MapLibre + style Goong.

---

## TICKET 4 — Mobile contract capability-based + chỉ đường (`apps/mobile`)

**Goal**: Client dùng contract capability-based, card chỉ hiện affordance có thật, thêm hook + overlay chỉ đường (polyline + km + phút), nút "Bắt đầu dẫn đường" mở app bản đồ của máy.

**Independent Test**: `pnpm.cmd --dir apps/mobile run test` pass; garage không có `phone_number` → không có nút Gọi; garage không có `rating` → hiện "Chưa có đánh giá"; chọn tiệm → gọi `/api/v1/places/directions` → vẽ polyline + hiện km/phút.

### Tests for Ticket 4 (viết TRƯỚC, phải FAIL)

- [x] T047 [P] [T4] Test `apps/mobile/src/lib/__tests__/places-service.test.mts`:
  - `fetchNearbyGarages()` trả `garages`/`mechanics` mặc định `[]` khi response thiếu
  - `fields` được giữ nguyên từ response
  - `fetchPlaceDirections()` gọi đúng path + query (`from_lat/from_lng/to_lat/to_lng/vehicle`)
  - Lỗi API → `ApiError` với message tiếng Việt
- [x] T048 [P] [T4] Test `apps/mobile/src/lib/__tests__/map-directions.test.mts` (sửa file có sẵn):
  - `buildMapsUri` → deep-link mở app bản đồ của máy
  - `openMapsUri` fallback sang bản đồ web khi máy không có app bản đồ
  - Giữ nguyên `buildDirectionsUrl` / `buildWebDirectionsUrl` / `buildTelUrl` / `openDirections` / `openDialer`
- [x] T049 [P] [T4] Test `apps/mobile/src/components/map/__tests__/garage-card.logic.test.mts` (helper thuần):
  - Garage không có `phone_number` → `hasCallAction = false`
  - Garage có `phone_number` → `hasCallAction = true`
  - Garage không có `rating` → nhãn "Chưa có đánh giá" (KHÔNG `0`)
  - Garage không có `is_open` → nhãn "—" (KHÔNG đoán)
  - Garage không có `address` → không render dòng địa chỉ
- [x] T050 [P] [T4] Test `apps/mobile/src/components/map/__tests__/route-overlay.logic.test.mts` (helper thuần):
  - `formatRouteDistanceLabel(m)` → `"2,8 km"` (dấu phẩy thập phân)
  - `formatRouteDurationLabel(s)` → `"7 phút"`
  - `routeCoordinatesToGeoJson(coordinates)` → GeoJSON `LineString` `[lng, lat]`
  - Geometry rỗng → `null` (KHÔNG vẽ polyline rỗng)

### Implementation for Ticket 4

- [x] T051 [P] [T4] Sửa `apps/mobile/src/lib/places-service.ts`: `NearbyGarage` → capability-based (`address?`, `rating?`, `rating_count?`, `is_open?`, `phone_number?`, `maps_uri?`, `primary_type?`, `fields?`); `NearbyGarageResult.mock`; `google_maps_uri` → `maps_uri`
- [x] T052 [P] [T4] Tạo `apps/mobile/src/lib/place-directions-service.ts`: `PlaceDirectionsResult`, `fetchPlaceDirections()` dùng `apiGet` của project (FR-035)
- [x] T053 [P] [T4] Sửa `apps/mobile/src/lib/map-directions.ts`: thêm `buildMapsUri()` + `openMapsUri()` (deep-link app bản đồ của máy, fallback web) (FR-027); giữ nguyên các helper cũ
- [x] T054 [P] [T4] Tạo `apps/mobile/src/components/map/garage-card.logic.ts`: helper thuần `hasCallAction`, `hasAddress`, `ratingLabelFor`, `openLabelFor` — chỉ hiện affordance khi field **có thật** (FR-028, FR-029)
- [x] T055 [T4] Sửa `apps/mobile/src/components/map/garage-card.tsx`: dùng helper ở T054; nút Gọi chỉ hiện khi có `phone_number`; nút chỉ đường dùng `maps_uri`
- [x] T056 [T4] Tạo `apps/mobile/src/hooks/use-place-directions.ts`: state machine (idle/loading/success/error) + sequence guard; `clear()` khi đổi tiệm
- [x] T057 [T4] Tạo `apps/mobile/src/components/map/route-overlay.tsx` + `route-overlay.logic.ts`: `GeoJSONSource` + `LineLayer` (chèn dưới symbol layer để nhãn đường đọc được) + chip km/phút; **không** vẽ polyline khi provider lỗi (FR-011/US3-4)
- [x] T058 [T4] Sửa `apps/mobile/app/rider/(tabs)/map.tsx`: nối hook chỉ đường + overlay; chọn tiệm → gọi chỉ đường → camera focus; nút "Bắt đầu dẫn đường" → `openMapsUri`; giữ nguyên cấu trúc permission gate + sheet 3 snap point (FR-025)
- [x] T059 [T4] Chạy `pnpm.cmd --dir apps/mobile run test` — T047..T050 chuyển từ đỏ sang xanh; `pnpm.cmd run typecheck:mobile`; `pnpm.cmd run lint:mobile`

**Checkpoint**: UI chỉ đường hoàn chỉnh.

---

## Phase 8: Polish & Cross-Cutting

- [x] T060 [P] Cập nhật `apps/mobile/AGENTS.md`: mục 4.23 viết lại cho Goong (provider Goong, MapLibre, `EXPO_PUBLIC_GOONG_MAPTILES_KEY`, `maps_uri`, capability contract, route chỉ đường, yêu cầu dev build)
- [x] T061 [P] Cập nhật `AGENTS.md` (root): thêm route `GET /api/v1/places/directions` vào mục "API Routes"; thêm `GOONG_API_KEY` / `GOONG_*` vào "Environment Variables"; ghi rõ provider REST key backend-only và Maptiles key client-side; cập nhật mô tả `GET /api/v1/places/nearby` (Goong, capability-based, `mock`)
- [x] T062 [P] Cập nhật `apps/mobile/DEVICE-SMOKE-TEST.md`: checklist Map tab mới (MapLibre dev build, style Goong, dark mode, chỉ đường)
- [x] T063 [P] Cập nhật `apps/mobile/NATIVE-CONFIG-WORKFLOW.md` nếu có mục Maps SDK → ghi rõ MapLibre autolink, không cần prebuild
- [x] T064 Chạy đầy đủ: `pnpm.cmd run typecheck`, `pnpm.cmd run lint`, `pnpm.cmd run test`, `pnpm.cmd run typecheck:mobile`, `pnpm.cmd run lint:mobile`, `pnpm.cmd --dir apps/mobile run test`, `pnpm.cmd --dir apps/mobile run prebuild:android`, `pnpm.cmd run check:mobile-native-sync`
- [x] T065 [P] Gate secret: `rg -n "GOONG_API_KEY" apps/mobile` → **không** có match (trừ tài liệu nói về việc cấm); `rg -n "GOONG_MAPTILES_KEY" apps/api` → **không** có match; `rg -n "SUPABASE_SERVICE_ROLE_KEY|GEMINI_API_KEY|INTERNAL_WORKER_SECRET|DATABASE_URL" apps/mobile` → chỉ tài liệu + `.env` local
- [x] T066 [P] Gate: `rg -n "react-native-maps" apps/mobile/src apps/mobile/app` → **không** có match (package.json giữ là chủ ý)
- [x] T067 [P] Gate: `git diff apps/web` → **không** có thay đổi nào liên quan map/places
- [x] T068 [P] Gate: `git diff --stat apps/api/src/features/route-eta` → **không** có thay đổi nào; `rg -n "GOOGLE_ROUTES_API_KEY" apps/api/.env.example` → **vẫn còn** (FR-017)
- [x] T069 [P] Gate: xác nhận **không** có file migration mới cho feature này (feature read-only)
- [ ] T070 Smoke test thực tế trên device theo `quickstart.md` Section E — ghi model, Android version, Expo SDK, thời điểm, ảnh chụp. **CHƯA LÀM** — cần thiết bị thật + `EXPO_PUBLIC_GOONG_MAPTILES_KEY` + `GOONG_API_KEY` đã cấu hình

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 (Setup)**: không dependency → làm trước.
- **Ticket 1**: phụ thuộc Phase 1. Độc lập với Ticket 2 và 3.
- **Ticket 2**: phụ thuộc Phase 1. Độc lập với Ticket 1 và 3.
- **Ticket 3**: phụ thuộc Phase 1. Độc lập với Ticket 1 và 2 (chỉ cần mobile).
- **Ticket 4**: phụ thuộc Ticket 1 + 2 + 3.
- **Phase 8 (Polish)**: phụ thuộc tất cả.

### Parallel Opportunities

- T007/T008/T009/T010 (test Ticket 1) → chạy song song.
- T011/T012/T013 (types + schemas) → chạy song song.
- T021/T022/T023/T024 (test Ticket 2) → chạy song song.
- T032/T033/T034 (test Ticket 3) → chạy song song.
- T035 (cài dependency) → chạy song song với T036/T037.
- T047/T048/T049/T050 (test Ticket 4) → chạy song song.
- T051/T052/T053/T054 → chạy song song (file khác nhau).

### Within Each Ticket

- Test **phải FAIL** trước khi implement.
- Schema/contract → provider → service → route → test.

---

## Implementation Strategy

### MVP First (Ticket 1 + 2 + 3 + 4)

1. Phase 1 Setup
2. Ticket 1 Backend Goong provider + capability contract
3. Ticket 2 Backend directions
4. Ticket 3 Mobile MapLibre
5. Ticket 4 Mobile contract + chỉ đường
6. STOP & VALIDATE: smoke test trên device

---

## Notes

- [P] = chạy song song được (file khác nhau, không phụ thuộc).
- Mỗi task test phải fail trước, pass sau.
- **Không** thêm dependency ở root workspace.
- **Không** sửa `apps/web` — bắt buộc.
- **Không** commit `apps/mobile/.env`, `apps/api/.env.local`, hay bất kỳ secret nào.
- **Không** tạo migration DB cho feature này.
- Mọi thay đổi `apps/mobile/app.config.ts` → `prebuild:android` + `check:mobile-native-sync`.
- **Không** xoá `GOOGLE_ROUTES_API_KEY` / feature `route-eta`.
- **Không** gỡ `react-native-maps` khỏi `package.json` (giữ để rollback).
- Không push, commit hay deploy nếu chưa được phép.
