# Quickstart: Migrate Map Tab to Goong Maps

**Feature**: `specs/024-mobile-map-goong-migration`
**Date**: 2026-12-01
**Supersedes**: `specs/023-mobile-map-garage-nearby/quickstart.md`

---

## Section A — Backend setup (`apps/api`)

### A1. Environment variables

Goong issues **two** key types. They are NOT interchangeable:

| Key | Used for | Where it lives |
|---|---|---|
| **API Key** | REST: autocomplete, place detail, directions | `apps/api/.env.local` → `GOONG_API_KEY` (**backend-only secret**) |
| **Maptiles Key** | map style + tiles | `apps/mobile/.env` → `EXPO_PUBLIC_GOONG_MAPTILES_KEY` (**client-side**, not a secret) |

Add to `apps/api/.env.local` (git-ignored):

```dotenv
# Goong Maps (backend only). REST API Key — KHÔNG bao giờ đưa vào mobile bundle.
# Để trống -> provider disabled -> endpoint trả provider_status = "disabled".
GOONG_API_KEY=
GOONG_BASE_URL=https://rsapi.goong.io
# Bật/tắt provider. false (mặc định) hoặc thiếu key -> disabled.
GOONG_PLACES_ENABLED=false
# Số từ khoá tiếng Việt dùng để tìm tiệm sửa xe (tối đa 3).
GOONG_SEARCH_KEYWORDS=tiệm sửa xe máy,sửa xe máy,garage xe máy
# Số kết quả autocomplete mỗi từ khoá.
GOONG_AUTOCOMPLETE_LIMIT=5
# Số kết quả tốt nhất được gọi Place Detail.
GOONG_PLACE_DETAIL_TOP_N=5
PLACES_TIMEOUT_MS=3000
PLACES_CACHE_TTL_SECONDS=600
PLACES_MAX_RADIUS_METERS=10000
PLACES_RATE_LIMIT_PER_MINUTE=60

# Route chỉ đường (dùng chung key REST, nhưng hạn mức riêng).
GOONG_DIRECTIONS_ENABLED=true
GOONG_DIRECTIONS_CACHE_TTL_SECONDS=600
GOONG_DIRECTIONS_RATE_LIMIT_PER_MINUTE=30
```

Add the same variables with empty values to `apps/api/.env.example` (committed template).

> **Never** name a Goong REST variable with an `EXPO_PUBLIC_` or `NEXT_PUBLIC_` prefix.

### A2. Run the backend

```powershell
pnpm.cmd run dev:api
```

### A3. Verify the endpoint by hand

With the key absent, the endpoint must return `provider_status = "disabled"` and HTTP 200:

```powershell
$token = "<supabase access token cho tài khoản rider>"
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
  "mock": false,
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
| Mechanic-role token | `403` |

### A4. Mock mode (không cần key)

Để kiểm chứng UI khi chưa có key:

```dotenv
GOONG_PLACES_ENABLED=false
GOONG_MOCK_ENABLED=true
```

Expected: `provider_status = "available"`, `mock = true`, và `garages` có dữ liệu mẫu định vị quanh toạ độ rider. **Không** có request mạng ra ngoài.

### A5. Route chỉ đường

```powershell
curl.exe -s -H "Authorization: Bearer $token" `
  "http://localhost:3000/api/v1/places/directions?from_lat=10.8231&from_lng=106.6297&to_lat=10.8251&to_lng=106.6311&vehicle=motorcycle"
```

Expected (key hợp lệ):

```json
{
  "origin": { "latitude": 10.8231, "longitude": 106.6297 },
  "destination": { "latitude": 10.8251, "longitude": 106.6311 },
  "vehicle": "motorcycle",
  "vehicle_fallback": false,
  "distance_meters": 2830,
  "duration_seconds": 420,
  "geometry": { "type": "LineString", "coordinates": [[106.6297, 10.8231], [106.6311, 10.8251]] },
  "provider_status": "available",
  "provider_message": null,
  "cached": false,
  "generated_at": "..."
}
```

Lưu ý: `geometry.coordinates` là **thứ tự GeoJSON** (`[longitude, latitude]`).

---

## Section B — Mobile setup (`apps/mobile`)

### B1. Cài dependency

```powershell
pnpm.cmd --dir apps/mobile add @maplibre/maplibre-react-native@11.5.2 @types/geojson
```

> **TUYET DOI KHONG** chạy `pnpm add` ở workspace root — sẽ phá lockfile boundary của mobile.

Verify `apps/mobile/package.json` gained the two packages and that `apps/mobile/pnpm-lock.yaml` changed only inside the mobile scope.

`react-native-maps` **được giữ lại** trong `package.json` để rollback nhanh, nhưng source **không được import** nó nữa (FR-033).

### B2. Environment variables

Add to `apps/mobile/.env` (git-ignored):

```dotenv
# Goong Maptiles Key — dùng cho style + tile. KHÔNG phải secret: key này nằm
# trong URL của style vector mà map view tải về. Goong bảo vệ bằng URL
# restriction (origin) của chính nó.
# Để trống -> Map tab hiện trạng thái "Bản đồ đang được cấu hình".
EXPO_PUBLIC_GOONG_MAPTILES_KEY=
```

Add the same variable with an empty value to `apps/mobile/.env.example`.

`EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` giữ nguyên trong file (không xoá) để rollback được; chỉ không còn dùng cho Map tab.

### B3. Cấu hình native

`apps/mobile/app.config.ts` phải:

1. Đăng ký plugin MapLibre:

```ts
plugins: [
  // ...
  '@maplibre/maplibre-react-native',
]
```

2. Copy Maptiles Key sang biến `EXPO_PUBLIC_*` **tại config time** (cùng process với Metro / EAS Build), để `isMapConfigured()` trong `src/lib/config.ts` và style URL luôn khớp:

```ts
const goongMapTilesKey =
  process.env.EXPO_PUBLIC_GOONG_MAPTILES_KEY ??
  process.env.GOONG_MAPTILES_KEY ??
  '';

if (goongMapTilesKey && !process.env.EXPO_PUBLIC_GOONG_MAPTILES_KEY) {
  process.env.EXPO_PUBLIC_GOONG_MAPTILES_KEY = goongMapTilesKey;
}
```

> **Không** viết literal `"process.env.EXPO_PUBLIC_GOONG_MAPTILES_KEY"` vào `app.json` — style URL sẽ chứa đúng chuỗi đó và bản đồ không tải được.

3. **KHÔNG** dựa vào `expo prebuild` để sinh ra bất kỳ thay đổi native nào. `apps/mobile/android` được commit và EAS Build bỏ qua prebuild. MapLibre Android được autolink qua `autolinkLibrariesWithApp()` — không cần sửa file native.

### B4. Đồng bộ native

Bất kỳ thay đổi nào ở `app.config.ts` đều cần:

```powershell
pnpm.cmd --dir apps/mobile run prebuild:android
pnpm.cmd run check:mobile-native-sync
```

Cả hai phải pass. Sau đó review diff:

```powershell
git diff apps/mobile/android
```

Kỳ vọng: **không có** thay đổi native bắt buộc nào từ MapLibre (autolink tự lo). Thay đổi duy nhất có thể xuất hiện là các entry autolinking trong `android/settings.gradle` / `android/app/build.gradle` do Expo sinh ra. Không có thay đổi ngoài ý muốn.

### B5. Chạy app

```powershell
pnpm.cmd --dir apps/mobile run android
```

> **Bắt buộc dùng dev build.** MapLibre Native **không chạy được trong Expo Go** (nó không thuộc Expo SDK và cần New Architecture). Repo đã có `expo-dev-client` và profile `development` có `developmentClient: true`.
>
> Nếu bạn đang dùng Expo Go: màn hình Map sẽ crash với "Native module not found". Hãy dựng dev build trước.

---

## Section C — Lấy key Goong

### C1. Tạo tài khoản

1. Vào <https://account.goong.io> → đăng ký / đăng nhập.
2. **Overview → API Key → Create Key**.

### C2. API Key (REST — secret)

- Tạo key cho REST.
- Bảo vệ bằng **URL restriction**: chỉ cho phép origin của backend (`https://careonroad.dpdns.org` và `http://localhost:3000` khi dev).
- Copy vào `apps/api/.env.local` làm `GOONG_API_KEY`, set `GOONG_PLACES_ENABLED=true`.

### C3. Maptiles Key (client-side — không phải secret)

- Tạo key cho **Maptiles / map view**.
- Bảo vệ bằng URL restriction theo origin mà app dùng.
- Copy vào `apps/mobile/.env` làm `EXPO_PUBLIC_GOONG_MAPTILES_KEY`.

> **Hạn mức Free Tier:**
>
> | Hạng mục | Hạn mức |
> |---|---|
> | REST requests | 30.000 / tháng (≈1.000 / ngày) |
> | Map loads (Maptiles) | ~1.000 / tháng |
> | Tần suất | 5 req/s |
>
> Backend giữ mức dùng thấp bằng cache 10 phút + single-flight: một lần tìm kiếm (cache miss) tốn **tối đa 8 request** (3 autocomplete + 5 Place Detail). Đây là giới hạn cứng đã viết trong `SC-003`.

---

## Section D — Hiệu chỉnh `radius` của Goong Autocomplete ✅ ĐÃ XÁC MINH

Tài liệu Goong mâu thuẫn: Autocomplete ghi `radius` có **đơn vị km** ("Mặc định là 50") nhưng ví dụ lại dùng `2000`.

**Đã đo với key thật ngày 2026-12-01** (tâm tìm kiếm: Quận 1, TP.HCM):

| `radius` | `distance_meters` của các kết quả |
|---|---|
| `3` | 3412, 3715, 926, 2000, 1377 |
| `5000` | 3412, 3489, 6179, 8519, 10409 |
| `10000` | 3412, 3489, 6179, 8519, 10409 |

**Kết luận:**

1. Đơn vị là **MÉT**. `radius=3` không phải 3 km mà là 3 mét (provider vẫn trả kết quả cách 3.4 km).
2. `radius` **KHÔNG lọc** kết quả khi có `origin`: `5000` và `10000` trả về cùng một tập. Nó là tham số chuyển sau cho API, không phải bộ lọc. Khoảng cách thật do `PLACES_MAX_RADIUS_METERS` và bộ lọc của service quyết định.

**Hành động đã áp dụng:**

- Đổi tên hằng số `GOONG_AUTOCOMPLETE_RADIUS_KM` → `GOONG_AUTOCOMPLETE_RADIUS_METERS`.
- Đổi giá trị mặc định `3` → `5000` (mét).
- Đổi biến môi trường `GOONG_AUTOCOMPLETE_RADIUS_KM` → `GOONG_AUTOCOMPLETE_RADIUS_METERS`.
- `boundedInteger` của biến này: min `100`, max `50_000` (giá trị cũ max `50` sẽ clamp `5000` về `50`).

---

## Section D2 — Profile phương tiện của Goong Directions ✅ ĐÃ XÁC MINH

Goong **không** chấp nhận `vehicle=motorcycle`. Probe với key thật ngày 2026-12-01:

| `vehicle` | HTTP | Body |
|---|---|---|
| `motorcycle` | 400 | `unknown variant \`motorcycle\`, expected one of \`car\`, \`bike\`, \`truck\`, \`taxi\`, \`hd\`` |
| `motorbike` | 400 | `unknown variant \`motorbike\`` |
| `bicycle` | 400 | `unknown variant \`bicycle\`` |
| `car` | 200 | OK |
| **`bike`** | **200** | **OK** |

**Hệ quả nếu gửi `motorcycle`:** provider trả 400 → adapter thử lại với `car` → **mỗi lượt chỉ đường tốn 2 REST request thay vì 1**, và tuyến trả về là ước tính của xe ô tô chứ không phải xe máy.

**Hành động đã áp dụng:** bảng ánh xạ `PROVIDER_VEHICLE_TOKEN` trong `goong-directions.provider.ts` (`motorcycle` → `bike`, `car` → `car`). Contract phía client **giữ nguyên** `PlaceDirectionsVehicle = "motorcycle" | "car"` — đó là ngôn ngữ nghiệp vụ của sản phẩm; chỉ token gửi lên provider đổi.

---

## Section D3 — Smoke test live (opt-in, tốn quota)

`apps/api/src/features/places/__tests__/goong-live-smoke.test.ts` là test **gọi mạng thật**, bị **loại khỏi** `vitest.config.ts` để `pnpm.cmd test` không bao giờ đốt quota của người vận hành. Chạy tường minh:

```powershell
pnpm.cmd --filter @careonroad/api exec vitest run --config vitest.live.config.ts
```

Ngân sách quota: **tối đa 3 request** mỗi lần chạy (1 Autocomplete + 1 Place Detail + 1 Directions).

---

## Section E — Kiểm chứng thủ công trên thiết bị

| # | Bước | Kỳ vọng |
|---|---|---|
| E1 | Mở tab Bản đồ | Màn hình hướng dẫn xin quyền + hành động chính |
| E2 | Bấm hành động chính, cho phép | Bản đồ căn giữa vị trí rider; marker rider hiện |
| E3 | Chờ kết quả | Marker tiệm sửa xe trên bản đồ + dòng tương ứng trong danh sách |
| E4 | Kiểm tra nền bản đồ | Nền là **Goong** (không phải Google). Xác minh bằng request tới `tiles.goong.io` |
| E5 | Đổi hệ thống sang dark mode | Nền bản đồ đổi sang style tối của Goong (không phải style sáng phủ màu) |
| E6 | Xem một dòng tiệm | Tên, khoảng cách, địa chỉ; nút Gọi chỉ hiện khi có `phone_number`; rating hiện "Chưa có đánh giá" khi provider không có |
| E7 | Chạm một tiệm | Camera di chuyển, sheet mở rộng, hiện đủ thông tin |
| E8 | Chạm tiệm (đã chọn) | Polyline được vẽ từ vị trí rider tới tiệm, hiện km + phút |
| E9 | Chạm "Bắt đầu dẫn đường" | Ứng dụng bản đồ của máy mở với điểm đến là tiệm |
| E10 | Từ chối quyền, mở lại tab | Màn hình hướng dẫn có nút "Mở cài đặt hệ thống" + nút "Thử lại" |
| E11 | Từ cài đặt quay lại, bấm "Thử lại" | Bản đồ tải lại |
| E12 | Tắt dịch vụ vị trí | Trạng thái "Không lấy được vị trí" + nút "Thử lại" |
| E13 | Kéo bản đồ, bấm "Tìm lại khu vực này" | Tìm kiếm mới cho khu vực mới |
| E14 | Bấm "Về vị trí của tôi" | Bản đồ về vị trí rider |
| E15 | Mở tab Bản đồ lại trong 10 phút | Backend báo `cached: true`; số request Goong không tăng |

---

## Section F — Kiểm chứng tự động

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

### Gate: không rò rỉ secret

```powershell
rg -n "GOONG_API_KEY" apps/mobile
```

Expected: **không có** match nào trong `apps/mobile` (trừ tài liệu nói về việc cấm). REST key là backend-only.

```powershell
rg -n "GOONG_MAPTILES_KEY" apps/api
```

Expected: **không có** match nào trong `apps/api` (trừ tài liệu). Maptiles key là client-side.

### Gate: đã bỏ `react-native-maps` khỏi source

```powershell
rg -n "react-native-maps" apps/mobile/src apps/mobile/app
```

Expected: **không có** match nào. (`package.json` vẫn còn — đó là chủ ý, để rollback.)

### Gate: `apps/web` không đổi

```powershell
git diff --stat apps/web
```

Expected: không có thay đổi nào liên quan map/places.

---

## Section G — Lỗi thường gặp

| Triệu chứng | Nguyên nhân | Cách sửa |
|---|---|---|
| Crash "Native module ... not found" khi mở Map | Đang chạy Expo Go | MapLibre không chạy được trong Expo Go → dựng dev build: `pnpm.cmd --dir apps/mobile run android` |
| Bản đồ trắng, style không tải | `EXPO_PUBLIC_GOONG_MAPTILES_KEY` rỗng | Đặt key vào `apps/mobile/.env`, dựng lại app |
| Style URL chứa đúng chuỗi `process.env...` | `app.config.ts` không copy giá trị sang biến `EXPO_PUBLIC_*` | Sửa `app.config.ts` theo B3 rồi `prebuild:android` |
| `provider_status = "disabled"` | `GOONG_API_KEY` rỗng hoặc `GOONG_PLACES_ENABLED=false` | Đặt cả hai trong `apps/api/.env.local` rồi restart API |
| `provider_status = "unavailable"` | Key sai hoặc URL restriction không cho phép origin backend | Kiểm tra key và restriction |
| `provider_status = "quota_exceeded"` | Hết hạn mức 30.000 request/tháng | Chờ tháng sau, hoặc nâng hạn mức có chủ ý |
| Không có tiệm nào dù có dữ liệu thật | `radius` của Goong đang dùng sai đơn vị | Làm Section D |
| `geometry.coordinates` bị đảo | Đang đọc nhầm thứ tự | GeoJSON là `[lng, lat]` — xem contract |
| Nút Gọi không hiện | Provider không cung cấp `phone_number` | Đúng thiết kế (FR-028). Nếu Goong có trả field này ở Place Detail, thêm vào capability list |
| Bản đồ vẽ nhưng không có polyline | Provider trả polyline rỗng | Kiểm tra `overview_polyline.points` trong response thật |
