# Feature Specification: Migrate Map Tab to Goong Maps

**Feature Branch**: `feature/mobile-map-goong-migration`
**Created**: 2026-12-01
**Status**: Draft
**Input**: User description: "Chuyển toàn bộ Tab Bản đồ (tìm tiệm sửa xe gần đó) từ Google Maps/Places sang Goong Maps (goong.io) để hiển thị đúng chủ quyền Hoàng Sa / Trường Sa, dữ liệu tiệm sửa xe phong phú tại Việt Nam, và nằm trong gói Free Tier của Goong. Giữ `apps/web` nguyên vẹn."

**Supersedes**: `specs/023-mobile-map-garage-nearby` (feature vẫn tồn tại, nhưng provider, engine bản đồ và hợp đồng chỉ đường được thay thế). Tài liệu 023 giữ lại như lịch sử; tài liệu này là nguồn sự thật cho trạng thái **sau** khi chuyển đổi.

## Overview

Feature 023 dựng Tab Bản đồ trên `react-native-maps` + `PROVIDER_GOOGLE` và `Google Places API (New)` Nearby Search. Ba vấn đề không giải quyết được bằng cấu hình:

1. **Chủ quyền.** Bản đồ Google hiển thị đường biên cũ (Hoàng Sa / Trường Sa thuộc địa phận cũ). Goong cập nhật dữ liệu theo đơn vị hành chính mới.
2. **Dữ liệu tiệm sửa xe.** Google Places không có taxonomy "sửa xe máy"; Goong có dữ liệu POI Việt Nam sâu hơn cho mảng dịch vụ xe.
3. **Chi phí & phụ thuộc.** Google Places (New) là SKU trả phí; Goong có Free Tier 30.000 REST request/tháng + 120.000 map loads.

Thay đổi này **thay thế toàn bộ tầng provider** của Tab Bản đồ, không đổi ngữ cảnh sản phẩm: rider vẫn thấy vị trí của mình, danh sách tiệm sửa xe gần đó, thợ CareOnRoad, và các hành động gọi / chỉ đường.

### Những gì **không** đổi (ràng buộc phạm vi)

- `apps/web` — không đụng tới.
- Feature `route-eta` (`/api/v1/assignments/[id]/route-eta`) — vẫn dùng `GOOGLE_ROUTES_API_KEY`. Cấu hình Google đã có sẵn không bị thay đổi.
- `apps/api/src/features/route-eta/**` — không sửa.
- `GOOGLE_PLACES_*` cũng **không** bị gỡ khỏi `apps/api` cho tới khi adapter Goong đã pass; xem FR-030.
- Database — không có migration mới.
- Luồng nghiệp vụ (service request / assignment / quote / payment) — không đụng tới.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Rider sees their position and nearby garages on a Vietnamese map (Priority: P1)

Rider mở Tab Bản đồ. Bản đồ nền là Goong Maps (nền tối khi app ở dark mode). Rider cấp quyền vị trí, bản đồ căn giữa vị trí hiện tại, các marker tiệm sửa xe và thợ CareOnRoad hiện xung quanh, và danh sách bên dưới cho phép xem từng tiệm mà không rời tab.

**Why this priority**: Đây là giá trị cốt lõi. Không có bản đồ và danh sách thì mọi phần còn lại của feature vô dụng.

**Independent Test**: Cấp quyền vị trí trên thiết bị, mở Tab Bản đồ, xác nhận bản đồ nền Goong hiển thị (không phải Google), căn đúng vị trí rider, marker tiệm sửa xe xuất hiện, và danh sách hiển thị tên + khoảng cách + địa chỉ.

**Acceptance Scenarios**:
1. **Given** rider chưa quyết định quyền vị trí, **When** mở Tab Bản đồ, **Then** app giải thích bằng lời dễ hiểu vì sao cần GPS kèm một hành động chính để tiếp tục.
2. **Given** rider cấp quyền, **When** bản đồ tải xong, **Then** bản đồ căn giữa vị trí rider và marker rider hiện (chấm xanh thương hiệu, icon `navigation`).
3. **Given** rider cấp quyền và có kết quả, **When** kết quả về, **Then** mỗi tiệm sửa xe có một marker trên bản đồ và một dòng tương ứng trong danh sách.
4. **Given** app ở dark mode, **When** bản đồ render, **Then** nền bản đồ là style tối của Goong, không phải style sáng phủ màu.
5. **Given** không tìm thấy tiệm nào trong bán kính, **When** danh sách render, **Then** hiện trạng thái tường minh "không có tiệm gần đây" thay vì danh sách rỗng.

---

### User Story 2 - Rider recovers when location access is unavailable (Priority: P1)

Rider từ chối quyền vị trí, hoặc tắt dịch vụ vị trí trên máy, không bao giờ thấy bản đồ trắng hoặc vỡ. App nói rõ cần làm gì và đưa đường thoát.

**Why this priority**: Từ chối quyền là lỗi phổ biến nhất của một feature bản đồ. Không xử lý thì tab trông như hỏng.

**Independent Test**: Từ chối quyền, mở Tab Bản đồ, xác nhận màn hình hướng dẫn xuất hiện với hành động "mở cài đặt hệ thống" và hành động "thử lại" hoạt động.

**Acceptance Scenarios**:
1. **Given** rider từ chối quyền, **When** mở Tab Bản đồ, **Then** app giải thích quyền là bắt buộc và đưa ra hành động mở cài đặt vị trí của hệ điều hành.
2. **Given** rider cấp quyền nhưng tắt dịch vụ vị trí, **When** app yêu cầu toạ độ, **Then** app báo vị trí không khả dụng bằng lời dễ hiểu và đưa ra hành động thử lại.
3. **Given** rider quay lại từ cài đặt, **When** bấm "Thử lại", **Then** app xin quyền lại và tiếp tục vào bản đồ.

---

### User Story 3 - Rider searches for garages and gets route guidance (Priority: P2)

Rider xem danh sách tiệm sửa xe, chạm vào một tiệm để bản đồ đưa camera tới và hiện đường đi từ vị trí hiện tại tới tiệm, kèm khoảng cách và thời gian ước tính. Rider có thể bấm "Bắt đầu dẫn đường" để mở ứng dụng bản đồ của máy.

**Why this priority**: Tìm kiếm là phần giá trị nhất của tab; chỉ đường nâng nó từ "danh sách" thành "cứu hộ trong 1 thao tác".

**Independent Test**: Chạm một tiệm, xác nhận polyline được vẽ trên bản đồ và hiện km + phút; bấm "Bắt đầu dẫn đường", xác nhận ứng dụng bản đồ của máy mở ra với điểm đến là tiệm.

**Acceptance Scenarios**:
1. **Given** rider chạm một tiệm trong danh sách, **When** camera di chuyển, **Then** sheet mở rộng và hiện đầy đủ thông tin tiệm.
2. **Given** rider chạm một tiệm, **When** request chỉ đường thành công, **Then** bản đồ vẽ polyline từ vị trí rider tới tiệm và hiện khoảng cách (km) + thời gian (phút).
3. **Given** rider chạm "Bắt đầu dẫn đường", **When** hành động chạy, **Then** ứng dụng bản đồ của máy mở với điểm đến là tiệm; nếu máy không có ứng dụng bản đồ thì mở bản đồ web.
4. **Given** dịch vụ chỉ đường lỗi, **When** rider chạm tiệm, **Then** app hiện thông báo không kỹ thuật và **không** vẽ polyline sai.

---

### User Story 4 - Rider survives provider failure without a broken screen (Priority: P2)

Tích hợp Goong thất bại vì lý do ngoài tầm kiểm soát của rider — chưa cấu hình key, hết quota, timeout, payload lỗi. App vẫn dùng được và giải thích tình hình.

**Why this priority**: Key Goong chưa được cấp phát tại thời điểm triển khai, nên trạng thái này chắc chắn xảy ra sớm. Tab phải trông chờn chu, không phải lỗi thô.

**Independent Test**: Chạy backend không có `GOONG_API_KEY`, gọi endpoint, xác nhận HTTP 200 với `provider_status = "disabled"` và `garages = []`; app hiện trạng thái "đang được cấu hình" kèm nút thử lại.

**Acceptance Scenarios**:
1. **Given** backend chưa có key Goong, **When** rider tìm tiệm, **Then** app hiện "Tính năng đang được cấu hình" thay vì màn hình trắng.
2. **Given** provider hết quota, **When** rider tìm tiệm, **Then** app hiện "Đã hết hạn mức truy vấn" kèm nút thử lại — **không** hiện "không tìm thấy tiệm".
3. **Given** provider timeout, **When** rider tìm tiệm, **Then** app hiện "Tìm kiếm mất quá nhiều thời gian" kèm nút thử lại.

---

### User Story 5 - Operator tests the UI without burning Goong quota (Priority: P3)

Khi Goong bị chặn hoặc quota gần cạn, nhóm phát triển vẫn cần kiểm chứng UI (marker, danh sách, bottom sheet, dark mode, route) mà không đốt quota thật.

**Why this priority**: Đây là yêu cầu vận hành, không phải yêu cầu người dùng. Nhưng nó quyết định tốc độ xác minh của toàn bộ feature.

**Independent Test**: Bật mock mode, mở Tab Bản đồ, xác nhận danh sách có dữ liệu mẫu định vị quanh toạ độ rider, marker hiện, và response có `mock = true`.

**Acceptance Scenarios**:
1. **Given** `GOONG_MOCK_ENABLED=true`, **When** rider tìm tiệm, **Then** backend trả dữ liệu mẫu định vị quanh toạ độ rider, `provider_status = "available"`, và `mock = true`.
2. **Given** mock mode, **When** rider xem danh sách, **Then** mọi hành động (chọn, chỉ đường, gọi) hoạt động y như dữ liệu thật.

---

## Edge Cases

- Rider ở rất gần biên giới hành chính (đơn vị mới) → backend phải dùng đơn vị hành chính mới, không dùng tên cũ.
- Provider trả `predictions` rỗng cho một từ khoá nhưng có kết quả cho từ khoá khác → phải hợp nhất, không phải dừng ở từ khoá đầu.
- Cùng một tiệm trả về bởi nhiều từ khoá → dedupe theo `place_id`.
- `place_id` có ký tự đặc biệt (`/`, `+`, `=`) → phải URL-encode khi gọi Place Detail.
- Provider trả `distance_meters = null` (không truyền `origin`) → dùng khoảng cách thẳng tính local.
- `radius` của Goong Autocomplete: tài liệu mâu thuẫn giữa "km" và ví dụ `2000` → phải có một cách đo duy nhất, định nghĩa rõ, và đơn vị phải được hiệu chỉnh bằng key thật. Xem FR-026.
- Polyline rỗng hoặc không giải mã được → không vẽ polyline, hiện thông báo lỗi có kiểm soát.
- Goong trả `vehicle=motorcycle` không hỗ trợ → fallback `car` và ghi log cảnh báo.
- Đổi theme trong lúc bản đồ đang mở → phải đổi style nền bản đồ theo theme.
- Màn hình rất thấp (landscape) → bottom sheet không được che hết bản đồ.
- Rider kéo bản đồ trong lúc đang tải → response cũ không được ghi đè response mới.

## Requirements

### Backend — `apps/api`

- **FR-001**: Backend MUST expose `GET /api/v1/places/nearby` với contract provider-neutral, giữ nguyên tên route và cấu trúc response hiện tại.
- **FR-002**: Backend MUST có một provider Goong thay thế provider Google, implement đúng interface `PlacesProvider` hiện có, và được chọn qua biến môi trường.
- **FR-003**: `GOONG_API_KEY` MUST là credential backend-only. Nó MUST NOT xuất hiện trong mobile bundle, request từ client, log, error response, hay file commit.
- **FR-004**: Backend MUST tìm tiệm qua Goong Autocomplete với **nhiều từ khoá tiếng Việt** (tối đa 3 từ khoá), mỗi từ khoá `limit = 5`, và truyền `origin` để Goong trả `distance_meters`.
- **FR-005**: Backend MUST gọi Goong Place Detail cho tối đa **5** kết quả tốt nhất (cấu hình được) để lấy `formatted_address` và toạ độ chính xác, và MUST dedupe theo `place_id`.
- **FR-006**: Backend MUST hợp nhất kết quả nhiều từ khoá, sắp xếp theo khoảng cách tăng dần, và giới hạn tối đa 20 tiệm trả về.
- **FR-007**: Backend MUST giữ nguyên cache 10 phút + single-flight + rate-limit theo rider hiện có. Một provider failure MUST NOT được cache.
- **FR-008**: Backend MUST giữ nguyên việc ghép marker thợ CareOnRoad vào cùng response.
- **FR-009**: Backend MUST chuyển đổi provider failure (auth / quota / rate-limited / timeout / unreachable / malformed) thành `provider_status` có kiểm soát + thông điệp tiếng Việt an toàn, KHÔNG lộ chi tiết provider.
- **FR-010**: Backend MUST log provider failure dưới dạng structured record với `error_code` và `api_http_status`, và MUST NOT log verbatim body lỗi của Goong (có thể chứa tên dự án).
- **FR-011**: Backend MUST hỗ trợ mock mode: khi `GOONG_MOCK_ENABLED=true`, trả fixture định vị quanh toạ độ rider với `provider_status = "available"` và cờ boolean `mock = true` trong response. (Khi **không có** `GOONG_API_KEY`, provider trả `disabled` — xem US4-1 và FR-031. Hai trạng thái này là hai thông điệp khác nhau: "chưa cấu hình" ≠ "đang dùng dữ liệu mẫu".)
- **FR-012**: Backend MUST expose một route chỉ đường mới: `GET /api/v1/places/directions?from_lat=&from_lng=&to_lat=&to_lng=`, yêu cầu rider đã đăng nhập, và trả polyline **đã giải mã** thành mảng toạ độ cùng `distance_meters` và `duration_seconds`.
- **FR-013**: Route chỉ đường MUST dùng `vehicle = "motorcycle"`, và MUST fallback sang `car` nếu Goong từ chối giá trị này (kèm log cảnh báo).
- **FR-014**: Route chỉ đường MUST cache theo cặp toạ độ đã lượng tử hoá, và MUST rate-limit theo rider.
- **FR-015**: Contract của `NearbyGarage` MUST trở thành **capability-based**: field nào provider không cung cấp thì field đó vắng mặt (không phải `null` cứng). Điều này cho phép đổi provider trong tương lai mà không phá client.
- **FR-016**: `google_maps_uri` MUST được đổi tên thành `maps_uri` (trung tính về provider), giá trị là deep-link mở ứng dụng bản đồ của máy.
- **FR-017**: Backend MUST KHÔNG thay đổi feature `route-eta` và MUST KHÔNG xoá `GOOGLE_ROUTES_API_KEY` khỏi cấu hình.
- **FR-018**: Backend MUST KHÔNG tạo service request, assignment, quote hay payment. Feature này read-only.

### Mobile — `apps/mobile`

- **FR-019**: Bản đồ MUST được render bằng `@maplibre/maplibre-react-native` (MapLibre Native), dùng style vector chính thức của Goong: `goong_map_web.json` cho light và `goong_map_dark.json` cho dark.
- **FR-020**: `EXPO_PUBLIC_GOONG_MAPTILES_KEY` là client-side key được Goong restriction bảo vệ, nhúng trong app. Nó MUST NOT bị coi là secret và MUST KHÔNG xuất hiện trong backend env.
- **FR-021**: Style nền bản đồ MUST đổi theo theme hiện hành (light/dark) mà không cần reload app.
- **FR-022**: Marker phải phân biệt được bằng **icon VÀ màu** (không chỉ màu): rider = `navigation`/primary, tiệm bên ngoài = `wrench`/accent, thợ = `shield` hoặc `shield-off`/success hoặc muted.
- **FR-023**: Marker phải hiện vị trí rider dùng nguồn định vị của MapLibre (không phải một `Marker` thủ công), và phải cập nhật theo vị trí mới.
- **FR-024**: Bản đồ MUST có một control "Về vị trí của tôi" và một control "Tìm lại khu vực này".
- **FR-025**: Bottom sheet MUST giữ 3 snap point (`collapsed` 25%, `half` 50%, `expanded` 85%), chiều cao thay đổi thật theo tỉ lệ màn hình, mặc định thu gọn, và vuốt bằng gesture-handler + reanimated.
- **FR-026**: Backend MUST có **một** cách xác định đơn vị `radius` của Goong Autocomplete, được định nghĩa bằng hằng số có tên, và giá trị mặc định phải là đơn vị đã được hiệu chỉnh bằng key thật. Cho tới khi hiệu chỉnh, hằng số phải kèm comment nêu rõ chưa xác minh và giá trị đang dùng.
- **FR-027**: Nút "Bắt đầu dẫn đường" MUST dùng deep-link ứng dụng bản đồ của máy (`google.navigation:q=<lat>,<lng>&mode=d`) và MUST fallback sang bản đồ web khi máy không có ứng dụng bản đồ.
- **FR-028**: Nút "Gọi" MUST chỉ hiện khi có `phone_number` thật; nếu provider không cung cấp thì nút bị ẩn (không hiện nút hỏng).
- **FR-029**: Field rating / trạng thái mở cửa MUST chỉ hiện khi provider thực sự cung cấp; nếu không thì hiện "Chưa có đánh giá" / "—" — KHÔNG bịa dữ liệu, KHÔNG mặc định `0`.
- **FR-030**: Mọi UI mới MUST dùng design token sẵn có (`useThemeColors()` / `theme-tokens.ts`), hỗ trợ light + dark, KHÔNG hardcode hex mới.
- **FR-031**: Map tab MUST vẫn hiện khi chưa cấu hình key, với trạng thái "Bản đồ đang được cấu hình" và danh sách tiệm vẫn hiện bên dưới.
- **FR-032**: `apps/mobile/android` phải tiếp tục được commit và phải build được. MapLibre MUST được autolink, và cấu hình native MUST NOT phụ thuộc vào `expo prebuild` (vì EAS Build bỏ qua prebuild khi `android/` đã tồn tại).
- **FR-033**: `react-native-maps` MAY được giữ trong `package.json` để rollback dễ dàng, nhưng KHÔNG được import ở bất kỳ đâu trong source sau khi chuyển đổi.
- **FR-034**: MapLibre yêu cầu New Architecture và development build. Repo MUST giữ `newArchEnabled=true` và profile `development` MUST giữ `developmentClient: true`.
- **FR-035**: Backend `GET /api/v1/places/directions` MUST được gọi qua một client wrapper mobile có xử lý lỗi nhất quán (dùng chung `apiGet` của project).

### Cross-cutting

- **FR-036**: Không test nào được gọi Goong thật. Provider tests phải fake `fetch`.
- **FR-037**: Mọi chuỗi hiển thị cho rider MUST là tiếng Việt.
- **FR-038**: `apps/web` MUST NOT thay đổi.
- **FR-039**: Biến môi trường mới phải được thêm vào `apps/api/.env.example` và `apps/mobile/.env.example` với giá trị rỗng và chú thích tiếng Việt, KHÔNG chứa giá trị thật.
- **FR-040**: `apps/api/.env.example` phải phản ánh cả provider mới; adapter Google có thể được giữ lại làm fallback nhưng KHÔNG được bật mặc định.

## Key Entities

- **Goong Place** — một POI từ Goong Autocomplete/Place Detail. Mang `place_id`, tên, `formatted_address`, toạ độ, `distance_meters` (nếu có), `types`.
- **Nearby Repair Garage** — tiệm sửa xe đã chuẩn hoá cho UI. Mang các field **tùy chọn theo capability** của provider.
- **Directions Route** — kết quả chỉ đường: polyline đã giải mã (mảng `[lng, lat]`), `distance_meters`, `duration_seconds`.
- **CareOnRoad Mechanic Marker** — không đổi.
- **Nearby Garage Result** — không đổi về hình dạng, chỉ đổi việc field optional của garage và thêm cờ `mock`.

## Success Criteria *(mandatory)*

- **SC-001**: Bản đồ nền hiển thị là Goong (kiểm chứng được bằng request tới `tiles.goong.io` khi app chạy với key thật).
- **SC-002**: Backend có thể trả ≥ 5 tiệm sửa xe thật ở khu vực Hồ Chí Minh với key thật, và ≥ 8 khi dùng 3 từ khoá.
- **SC-003**: 1 lần tìm kiếm (cache miss) tiêu tối **không quá 8** request Goong (3 autocomplete + tối đa 5 Place Detail).
- **SC-004**: Cache hit trả response trong < 100 ms và **không** phát sinh request Goong nào.
- **SC-005**: Toàn bộ test suite API và mobile pass, không giảm số test so với baseline.
- **SC-006**: `pnpm.cmd run check:mobile-native-sync` pass sau khi thay đổi native.
- **SC-007**: `pnpm.cmd run typecheck`, `typecheck:mobile`, `lint:mobile` pass.
- **SC-008**: App build được trên Android (dev build) và bản đồ render nền Goong.
- **SC-009**: Dark mode hiển thị nền bản đồ tối.
- **SC-010**: Không còn import `react-native-maps` trong source mobile.
- **SC-011**: Chỉ đường vẽ được polyline và hiện km + phút.
- **SC-012**: Mock mode trả dữ liệu mẫu định vị quanh rider mà không phát sinh request mạng ra ngoài.

## Assumptions

- Tài khoản Goong và 2 loại key (**Maptiles Key** cho nền bản đồ, **API Key** cho REST) sẽ được cấp. Tại thời điểm viết spec, **chưa có key** — vì vậy mọi hằng số phụ thuộc hành vi provider thật phải được hiệu chỉnh khi có key, và phải có mock mode để kiểm chứng UI trước đó.
- Goong Free Tier: 30.000 REST request/tháng, ~1.000 map load/tháng cho Maptiles Key. Cache 10 phút + single-flight giữ mức dùng thực tế thấp hơn nhiều.
- `overview_polyline.points` của Goong dùng đúng thuật toán encoded polyline 5-bit chuẩn (khác format Google), nên có thể dùng một decoder chuẩn duy nhất.
- Nền bản đồ Goong là Mapbox-based; MapLibre Native là engine tương thích.
- Rider dùng Google Maps là hành vi phổ biến tại Việt Nam → deep-link dẫn đường bằng Google Maps được chấp nhận.
- `@maplibre/maplibre-react-native` v11 chỉ hỗ trợ New Architecture và không chạy được trong Expo Go → mọi quy trình dev của Map tab phải dùng dev build.
- Quyết định giữ `react-native-maps` trong `package.json` là để rollback nhanh; source không import nó.

## Out of Scope

- `apps/web` — bất kỳ thay đổi nào.
- Feature `route-eta` / `GOOGLE_ROUTES_API_KEY` — bất kỳ thay đổi nào.
- Offline map / offline pack của MapLibre.
- Bộ lọc theo `type` của provider (Goong không có) — việc lọc "tiệm sửa xe" thực hiện bằng từ khoá.
- Cluster marker.
- Đặt lịch / gọi dịch vụ từ Tab Bản đồ.
- Gỡ `react-native-maps` khỏi `package.json`.
- Migration database, thay đổi state machine nghiệp vụ.
