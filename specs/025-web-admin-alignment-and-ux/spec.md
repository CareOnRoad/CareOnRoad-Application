# Feature Specification: Web Admin Alignment & UI/UX Overhaul

**Feature Branch**: `feature/web-admin-alignment-and-ux`
**Created**: 2026-12-04
**Status**: Draft — chờ duyệt
**Input**: User description: "Ứng dụng Mobile (`apps/mobile`) đã ẩn toàn bộ các tính năng liên quan đến cứu hộ và bảo dưỡng. Vì vậy, tôi chỉ muốn: (1) Cải thiện UI/UX cho giao diện Web (`apps/web`). (2) Cập nhật Web Admin (`apps/web`) để chỉ quản lý các tính năng thực sự đang hoạt động hoặc mới thêm trên Mobile (gỡ/ẩn các mục cứu hộ, bảo dưỡng đã bỏ ở mobile) và đảm bảo các màn hình Admin còn lại gọi đúng API thật, tương tác đầy đủ."

## Overview

`apps/mobile` đã rút gọn rider xuống **6 tab** (Trang chủ · Xe của tôi · Bản đồ · Chat AI · Nhắc nhở · Hồ sơ). Ba tab `rescue` / `tracking` / `schedule` bị ẩn bằng `options={{ href: null }}` — route vẫn deep-link được nhưng **không còn entry point** cho người dùng.

Hệ quả trên Web Admin:

1. **Ba màn hình Admin đang quản lý nghiệp vụ không còn ai dùng.** Rider không tạo được yêu cầu cứu hộ, không đặt lịch bảo dưỡng. Nhưng Admin vẫn phải bấm qua `/admin/service-requests`, `/admin/assignments`, `/admin/quotes` — những màn hình mà backend **không có endpoint danh sách toàn cục**, buộc admin nhập UUID thủ công.
2. **Hai màn hình Admin gọi sai API thật** — xác minh bằng HTTP probe trực tiếp lên backend production.
3. **541 hex literal hardcode** trong 53 file của `apps/web`, bypass toàn bộ design token đã khai báo trong `globals.css`.
4. **Sidebar 256px cố định**, không có breakpoint, không responsive — admin trên tablet/mobile bị tràn ngang.

Feature này sửa cả 4 nhóm trên, **chỉ trong `apps/web`**.

### Ràng buộc phạm vi (bất biến)

- ❌ **KHÔNG sửa `apps/mobile/**`** — chỉ đọc làm nguồn sự thật.
- ❌ **KHÔNG sửa `apps/api/**`** — kể cả khi backend có bug. Mọi lỗi phải được xử lý ở tầng web.
- ❌ Không đổi cấu trúc monorepo, không thêm dependency mới.
- ❌ Không thêm scope nghiệp vụ mới (refund, settlement, payout, inventory).
- ✅ Dùng **100% design token hiện có** trong `apps/web/src/app/globals.css` — không tạo palette mới.
- ✅ Không triển khai dark mode (đã loại khỏi phạm vi theo yêu cầu).

---

## Bằng chứng hiện trạng (đã kiểm chứng, không phải giả định)

### Nguồn sự thật: trạng thái mobile

| Tính năng | Trạng thái mobile | Nguồn |
|---|---|---|
| Bản đồ tìm tiệm sửa xe (Goong) | ✅ **HOẠT ĐỘNG** — tab `map`, giữa tab bar | `app/rider/(tabs)/map.tsx` |
| Chat AI (text + voice ASR) | ✅ **HOẠT ĐỘNG** — tab `chat` | `app/rider/(tabs)/chat.tsx` |
| Nhắc nhở / nhắc bảo dưỡng | ✅ **HOẠT ĐỘNG** — tab `reminders`, có preset, snooze, "Đã làm" | `app/rider/(tabs)/reminders.tsx` |
| Gói Advance/VIP + hồ sơ xe VIP | ✅ **HOẠT ĐỘNG** — tab `profile`, `/rider/plans` | `app/rider/plans/` |
| Xe của tôi | ✅ **HOẠT ĐỘNG** — tab `vehicles` | `app/rider/(tabs)/vehicles.tsx` |
| Thông báo | ⚠️ **THU HẸP** — ẩn 4 category `service_request`/`assignment`/`quote`/`payment` | `src/lib/notifications-service.ts:49` |
| Tạo yêu cầu cứu hộ | ❌ **ẨN** — tab `rescue` (`href: null`) | `app/rider/(tabs)/_layout.tsx:111` |
| Đặt lịch bảo dưỡng | ❌ **ẨN** — tab `schedule` (`href: null`) | `app/rider/(tabs)/_layout.tsx:125` |
| Theo dõi cứu hộ | ❌ **ẨN** — tab `tracking` (`href: null`) | `app/rider/(tabs)/_layout.tsx:118` |
| **Mechanic: nhận offer / việc / hiệu suất** | ✅ **HOẠT ĐỘNG** — 6 tab, đầy đủ | `app/mechanic/(tabs)/_layout.tsx` |

> ⚠️ **Điểm mấu chốt**: rider **không tạo được** yêu cầu cứu hộ nữa, **nhưng mechanic vẫn nhận offer, làm việc, báo giá, đánh giá hiệu suất**. Backend dispatch/assignment/quote/payment **vẫn sống**. Vì vậy các màn Admin "Điều phối" / "Báo giá" **không thể gỡ** — chúng giám sát nghiệp vụ mechanic vẫn đang chạy. Chỉ có **"Yêu cầu cứu hộ"** (nguồn yêu cầu) là đã cạn.

### Hai bug API đã xác minh bằng HTTP probe production

```
GET /api/v1/admin/traffic/app-store          -> 405  (BUG-1)
GET /api/v1/admin/dashboard/service-requests -> 404  (BUG-2)
GET /api/v1/admin/dashboard/requests         -> 401  (tồn tại, cần auth)
```

**BUG-1** — `apps/api/app/api/v1/admin/traffic/app-store/route.ts` chỉ export `POST`. Handler `readAppStoreStats` **đã được viết** trong `web-stats.route-handlers.ts:239` nhưng **không được nối** vào `GET`. → Web gọi `GET` → **405**.

**BUG-2** — Web gọi `/dashboard/service-requests`; backend thư mục là `dashboard/requests/`. → **404**.

> 🔒 **Không sửa `apps/api`** ⇒ BUG-1 phải xử lý bằng cách đọc `GET /api/v1/admin/traffic` (route này **đã trả về** `rating: { value, rating_count, installs_band, has_rating }` theo `packages/api-contract/src/web-stats.ts:79-88`).

### Bug hợp đồng dữ liệu (BUG-3)

Dropdown `service_type` trong Web Admin có option `standard` — **không tồn tại** trong enum backend:

```
packages/api-contract/src/enums.ts → ["emergency_rescue","mobile_repair","at_home_service","periodic_maintenance","other"]
```

Backend validate `z.enum(serviceTypes)` (`admin.schemas.ts:157`, `admin-mechanics.ts:91`) → chọn "Tiêu chuẩn" trả **HTTP 400**. Lỗi ở 3 chỗ: `service-requests/page.tsx:91`, `mechanics/page.tsx:86`, `mechanics/[mechanicId]/mechanic-config-forms.tsx:22`.

### Vấn đề UI/UX đo được

| Vấn đề | Số liệu |
|---|---|
| Hex literal hardcode (bypass token) | **541** trong **53** file |
| File nhiều hex nhất | `outbox/page.tsx` (22), `traffic-summary-panel.tsx` (19), `notifications/page.tsx` (18) |
| Sidebar | `w-[256px] shrink-0` cố định, không breakpoint |
| Padding main | `px-8` cố định, không responsive |
| Script kiểm tra parity hiện có | `audit-admin-web-coverage.cjs` — **bỏ sót** bug path/method (chỉ chứng minh wrapper tồn tại) |
| Script kiểm tra path/method | **KHÔNG CÓ** trong repo |

---

## Quyết định đã chốt (2026-12-04)

| # | Câu hỏi | Quyết định | Ảnh hưởng |
|---|---|---|---|
| Q-01 | Menu "Yêu cầu cứu hộ" | **Ẩn hẳn** khỏi sidebar. Route vẫn truy cập được bằng URL trực tiếp và render trạng thái "tính năng đã ẩn trên ứng dụng di động" + link quay lại Tổng quan (không 404/500) | FR-001, FR-004, T5.1–T5.2 |
| Q-02 | Panel "Yêu cầu cứu hộ" trên Tổng quan | **Ẩn** khỏi Tổng quan (không sửa endpoint vì không còn hiển thị) | FR-001, T3.1, T3.2 |
| Q-03 | Tab "Nhắc hẹn" | **Giữ nguyên** — mobile vẫn dùng nhắc bảo dưỡng | FR-002, T5.3 |
| Q-04 | Nhãn chứa chữ "cứu hộ" | **Đổi tên hiển thị** sang "Yêu cầu dịch vụ", **giữ nguyên `href`** cũ để không phá link/bookmark | FR-001, T5.3 |
| Q-05 | Xác nhận hành động nguy hiểm | **Có** — thêm bước xác nhận 2 bước cho mọi nút `danger` | FR-026, T7.5 |

> ⚠️ **Lưu ý phạm vi do Q-01 + Q-02 tạo ra**: sau khi ẩn cả menu lẫn panel, các route `GET /api/v1/admin/service-requests/**` và `GET /api/v1/admin/dashboard/requests` **không còn được Web Admin đọc**. Tuy nhiên:
> - **Không** xoá wrapper API (FR-005) — chúng vẫn là hợp đồng hợp lệ với backend.
> - **Không** xoá route backend.
> - `/admin/quotes` và `/admin/assignments` vẫn **cần** `request_id`, và nguồn duy nhất để lấy `request_id` là mã `COR-…` → nên **tra cứu yêu cầu theo mã** (FR-012) trở thành đường vào chính, **không** phải tiện ích phụ.

---

## User Scenarios & Testing *(mandatory)*

### User Story 1 — Admin thấy đúng những gì đang chạy (Priority: P1)

Admin đăng nhập `/admin`. Sidebar chỉ liệt kê những màn hình quản lý nghiệp vụ **còn hoạt động**. Admin không bấm vào một tab "Yêu cầu cứu hộ" chỉ để thấy danh sách rỗng, và không phải nhập UUID thủ công để xem một báo giá.

**Why this priority**: Đây là yêu cầu trực tiếp của người dùng và là nguồn gây nhầm lẫn lớn nhất trong console.

**Independent Test**: Đăng nhập admin, xác nhận sidebar khớp danh sách mục tiêu; xác nhận mọi mục còn lại tải được dữ liệu thật.

**Acceptance Scenarios**:
1. **Given** admin đang ở `/admin`, **When** nhìn sidebar, **Then** không có mục nào dẫn tới quản lý yêu cầu cứu hộ / đặt lịch bảo dưỡng đã bị gỡ khỏi mobile.
2. **Given** admin bấm "Kỹ thuật viên", **When** trang tải, **Then** danh sách thợ hiển thị đúng dữ liệu từ `GET /api/v1/admin/mechanics` — không phải dữ liệu giả.
3. **Given** admin bấm "Nhắc hẹn", **When** trang tải, **Then** hiển thị nhắc hẹn của rider với mẫu bảo dưỡng (vì mobile vẫn dùng được tính năng này).
4. **Given** admin mở một mục đã bị gỡ bằng URL trực tiếp, **When** trang tải, **Then** hiện trạng thái "không còn khả dụng" thay vì lỗi 404/500 hoặc màn hình trắng.

---

### User Story 2 — Mọi màn hình Admin gọi đúng API thật (Priority: P1)

Admin không bao giờ thấy một màn hình báo lỗi vì gọi sai đường dẫn. Mỗi panel trên Tổng quan hiển thị dữ liệu thật, và panel nào không tải được thì nói rõ thay vì trống.

**Why this priority**: BUG-1 và BUG-2 đã được chứng minh bằng HTTP probe production. Đây là lỗi "hỏng thật", không phải ý kiến thẩm mỹ.

**Independent Test**: Chạy script audit path+method (mới thêm) → 0 problem. Mở `/admin/dashboard` → không panel nào báo lỗi tải. Mở `/admin/traffic` → hiện đánh giá CH Play thật.

**Acceptance Scenarios**:
1. **Given** admin mở `/admin/dashboard`, **When** các panel tải, **Then** panel "Yêu cầu cứu hộ" đọc `/api/v1/admin/dashboard/requests` (đúng route) và hiển thị số liệu thật.
2. **Given** admin mở `/admin/traffic`, **When** trang tải, **Then** hiện điểm đánh giá Google Play hiện hành (không phải lỗi 405) và biểu mẫu publish vẫn dùng được.
3. **Given** admin chọn "Loại dịch vụ" trong bộ lọc, **When** chọn bất kỳ giá trị nào, **Then** request không bao giờ trả 400 do giá trị không hợp lệ.
4. **Given** một API thật sự lỗi, **When** trang render, **Then** hiện panel lỗi tường minh có thông điệp — không phải danh sách rỗng.

---

### User Story 3 — Admin không phải gõ UUID (Priority: P1)

Admin giám sát một việc mà không cần sao chép mã định danh từ đâu đó. Điều hướng giữa các màn hình giám sát được bằng liên kết, và có một cách tìm nhanh theo mã hiển thị.

**Why this priority**: Hai màn hình (`/admin/quotes`, `/admin/assignments`) hiện bắt admin nhập UUID thủ công — đây là ma sát thực tế hằng ngày, không phải giả định.

**Independent Test**: Từ danh sách yêu cầu, bấm "Xem báo giá" → mở đúng màn báo giá đã điền sẵn request id. Tìm theo `COR-…` → ra đúng yêu cầu.

**Acceptance Scenarios**:
1. **Given** admin ở danh sách yêu cầu, **When** bấm "Xem báo giá" trên một dòng, **Then** mở `/admin/quotes?request_id=…` với sẵn giá trị.
2. **Given** admin ở danh sách yêu cầu, **When** bấm "Xem phân công", **Then** mở `/admin/assignments?request_id=…` với sẵn giá trị.
3. **Given** admin cần tra một yêu cầu, **When** nhập mã `COR-…` vào ô tìm kiếm, **Then** lọc được yêu cầu tương ứng (backend đã hỗ trợ filter `request_code`).
4. **Given** admin mở `/admin/quotes` mà chưa có `request_id`, **When** trang tải, **Then** hiện hướng dẫn rõ cách lấy mã, kèm liên kết quay lại danh sách — không hiện form rỗng vô nghĩa.

---

### User Story 4 — Giao diện Admin dùng design token, không hardcode màu (Priority: P2)

Admin nhìn thấy một giao diện nhất quán. Màu sắc, bo góc và đổ bóng đến từ design token, nên đổi token một lần là toàn bộ console đổi theo.

**Why this priority**: 541 hex literal rải rác là nợ kỹ thuật tích lũy; mỗi lần sửa một màu là phải đi tìm 53 file.

**Independent Test**: Chạy script audit token → 0 hex literal cứng trong `apps/web/src/components/admin/**` và `apps/web/src/app/admin/**`.

**Acceptance Scenarios**:
1. **Given** một component Admin dùng màu chữ chính, **When** đọc source, **Then** nó dùng class token (`text-ink`, `text-ink-muted`) hoặc biến CSS, không phải `#162130` viết tay.
2. **Given** admin đổi `--color-ink` trong `globals.css`, **When** reload trang, **Then** toàn bộ màn Admin đổi theo — không cần sửa component nào.
3. **Given** một bảng dữ liệu, **When** render, **Then** dòng header, viền, hover và trạng thái rỗng đều dùng cùng một họ token.

---

### User Story 5 — Admin dùng được trên màn hình nhỏ (Priority: P2)

Admin mở console trên tablet hoặc điện thoại. Sidebar không tràn ngang, bảng dữ liệu cuộn ngang trong vùng riêng, nội dung không bị cắt.

**Why this priority**: Sidebar 256px + padding cố định nghĩa là trên viewport 375px nội dung bị đẩy ra ngoài màn hình — trải nghiệm hỏng hoàn toàn trên mobile.

**Independent Test**: Thu viewport còn 375px, xác nhận không có thanh cuộn ngang ở cấp trang, và sidebar thu gọn thành menu.

**Acceptance Scenarios**:
1. **Given** viewport ≤ 1024px, **When** mở console, **Then** sidebar thu gọn thành nút menu, nội dung chiếm toàn bộ chiều rộng.
2. **Given** bảng dữ liệu rộng, **When** viewport hẹp, **Then** bảng cuộn ngang bên trong panel, không kéo cả trang.
3. **Given** viewport ≤ 640px, **When** mở menu, **Then** các mục nav xuống dọc, bấm được bằng tay (mục tiêu chạm ≥ 44px).

---

## Functional Requirements

### Nhóm A — Căn chỉnh Admin theo nguồn sự thật mobile

- **FR-001** Web Admin không được hiển thị menu quản lý **yêu cầu cứu hộ / đặt lịch bảo dưỡng** — những luồng rider đã bị gỡ khỏi mobile.
- **FR-002** Các màn giám sát **còn sống** phải **giữ nguyên** và tiếp tục gọi API thật: Kỹ thuật viên, Người dùng, Nhắc hẹn, Thông báo, Outbox, Thanh toán, Nhật ký, Cấu hình, Vận hành hệ thống, Lưu lượng, Tổng quan, Điều phối, Báo giá.
- **FR-003** Bộ lọc `service_type` phải dùng **đúng 5 giá trị** của enum backend: `emergency_rescue`, `mobile_repair`, `at_home_service`, `periodic_maintenance`, `other`. Option `standard` bị loại.
- **FR-004** Việc ẩn menu **không được** xoá route hay khả năng truy cập bằng link trực tiếp; route cũ phải render trạng thái "tính năng đã ẩn trên ứng dụng di động" kèm liên kết quay lại, thay vì 404/500.
- **FR-005** Việc ẩn menu **không được** xoá wrapper API, Server Action hay route backend tương ứng — chỉ ẩn điều hướng.

### Nhóm B — Sửa lỗi gọi sai API

- **FR-006** Tổng quan phải đọc `GET /api/v1/admin/dashboard/requests` (không phải `/service-requests`).
- **FR-007** Trang Lưu lượng phải đọc điểm đánh giá CH Play hiện hành **từ `GET /api/v1/admin/traffic`** (trường `rating`), **không** gọi `GET /api/v1/admin/traffic/app-store` (405).
- **FR-008** Việc publish đánh giá (`POST /api/v1/admin/traffic/app-store`) **giữ nguyên**, phải gửi `X-Idempotency-Key` + `reason`.
- **FR-009** Không hiển thị lịch sử phiên bản đánh giá khi backend không phục vụ được (405) — hiện thông điệp tường minh thay vì `ErrorState` đỏ.
- **FR-010** Mọi request admin phải có script kiểm tra path + method, chạy được offline, fail khi có sai lệch.

### Nhóm C — Điều hướng & tìm kiếm

- **FR-011** Mỗi dòng trong danh sách yêu cầu phải có liên kết "Xem báo giá" và "Xem phân công" điền sẵn `request_id`.
- **FR-012** `/admin/quotes` và `/admin/assignments` phải có ô tìm theo **mã hiển thị** `COR-…` (backend hỗ trợ filter `request_code`).
- **FR-013** Khi chưa có `request_id`, hai màn trên phải hiện hướng dẫn + liên kết quay lại danh sách, không phải form rỗng.

### Nhóm D — Design token & UI/UX

- **FR-014** Thay **toàn bộ** hex literal cứng trong `apps/web/src/components/admin/**` và `apps/web/src/app/admin/**` bằng token (`text-ink`, `bg-surface`, `border-border-soft`, `text-danger`…) hoặc biến CSS.
- **FR-015** Chuẩn hoá bảng dữ liệu: header, viền hàng, trạng thái rỗng, trạng thái lỗi dùng cùng họ token.
- **FR-016** Sidebar phải responsive: thu gọn ở ≤ 1024px, nội dung full-width, không thanh cuộn ngang ở cấp trang.
- **FR-017** Padding lớp `main` phải responsive (`px-4 sm:px-6 lg:px-8`).
- **FR-018** Mục tiêu chạm/nhấn ≥ 44px trên viewport nhỏ.
- **FR-019** Không triển khai dark mode; giữ nguyên `:root` hiện tại.

### Nhóm E — Chất lượng & an toàn

- **FR-020** Không được để admin thấy màn hình trống khi request lỗi — mọi lỗi phải có thông điệp + hành động.
- **FR-021** Không hiển thị `0` cho một số liệu chưa có ("chưa có đánh giá" ≠ "0 sao").
- **FR-022** Không thêm dependency mới; không đổi cấu trúc monorepo.
- **FR-023** Mọi mutation vẫn phải có `X-Idempotency-Key` + `reason` (10–500 ký tự) — không nới lỏng.
- **FR-024** Không thay đổi hợp đồng API dùng chung (`@careonroad/api-contract`) trừ khi bắt buộc và được duyệt.
- **FR-025** Nhãn hiển thị chứa chữ "cứu hộ" phải được đổi sang "Yêu cầu dịch vụ", **giữ nguyên `href`** cũ.
- **FR-026** Mọi nút hành động nguy hiểm (`variant="danger"`: ban/đình chỉ thợ, huỷ yêu cầu, retry/abandon outbox, resolve payment) phải có **bước xác nhận 2 bước** nêu rõ hậu quả trước khi gửi mutation.
- **FR-027** Sau khi ẩn menu (Q-01) và panel (Q-02), **tra cứu yêu cầu theo mã `COR-…`** là đường vào duy nhất còn lại của `/admin/quotes` và `/admin/assignments` → phải hoạt động tốt, có phản hồi rõ ràng khi không tìm thấy.

---

## Non-Functional Requirements

| # | Yêu cầu |
|---|---|
| NFR-001 | Script audit path+method chạy offline, không gọi network, < 3 giây |
| NFR-002 | `node scripts/audit-admin-web-coverage.cjs` vẫn phải pass (0 vấn đề) |
| NFR-003 | `pnpm.cmd --filter @careonroad/web run typecheck` pass |
| NFR-004 | `pnpm.cmd run lint:web` pass, không warning mới |
| NFR-005 | `pnpm.cmd run build` pass |
| NFR-006 | Không có `console.log`/`console.error` trong code web |
| NFR-007 | Không render token/API key/secrets ra HTML |
| NFR-008 | Không có regression: mọi màn Admin còn lại vẫn tải được dữ liệu thật |

---

## Out of Scope

- ❌ Sửa `apps/api` (kể cả 2 bug đã xác minh) — workaround ở tầng web.
- ❌ Sửa `apps/mobile`.
- ❌ Dark mode.
- ❌ Phân tách role admin (readonly/ops).
- ❌ Endpoint danh sách toàn cục cho báo giá / phân công mới ở backend.
- ❌ Refund, settlement, payout, invoice, inventory.
- ❌ Viết lại nội dung marketing landing page (chỉ sửa khi nằm trong scope UI/UX của ticket tương ứng).
- ❌ Thay đổi ngữ nghĩa luồng nghiệp vụ.

---

## Open Questions

> ✅ **Đã chốt 2026-12-04** — xem bảng "Quyết định đã chốt" ở đầu tài liệu. Không còn câu hỏi mở.

Các câu hỏi sau **không chặn** implement nhưng cần quyết định khi tới ticket tương ứng:

1. **Tên nhãn cụ thể** cho các mục còn lại — dùng "Yêu cầu dịch vụ" cho mục đã ẩn theo Q-04, nhưng các tab "Điều phối" / "Báo giá" thì giữ nguyên hay đổi? (Khuyến nghị: giữ nguyên — chúng mô tả đúng nghiệp vụ mechanic còn chạy.)
2. **Phạm vi bước xác nhận 2 bước (FR-026)** — dùng modal dùng chung hay `window.confirm`? (Khuyến nghị: modal dùng chung trong `components/admin/`, có nút hủy là mặc định focus.)
3. **Quy trình duyệt trước khi xoá dữ liệu** — có cần giữ lại mục "Yêu cầu cứu hộ" ở dạng **read-only** sau này không, hay xoá hẳn khỏi mã nguồn ở ticket riêng? (Khuyến nghị: giữ file, chỉ ẩn — theo FR-005.)

---

## Traceability

| Requirement | Nguồn |
|---|---|
| FR-001, FR-004 | `apps/mobile/app/rider/(tabs)/_layout.tsx` (`href: null`), `apps/mobile/AGENTS.md` §4.19 |
| FR-002 | `apps/mobile/app/mechanic/(tabs)/_layout.tsx` (6 tab đầy đủ) |
| FR-003 | `packages/api-contract/src/enums.ts`, `apps/api/src/features/admin/admin.schemas.ts:157` |
| FR-006 | HTTP probe: `/dashboard/service-requests` → 404 |
| FR-007, FR-009 | HTTP probe: `/traffic/app-store` → 405; `packages/api-contract/src/web-stats.ts:79-88` |
| FR-011, FR-012 | `apps/api/src/features/admin/admin.schemas.ts:163` (`request_code` filter) |
| FR-014 | Đo: 541 hex / 53 file |
| FR-016, FR-017 | `apps/web/src/components/admin/admin-layout.tsx` (`w-[256px]`, `px-8`) |
| FR-010 | `scripts/audit-admin-web-coverage.cjs` (thiếu kiểm tra path/method) |
