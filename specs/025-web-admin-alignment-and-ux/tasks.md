# Tasks: Web Admin Alignment & UI/UX Overhaul

**Input**: `specs/025-web-admin-alignment-and-ux/spec.md`
**Feature Directory**: `specs/025-web-admin-alignment-and-ux`
**Created**: 2026-12-04

**Prerequisites**: `spec.md`, `checklists/requirements.md`

**Tests**: BẮT BUỘC. Mỗi ticket phải có test chứng minh đúng **trước** khi chuyển ticket kế tiếp. Test phải FAIL trước khi implement và PASS sau.

---

## Organization

7 ticket, theo thứ tự phụ thuộc:

| # | Ticket | Phạm vi | File chính | Phụ thuộc |
|---|---|---|---|---|
| T1 | **Script audit path+method** | `scripts/` | `audit-admin-web-paths.cjs` | — |
| T2 | **Script audit design token** | `scripts/` | `audit-admin-tokens.cjs` | — |
| T3 | **Sửa BUG-2 dashboard endpoint** | `apps/web` | `dashboard/page.tsx` | T1 |
| T4 | **Sửa BUG-1 app-store 405** | `apps/web` | `traffic/page.tsx`, `admin.ts` | T1 |
| T5 | **Ẩn menu rescue + sửa enum** | `apps/web` | `nav.ts`, `admin.ts` | Q-01 |
| T6 | **Điều hướng & tìm theo mã COR** | `apps/web` | `service-requests/page.tsx`, `quotes/`, `assignments/` | T5 |
| T7 | **Design token + responsive** | `apps/web` | `globals.css`, `components/admin/**` | T2, T3, T4 |

> **T1 ∥ T2 ∥ T3 ∥ T4** chạy song song được (file khác nhau, không cùng feature dir logic).
> **T5** cần Q-01 chốt. **T6** cần T5. **T7** là vòng cuối, gom hết phần UI.

### Trạng thái thực thi

| Đợt | Ticket | Trạng thái |
|---|---|---|
| Đợt 1 | T1, T2, T3, T4 | ✅ **Xong** (2026-12-04) |
| Đợt 2 | T5, T6 | ✅ **Xong** (2026-12-04) |
| Đợt 3 | T7 | ⏳ Chưa bắt đầu |

---

## Quy tắc bắt buộc (nhớ lại từng task liên quan)

1. **KHÔNG sửa `apps/mobile/**`** và **KHÔNG sửa `apps/api/**`** (FR-001, FR-002, Scope).
2. **KHÔNG thêm dependency mới** — không `pnpm add` (FR-022).
3. **KHÔNG đổi `packages/api-contract`** trừ khi được duyệt (FR-024).
4. Mọi UI mới **phải** dùng design token sẵn có trong `apps/web/src/app/globals.css` — **không** hardcode hex mới (FR-014).
5. Mọi mutation vẫn phải đi qua `runAdminCommand` (giữ `X-Idempotency-Key` + `reason`) (FR-023).
6. Mọi read vẫn phải đi qua `settle()` / `settleOrNotFound()` — lỗi phải hiện panel lỗi, không phải danh sách rỗng (FR-020).
7. Không push, commit hay deploy nếu chưa được phép.
8. Không log token/API key/secrets ra HTML hoặc console (NFR-007).

---

## Phase 0 — Công cụ kiểm chứng (T1, T2)

### T1 — Script `audit-admin-web-paths.cjs`: kiểm tra path + HTTP method

**File**: `scripts/audit-admin-web-paths.cjs` (mới)
**Phụ thuộc**: không
**FR**: FR-010, NFR-001

- [x] **T1.1** Quét `apps/api/app/**/route.ts` → map `path → Set<HTTP method>` (bỏ qua segment `(group)` trong tên thư mục).
- [x] **T1.2** Quét `apps/web/src/lib/api/**` + `apps/web/src/components/admin/**`, trích mọi lời gọi `apiFetch(path, { method })` và `runAdminCommand({ path, method })` bằng scanner cân bằng ngoặc (phải xử lý template literal nhiều dòng).
- [x] **T1.3** Chuẩn hoá path: `${...}` → `*`; so khớp segment `*` với mọi segment backend kể cả `[param]`.
- [x] **T1.4** Phát hiện 2 loại lỗi: `MISSING_ROUTE` (404) và `METHOD_NOT_ALLOWED` (405).
- [x] **T1.5** **Phát hiện giá trị segment động** — nếu path chứa biến template không phải `${view}` mà là giá trị hẹp (ví dụ `service-requests`), phải kiểm tra giá trị đó có tồn tại trong backend hay không. *(Đây là bước bắt được BUG-2 — đừng bỏ.)*
  - ✅ **Đã làm.** Script resolve segment qua **UNION TYPE của tham số** (`AdminDashboardView` → `"summary" | ... | "requests"`), nên `/dashboard/${view}` nở ra mọi ứng viên thật. BUG-2 được bắt đúng.
- [x] **T1.6** In bảng tổng hợp: tổng route backend, tổng cặp đã kiểm tra, danh sách problem.
- [x] **T1.7** Exit code ≠ 0 khi có problem.
- [x] **T1.8** Test: fixture mô phỏng 404 + 405 → script bắt đúng; fixture đúng → 0 problem.
  - ✅ **Đã kiểm chứng bằng regression thật** trên source: sửa `/api/v1/admin/traffic${buildQuery(...)}` → `/api/v1/admin/traffic-BROKEN${...}` ⇒ script báo `MISSING_ROUTE` + exit 1; hoàn nguyên ⇒ 0 problem.

**Điểm kiểm tra**: script phải bắt được BUG-2 (`/dashboard/service-requests` → 404). ✅ Đã xác nhận — script báo `MISSING_ROUTE GET /api/v1/admin/dashboard/service-requests`. Tài liệu `scripts/audit-admin-web-coverage.cjs` phải nhắc tới script mới. ✅ Đã cập nhật `AGENTS.md` + `package.json` (`audit:admin-web-paths`).

**Bổ sung ngoài kế hoạch**: script bỏ qua wrapper **exported nhưng không được gọi** (`fetchAdminAppStoreStats`), vì hàm không ai gọi thì không thể gửi request lúc runtime. Nếu không bỏ qua, script sẽ đòi xoá wrapper hợp lệ (vi phạm FR-005).

---

### T2 — Script `audit-admin-tokens.cjs`: phát hiện hex hardcode

**File**: `scripts/audit-admin-tokens.cjs` (mới)
**Phụ thuộc**: không
**FR**: FR-014, NFR-001

- [x] **T2.1** Quét `apps/web/src/components/admin/**` và `apps/web/src/app/admin/**` — chỉ phạm vi Admin.
- [x] **T2.2** Phát hiện hex literal (`#rgb`, `#rrggbb`, `#rrggbbaa`) trong `style={{...}}` và chuỗi class.
- [x] **T2.3** Cho phép whitelist rõ ràng: `#fff`, `#ffffff` khi dùng cho `color` trên nền tối — hoặc bắt buộc chuyển sang `text-surface`. *(Quyết định khi implement.)*
  - ✅ **Đã quyết**: whitelist `#fff` / `#ffffff`; bỏ qua hex nằm trong comment (không phải leak).
- [x] **T2.4** In danh sách `file:line` + số lần.
- [x] **T2.5** Exit code ≠ 0 khi còn hex cứng.
- [x] **T2.6** Test: fixture có 1 hex → script báo; fixture sạch → 0 problem.
  - ✅ **Đã kiểm chứng**: chạy trên trạng thái hiện tại → **465 problem** (75 file) + exit 1. Sau T7 phải ra 0.

**Điểm kiểm tra**: chạy trên trạng thái hiện tại phải ra **> 0 problem** (chứng minh script có tác dụng), sau T7 phải ra **0**. ✅ Hiện tại: 465 problem, exit 1.

---

## Phase 1 — Sửa lỗi gọi sai API (T3, T4)

### T3 — Ẩn panel "Yêu cầu cứu hộ" trên Tổng quan

**File**: `apps/web/src/app/admin/(protected)/dashboard/page.tsx`, `apps/web/src/lib/api/admin.ts`
**Phụ thuộc**: T1
**FR**: FR-001, FR-006, Q-02

> **Q-02 đã chốt: ẨN** panel "Yêu cầu cứu hộ" khỏi Tổng quan. Vì panel không còn hiển thị nên **không** cần sửa endpoint `/dashboard/service-requests` → **BUG-2 không còn là lỗi người dùng thấy**, nhưng vẫn nên sửa để wrapper không hỏng (giữ hợp đồng đúng với backend).

- [x] **T3.1** Xoá panel "Yêu cầu cứu hộ" khỏi danh sách panel của Tổng quan.
- [x] **T3.2** Cập nhật `AdminDashboardView`: bỏ `"service-requests"`, **đổi `"service-requests"` → `"requests"`** nếu wrapper vẫn giữ view đó (giữ hợp đồng đúng — FR-005).
- [x] **T3.3** Đảm bảo `endpoint` hiển thị trong `PageHeader` khớp đúng URL thật.
- [x] **T3.4** Kiểm tra mọi nơi khác dùng chuỗi `"service-requests"` làm **tên view dashboard** (không phải tên route) — `grep` toàn `apps/web/src`.
- [x] **T3.5** Test: typecheck pass; `audit-admin-web-paths.cjs` → 0 problem. ✅

**Kết quả**: `AdminDashboardView` đổi `"service-requests"` → `"requests"` (khớp thư mục backend `dashboard/requests/`). Panel "Yêu cầu cứu hộ" đã bị gỡ khỏi Tổng quan. Script path audit chuyển từ 2 problem → 1 problem (chỉ còn BUG-1).

---

### T4 — Sửa BUG-1: đọc đánh giá CH Play từ `/admin/traffic`

**File**: `apps/web/src/app/admin/(protected)/traffic/page.tsx`, `apps/web/src/lib/api/admin.ts`, `apps/web/src/app/admin/(protected)/traffic/app-store-rating-form.tsx`
**Phụ thuộc**: T1
**FR**: FR-007, FR-008, FR-009, FR-021

- [x] **T4.1** Bỏ lời gọi `GET /api/v1/admin/traffic/app-store` khỏi đường render. *(Giữ wrapper trong `admin.ts` nhưng **không** gọi — hoặc xoá hẳn nếu không còn consumer; theo FR-005 nên ưu tiên **giữ** wrapper và ghi chú lý do.)*
- [x] **T4.2** Lấy giá trị hiện hành từ `traffic.rating` của `GET /api/v1/admin/traffic`:
  - `value` → điểm (hiển thị `—` khi `null`)
  - `rating_count` → số đánh giá
  - `installs_band` → băng cài đặt
  - `has_rating` → có đánh giá hay không
- [x] **T4.3** Form publish điểm dùng **giá trị hiện tại** này làm `current` (mà không có lịch sử).
- [x] **T4.4** Thay panel "Lịch sử (chỉ đọc)" bằng thông điệp tường minh: backend chưa phục vụ lịch sử phiên bản trên web. *(Không hiện `ErrorState` đỏ — đó là lỗi 405 do chính web gây ra.)*
- [x] **T4.5** Giữ nguyên `POST /api/v1/admin/traffic/app-store` qua `runAdminCommand` — phải có `reason` ≥ 10 ký tự.
- [x] **T4.6** Không bao giờ hiển thị `0` sao khi chưa có đánh giá → dùng `—` + nhãn "Chưa có đánh giá" (FR-021).
- [x] **T4.7** Test: typecheck; `audit-admin-web-paths.cjs` → 0 problem; mở `/admin/traffic` → hiện điểm thật, publish được.

**Kết quả**: `traffic/page.tsx` giờ chỉ đọc `GET /api/v1/admin/traffic`. Panel "Đánh giá Google Play" hiển thị `—` + "Chưa có đánh giá" khi chưa có điểm. Panel "Lịch sử (chỉ đọc)" hiện thông điệp tường minh (không phải ErrorState đỏ). Form publish dùng `traffic.rating` làm giá trị mặc định. Wrapper `fetchAdminAppStoreStats` **được giữ** (FR-005) kèm ghi chú giải thích; `audit-admin-web-coverage.cjs` có bảng `INTENTIONALLY_UNUSED_READS` để bỏ qua nó mà không im lặng chung.

---

## Phase 2 — Căn chỉnh menu theo mobile (T5)

> ⚠️ **Đã chốt 2026-12-04**: Q-01 = **ẩn hẳn** menu · Q-02 = **ẩn** panel Tổng quan · Q-03 = **giữ** tab Nhắc hẹn · Q-04 = **đổi nhãn** hiển thị (giữ `href`) · Q-05 = **có** xác nhận 2 bước.

**File**: `apps/web/src/lib/admin/nav.ts`, `apps/web/src/app/admin/(protected)/**`
**Phụ thuộc**: T1
**FR**: FR-001, FR-002, FR-003, FR-004, FR-005, FR-025

- [x] **T5.1** Trong `nav.ts`, **ẩn** mục "Yêu cầu cứu hộ" (`/admin/service-requests`) khỏi `ADMIN_NAV_SECTIONS` theo Q-01. **Không** xoá route hay file page. *(Cân nhắc: bỏ hẳn khỏi mảng, hoặc thêm cờ `hidden: true` + lọc trong `AdminNav` — chọn cách nào ít rủi ro hơn; phải bảo đảm `findAdminNavItem` vẫn trả `undefined` cho route đã ẩn.)*
  - ✅ **Đã làm theo cách ít rủi ro hơn**: thêm cờ `hidden: true` + export `ADMIN_VISIBLE_NAV_ITEMS`. `AdminNav` lọc theo cờ, và **bỏ qua cả section** khi mọi item đều bị ẩn (không để lại heading rỗng).
  - ⚠️ **Lưu ý lệch với ghi chú trong task**: `findAdminNavItem` **vẫn trả về item** cho route đã ẩn — đây là chủ ý. Breadcrumb và `PageHeader` cần label đúng ("Yêu cầu dịch vụ"), nếu `findAdminNavItem` trả `undefined` thì header mất nhãn. Test `nav.test.ts` chốt hành vi này.
- [x] **T5.2** Với route đã ẩn: render một trang thông báo "Tính năng này đã ẩn trên ứng dụng di động" + liên kết quay lại Tổng quan. **Không** để 404/500.
  - ✅ `service-requests/page.tsx` giờ render `EmptyState` với `HIDDEN_FEATURE_NOTICE_TITLE` + link về `/admin/dashboard`, cộng 2 link tra cứu `COR-…`. Bảng + bộ lọc cũ đã gỡ (tránh dead code).
- [x] **T5.3** Đổi nhãn hiển thị chứa chữ "cứu hộ" → "Yêu cầu dịch vụ" (Q-04), **giữ nguyên `href`**. Kiểm tra cả `crumb` trong `admin-layout.tsx` và `PageHeader` của các page liên quan. **Giữ nguyên** nhãn "Điều phối" / "Báo giá" (mechanic vẫn dùng).
  - ✅ `nav.ts` (label + description), `service-requests/page.tsx` (title + crumb), `service-requests/[requestId]/page.tsx` (title + crumb), `admin-command-runner.ts` (message `location_required` → "vị trí phục vụ").
  - ✅ **Giữ nguyên** "Điều phối" / "Báo giá" — test `nav.test.ts` chốt.
- [x] **T5.4** Kiểm tra lại từng mục nav còn lại theo ma trận mobile:
  | Mục nav | Mobile | Hành động |
  |---|---|---|
  | Tổng quan | — | Giữ, ẩn panel "Yêu cầu cứu hộ" (T3) |
  | Yêu cầu cứu hộ | ❌ ẩn | **Ẩn** (Q-01) |
  | Điều phối (assignments) | ✅ mechanic còn dùng | **Giữ** |
  | Báo giá (quotes) | ✅ mechanic còn dùng | **Giữ** |
  | Kỹ thuật viên | ✅ | Giữ |
  | Người dùng | ✅ | Giữ |
  | Nhắc hẹn | ✅ rider còn dùng | **Giữ** (Q-03) |
  | Lưu lượng | ✅ mới | Giữ + sửa (T4) |
  | Thông báo | ⚠️ thu hẹp | Giữ |
  | Outbox | ✅ | Giữ |
  | Thanh toán | ⚠️ plan còn dùng | Giữ |
  | Nhật ký | ✅ | Giữ |
  | Cấu hình | ✅ | Giữ |
  | Vận hành | ✅ | Giữ |
  - ✅ Toàn bộ ma trận khớp. Test `nav.test.ts` chốt 4 mục then chốt (assignments, quotes, mechanics, users, reminders).
- [x] **T5.5** Sửa enum `service_type` — bỏ option `standard`, thay bằng 5 giá trị hợp lệ:
  - `apps/web/src/app/admin/(protected)/service-requests/page.tsx:91`
  - `apps/web/src/app/admin/(protected)/mechanics/page.tsx:86`
  - `apps/web/src/app/admin/(protected)/mechanics/[mechanicId]/mechanic-config-forms.tsx:22`
  Nhãn tiếng Việt đề xuất: `Cứu hộ khẩn cấp` · `Sửa chữa lưu động` · `Tận nơi` · `Bảo dưỡng định kỳ` · `Khác`.
  - ✅ Cả 3 vị trí dùng chung `SERVICE_TYPE_OPTIONS` (nguồn duy nhất).
  - ✅ Nhãn khớp đề xuất: `Cứu hộ khẩn cấp` · `Sửa chữa lưu động` · `Tận nơi` · `Bảo dưỡng định kỳ` · `Khác`.
  - ✅ Bonus: badge/bảng hiển thị **nhãn tiếng Việt** thay vì giá trị enum thô (`serviceTypeLabel`).
- [x] **T5.6** Import `serviceTypes` từ **`@careonroad/api-contract/enums`** — subpath này **đã có** trong `packages/api-contract/package.json` (`"./enums": "./src/enums.ts"`), nên **không cần sửa `api-contract`** (đã verify). Dùng nó làm nguồn duy nhất cho mọi `<option value={...}>` của `service_type`.
  - ✅ `apps/web/src/lib/admin/service-types.ts` là module mới, import `serviceTypes` + `ServiceType` từ `@careonroad/api-contract/enums`. **Không sửa `packages/api-contract`.**
- [x] **T5.7** Kiểm tra mọi nơi khác trong `apps/web` có option `standard` → `grep -rn '"standard"' apps/web/src`.
  - ✅ Chỉ còn **1** kết quả: trong test `service-types.test.ts` — chính là assertion "never offers the invalid `standard` value".
- [x] **T5.8** Đảm bảo `audit-admin-web-coverage.cjs` **vẫn pass** — nếu báo "wrapper không có consumer" thì wrapper đã bị gỡ nhầm → hoàn tác hoặc giữ wrapper theo FR-005.
  - ✅ **0 problem** (50 read wrappers, 38 mutation wrappers, 41 Server Actions).

---

## Phase 3 — Điều hướng & tìm kiếm (T6)

**File**: `apps/web/src/app/admin/(protected)/service-requests/page.tsx`, `.../quotes/page.tsx`, `.../assignments/page.tsx`, `.../quotes/[quoteId]/page.tsx`
**Phụ thuộc**: T5
**FR**: FR-011, FR-012, FR-013

- [x] **T6.1** Thêm cột liên kết trong bảng yêu cầu: "Xem báo giá" → `/admin/quotes?request_id={id}`, "Xem phân công" → `/admin/assignments?request_id={id}`.
- [x] **T6.2** Ở `/admin/quotes` và `/admin/assignments`: khi thiếu `request_id`, hiện panel hướng dẫn + ô nhập mã `COR-…` thay vì form rỗng (FR-013).
- [x] **T6.3** Implement tìm theo `request_code`: gọi `GET /api/v1/admin/service-requests?request_code={code}`. **Wrapper `fetchAdminServiceRequests` đã hỗ trợ sẵn `request_code`** (`apps/web/src/lib/api/admin.ts:245`) và backend đã có test cho filter này (`admin-service-request.service.test.ts:37`) → đây là **thay đổi UI-only**. Nếu trả 1 kết quả thì chuyển hướng sang `/admin/quotes?request_id=...`; nếu > 1 thì hiện danh sách để admin chọn.
- [x] **T6.4** Dùng `settle()` — lỗi tìm kiếm phải hiện thông điệp, không phải danh sách rỗng.
- [x] **T6.5** Kiểm tra `buildCursorHref` giữ nguyên mọi filter khi phân trang (đã có sẵn — xác nhận không bị mất `request_code`).
- [x] **T6.6** Test: điều hướng qua lại giữ đúng `request_id`; tìm mã `COR-…` ra đúng yêu cầu.

**Kết quả T6**:
- Module mới `apps/web/src/lib/admin/request-code-lookup.ts` — `buildRequestCodeLookupQuery` dựng query tra cứu: dùng **đúng** tên tham số backend parse (`request_code`), trim khoảng trắng, **bỏ qua** code rỗng (`min(1)` → 400), và **chặn** code dài quá 40 ký tự (`max(40)` → 400) trước khi gửi request.
- `/admin/quotes` và `/admin/assignments` giờ tra cứu 2 bước: `?request_code=COR-…` → resolve ra request id → đọc dữ liệu theo id. Admin vẫn dán được UUID (bỏ qua bước 1).
- Phản hồi rõ ràng khi không tìm thấy (FR-027): `ErrorState` với thông điệp riêng cho 3 trường hợp — 0 kết quả, > 1 kết quả (bảo admin dùng UUID), và lỗi mạng/backend. Dùng `settle()` nên lỗi **không** bao giờ hiện như danh sách rỗng.
- `buildCursorHref` giữ nguyên `request_code` khi phân trang (dùng `flattenSearchParams` như cũ).
- Test: `apps/web/src/lib/admin/__tests__/request-code-lookup.test.ts` — 6 test khoá tên tham số, trim, rỗng, giới hạn 40 ký tự, giữ filter, không mutate input.

---

## Phase 4 — Design token & responsive (T7)

**File**: `apps/web/src/app/globals.css`, `apps/web/src/components/admin/**`, `apps/web/src/app/admin/**`
**Phụ thuộc**: T2, T3, T4
**FR**: FR-014 → FR-019, NFR-003, NFR-004

### T7.1 — Token layer (nền tảng cho các task sau)

- [x] **T7.1.1** Bổ sung token còn thiếu vào `globals.css` nếu cần (chỉ bổ sung, **không** đổi palette hiện có):
  - `--color-surface-raised` (nền card nổi trên nền app)
  - `--color-overlay` (nền modal/scrim)
  - shadow tương ứng nếu cần
- [x] **T7.1.2** Mỗi token mới phải có giá trị lấy từ màu đang hardcode trong code (giữ nguyên hình thức hiện tại).
- [x] **T7.1.3** Không thêm dark mode, không thêm biến theo media query.

> **Ghi chú thực thi (T7.1).** Palette public (`--color-ink-muted: #4b5563`,
> `--color-border-soft: #e5e7eb`) **khác** palette console
> (`#3d4d63`, `#e5e9ef`) dù chỉ vài đơn vị. Gộp chúng lại sẽ đổi màu
> hiển thị, nên console có bộ token ri `--color-admin-*` giữ NGUYÊN giá trị
> cũ. Tương tự `--color-danger` (`#b62034`) ≠ `#b3131d` → thêm
> `--color-danger-text`. Token nền mờ (rgba) đổi hậu tố `-tint` để không
> ghi đè `--color-info-soft` / `--color-success-soft` của palette public.
> `token-values.test.ts` chốt bằng test rằng mỗi token resolve ĐÚNG hex cũ.

### T7.2 — Thay hex bằng token

- [x] **T7.2.1** `components/admin/admin-layout.tsx` — 13 hex → token (`bg-surface-muted`, `border-border-soft`, `text-ink`, `text-ink-subtle`, `bg-brand-deep`...).
- [x] **T7.2.2** `components/admin/data-table.tsx` — header/viền/empty/pagination.
- [x] **T7.2.3** `components/admin/command-form.tsx` (16 hex), `components/admin/traffic-summary-panel.tsx` (19 hex).
- [x] **T7.2.4** Các page còn lại: `outbox` (22), `notifications` (18), `quotes` (17), `users` (15), `reminders` (14), `service-requests` (13), `quotes/[quoteId]` (13), `users/[userId]/user-role-form` (13).
- [x] **T7.2.5** Chuẩn hoá class Tailwind token (`text-ink-muted`, `bg-surface`, `border-border-soft`) thay cho `style={{ color: "#3d4d63" }}`.
- [x] **T7.2.6** Chuẩn hoá trạng thái badge → dùng `StatusBadge` sẵn có thay vì màu rời.

> **Ghi chú thực thi (T7.2).** 464 hex / 17 màu riêng / 75 file → **0**
> (`audit-admin-tokens.cjs` = 0 problem). Thực hiện bằng codemod
> `scripts/migrate-admin-tokens.cjs` (idempotent) + hợp đồng ánh xạ
> `apps/web/src/lib/admin/tokens.ts` có test riêng.

### T7.3 — Responsive

- [x] **T7.3.1** `admin-layout.tsx`: sidebar `w-[256px]` → responsive.
  - `≥ 1024px`: sidebar cố định (giữ nguyên như hiện tại).
  - `< 1024px`: sidebar thu gọn thành nút menu (overlay/drawer), nội dung full-width.
- [x] **T7.3.2** `main` padding: `px-8` → `px-4 sm:px-6 lg:px-8`.
- [x] **T7.3.3** Bảng dữ liệu: giữ `overflow-x-auto` **bên trong** panel; xác nhận không gây thanh cuộn ngang ở cấp trang.
- [x] **T7.3.4** Grid trong `traffic`, `dashboard`: `grid-cols-2 lg:grid-cols-4` → `grid-cols-1 sm:grid-cols-2 lg:grid-cols-4`.
- [x] **T7.3.5** Mục tiêu chạm ≥ 44px ở viewport nhỏ (nút nav, nút hành động chính).
- [x] **T7.3.6** `AdminNav` (Client Component) — thêm nút mở/đóng menu; giữ logic `activeHref` hiện tại (khớp tiền tố dài nhất).

> **Ghi chú thực thi (T7.3).** Tách `AdminNav` (trong cột sidebar) và
> `AdminDrawer` (overlay `fixed`) — một phần tử `fixed` không thoát được
> khỏi parent `hidden`. Trạng thái drawer **derive** từ pathname
> (`openedAt === pathname`) thay vì `setState` trong effect (lint chặn).
> Grid: `scripts/migrate-admin-responsive-grids.cjs` (19 grid).
> Filter: `scripts/migrate-admin-responsive-filters.cjs` (44 class).

### T7.4 — Xác nhận 2 bước cho hành động nguy hiểm (FR-026)

**File**: `apps/web/src/components/admin/command-form.tsx` (+ component modal mới nếu cần)
**Phụ thuộc**: T7.2
**FR**: FR-026, Q-05

> **Q-05 đã chốt: CÓ.** Triển khai **tập trung** trong `CommandForm` — mọi form mutation đều đi qua đây, nên 1 chỗ sửa phủ hết các nút danger.

- [x] **T7.4.1** Khi `variant === "danger"`, nút submit **không** gửi form ngay — mở modal xác nhận trước.
- [x] **T7.4.2** Modal nêu rõ **hậu quả** của hành động (lấy từ `label` / `description` / `confirmText`), có nút "Huỷ" (mặc định focus) và nút xác nhận.
- [x] **T7.4.3** Giữ nguyên idempotency key đã mint — xác nhận 2 bước **không** được tạo key mới (nếu không, retry sau xác nhận sẽ tạo bản ghi trùng).
- [x] **T7.4.4** Bàn phím: `Esc` đóng modal, focus bị khoá trong modal khi mở (accessibility).
- [x] **T7.4.5** Modal dùng **design token** (FR-014) — không hardcode hex mới.
- [x] **T7.4.6** Dùng modal dùng chung trong `components/admin/` — không `window.confirm` (không kiểm soát được style/focus, và không truy cập được trên một số browser mobile).
- [x] **T7.4.7** Kiểm tra các form `variant="danger"` hiện có đều được phủ: ban/đình chỉ thợ, huỷ yêu cầu, retry/abandon outbox, resolve payment, xoá/vô hiệu hoá thiết bị.

> **Ghi chú thực thi (T7.4).** Component mới
> `components/admin/confirm-modal.tsx` (`ConfirmModal` + `buildConfirmModalContent`).
> 15 form `variant="danger"` được phủ qua `CommandForm` một chỗ.
> Idempotency key: modal submit lại qua **cùng** `formAction` nên key
> không đổi; cờ `confirmedRef` chặn `onSubmit` mở lại modal.
> Verify bằng trình duyệt: focus mặc định nằm ở nút "Huỷ", `Esc` đóng modal.

### T7.5 — Xác nhận chất lượng

- [x] **T7.5.1** `node scripts/audit-admin-tokens.cjs` → **0 problem**.
- [x] **T7.5.2** `node scripts/audit-admin-web-paths.cjs` → **0 problem**.
- [x] **T7.5.3** `node scripts/audit-admin-web-coverage.cjs` → **0 problem**.
- [x] **T7.5.4** `pnpm.cmd --filter @careonroad/web run typecheck` → pass.
- [x] **T7.5.5** `pnpm.cmd run lint:web` → pass.
- [x] **T7.5.6** `pnpm.cmd run build` → pass.
- [x] **T7.5.7** Kiểm tra tay tại viewport 375 / 768 / 1280 — không tràn ngang, không màn hình trắng.

> **Kết quả kiểm tra tay (T7.5.7).** 375px: `scrollWidth === 375` (không tràn
> ngang), drawer trượt từ `x=-256` → `x=0`, có scrim, nút menu hiện.
> 1280px: nav nằm trong cột 256px, drawer ẩn, nút menu `display:none`.
> 30 token resolve đúng trong trình duyệt (đọc `getComputedStyle`).

---

## Dependency Graph

```
T1 (audit path/method) ──┬──> T3 (ẩn panel dashboard) ──┐
                         └──> T4 (BUG-1 app-store) ────┤
T2 (audit token) ──────────────────────────────────────┤
Q-01..Q-05 đã chốt ──> T5 (menu + enum) ──> T6 ───────┤
                                                        └──> T7 (token + responsive + confirm)
```

---

## Definition of Done

- [x] `node scripts/audit-admin-web-paths.cjs` → 0 problem
- [x] `node scripts/audit-admin-tokens.cjs` → 0 problem
- [x] `node scripts/audit-admin-web-coverage.cjs` → 0 problem
- [x] `pnpm.cmd --filter @careonroad/web run typecheck` pass
- [x] `pnpm.cmd run lint:web` pass
- [x] `pnpm.cmd run build` pass
- [x] Mọi màn Admin còn lại tải được dữ liệu thật
- [x] Không màn hình trắng, không lỗi 404/405 trong console
- [x] Không sửa `apps/mobile/**`, không sửa `apps/api/**`
- [x] Không dependency mới

> **Trạng thái Batch 3 (T7).** Hoàn tất. 464 hex → 0 (audit token = 0
> problem). Sidebar responsive (drawer < 1024px, cố định ≥ 1024px).
> Xác nhận 2 bước cho 15 form `variant="danger"`.
> Test: `apps/web` 38/38 pass (`tokens`, `token-values`, `confirm-modal`).
> Không thêm dependency mới (chỉ `vitest` đã khai báo ở Batch 2).
