# Feature Specification: Admin UI Token Recovery & PayOS Transaction Management

**Feature Branch**: `feature/admin-ui-tokens-and-payos-transactions`

**Created**: 2026-12-04

**Status**: Draft — chờ duyệt (chưa sửa code)

**Input**: User description: "Trước đó, trong quá trình chuyển đổi sang Design Token ở Web Admin (`apps/web`), session bị ngắt giữa chừng nên hiện tại nhiều khu vực trên Web Admin đang bị lỗi mất màu, chữ trắng trên nền trắng (mất tương phản) hoặc dùng sai tên biến token. Tôi muốn kết hợp xử lý dứt điểm lỗi giao diện này cùng với việc hoàn thiện luồng Quản lý Giao dịch thanh toán gói dịch vụ (PayOS) trên Web Admin (`apps/web`) và Backend (`apps/api` + `supabase`)."

## Overview

Feature này gộp **hai nhóm công việc độc lập** được tách thành 3 ticket riêng:

**Nhóm A — Khôi phục UI & màu sắc Web Admin.** Phiên chuyển đổi Design Token (commit `8d9bd9e`) bị ngắt giữa chừng. Kết quả kiểm chứng bằng công cụ:

- **Không có class nào bị Tailwind v4 loại bỏ trong khu vực Admin** (0/32 utility màu bị rơi) → lỗi KHÔNG phải "class không tồn tại".
- **99 vị trí dùng sai hệ token** trong `components/admin/**` + `app/admin/**`:
  - 39 chỗ dùng **token bảng màu public** (`text-ink`, `text-ink-muted`, `bg-surface`, `border-border-soft`) thay vì **họ `--color-admin-*`** mà console dùng — hệ màu admin và public lệch nhau một chút sắc độ, nên chữ trong bảng lệch tông với tiêu đề bên cạnh.
  - 58 chỗ dùng **literal `#fff` / `bg-white`** thay vì token — nền trắng cứng không đổi theo hệ token.
- **12 cặp màu vi phạm WCAG 2.1 AA** (tính trên nền trắng, tương phản < 4.5:1 cho chữ thường):

| Cặp màu | Tỷ lệ | Mức |
|---|---|---|
| `success-border` trên `success-tint` (chip bento + bảng "cần chú ý") | 2.93 | FAIL |
| `warning-border` trên `warning-tint` (chip bento) | 2.80 | FAIL |
| `warning-border` trên `warning-tint-strong` (chip bảng "cần chú ý") | 2.85 | FAIL |
| `info-strong` trên `info-tint-strong` (badge info + chip welcome) | 4.11 | FAIL |
| `info-strong` trên `info-soft` (chip bento) | 4.21 | FAIL |
| `admin-ink-subtle` trên `surface` | 4.38 | FAIL |
| `danger-border` trên `admin-surface` (nhãn "Trung tâm Điều hành") | 2.91 | FAIL |
| `surface` trên `success-border` (avatar admin) | 3.37 | FAIL |
| `ink-disabled` trên `surface` | 2.45 | FAIL |
| `success-strong` trên `success-tint-strong` (badge success) | 4.67 | chỉ đạt AA-large |
| `warning-strong` trên `warning-tint-strong` (badge warning) | 4.86 | chỉ đạt AA-large |
| `danger-text` trên `danger-tint-strong` (badge danger) | 5.70 | chỉ đạt AA-large |

> ⚠️ **Nguyên nhân gốc đã xác định**: bảng màu console có **hai họ trùng tên ý nghĩa nhưng khác giá trị** (`--color-info` = `#2f6fed` public vs `--color-info-strong` = `#3d6dcc` admin). Việc token hoá chỉ đổi *hex* chứ **không đổi *cặp nền/chữ***, nên badge trước đây tương phản ổn giờ rơi xuống dưới ngưỡng. Và `--color-success-border` (`#00a23a`) được dùng làm **màu chữ** ở nơi nó vốn chỉ là **màu viền** → tương phản 2.93.

**Nhóm B/C — Luồng Quản lý Giao dịch PayOS.** Hiện trạng đã kiểm chứng:

- Backend **ĐÃ** lưu `provider_order_code` (sequence `payment_order_code_seq`) và `provider_payment_link_id` trên cả `payment_orders` và `plan_subscriptions`.
- Backend **CHƯA** lưu bất kỳ trường ngân hàng nào: `counterAccountName`, `counterAccountNumber`, `counterAccountBankId`, `counterAccountBankName`, `accountNumber`, `transactionDateTime`, `reference`, `raw_webhook_payload` — **không tồn tại trong schema**.
- `PayosClient.verifyWebhookPayload` (`apps/api/src/features/payments/payos.client.ts:107-142`) chỉ đọc `orderCode`, `amount`, `currency`, `code`, `reference`, `paymentLinkId` → **mất sạch** thông tin người chuyển.
- `toProviderStatus` (`payos.client.ts:242-256`) khi gọi `GET /v2/payment-requests/{id}` chỉ map `orderCode/amount/amountPaid/status/id` → **bỏ rơi** mảng `transactions` mà payOS trả về.
- Web Admin `/admin/payments` **không có** bảng danh sách giao dịch — trang chỉ đọc hàng đợi `payments-needs-review` và bắt admin gõ UUID thủ công.

---

## Ràng buộc phạm vi (bất biến)

- ❌ **KHÔNG sửa `apps/mobile/**`** — tuyệt đối.
- ❌ **KHÔNG thêm dependency mới**; không đổi cấu trúc monorepo.
- ❌ **KHÔNG triển khai dark mode** — `:root` giữ nguyên, không thêm `prefers-color-scheme` / `.dark` (đã có test khẳng định điều này: `apps/web/src/lib/admin/__tests__/token-values.test.ts:107-108`).
- ❌ **KHÔNG tạo palette mới** — chỉ dùng token đã khai báo trong `apps/web/src/app/globals.css`; nếu cần token mới thì phải khai báo trong `:root` + bridge `@theme inline` và cập nhật `apps/web/src/lib/admin/tokens.ts` + audit script.
- ❌ **KHÔNG thay đổi hợp đồng thanh toán hiện có** — không đụng `payment_orders`/`plan_subscriptions` luồng state machine, không đổi logic kích hoạt gói.
- ✅ Migration mới phải **idempotent** và đặt số thứ tự tiếp theo sau `202606250052_expo_push_provider.sql`.
- ✅ Mọi endpoint Admin mới phải có `X-Idempotency-Key` + `reason` cho mutation, và phải được cover bởi `scripts/audit-admin-web-paths.cjs`.
- ✅ Mọi giá trị nhạy cảm (API key, checksum key, số tài khoản nhận tiền) **backend-only**, không đưa vào log/audit/outbox.

---

## Bằng chứng hiện trạng (đã kiểm chứng bằng công cụ, không phải giả định)

### Vòng lặp phản hồi (feedback loop) dùng để chẩn đoán

Ba script offline, chạy trong vài giây, không gọi network:

| Script | Kiểm tra | Kết quả hiện tại |
|---|---|---|
| `audit-admin-tokens.cjs` | Hex cứng trong `components/admin/**` + `app/admin/**` | **0** (đã sạch) |
| `tw-missing.cjs` (mới) | Utility màu dùng trong source nhưng **không** có trong CSS đã build | Admin: **0**; toàn web: **5** (`bg-brand-primary`, `bg-brand-primary/30`, `shadow-figma`, `divide-y`, `divide-border-soft`) |
| `token-drift.cjs` (mới) | Dùng token public trong khu vực admin + literal `#fff` | **99** |
| `cor-audit.cjs` (mới) | Tương phản WCAG của từng cặp token dùng thật trong admin | **12 cặp FAIL** |

Hai script `*-migrate*` cũ (`migrate-admin-tokens.cjs`, `migrate-admin-responsive-*.cjs`) là **one-shot codemod** của phiên trước — không chạy lại, chỉ giữ làm tham chiếu.

### Bảng màu admin vs public — vì sao trộn hai họ là sai

`apps/web/src/app/globals.css` khai báo **hai bảng màu cùng cấu trúc** nhưng khác giá trị:

| Vai trò | Token public | Token admin | Lệch |
|---|---|---|---|
| Chữ chính | `--color-ink` `#162130` | `--color-admin-ink` `#162130` | 0 |
| Chữ phụ | `--color-ink-muted` `#4b5563` | `--color-admin-ink-muted` `#3d4d63` | có |
| Chữ tertiary | `--color-ink-subtle` `#6b7280` | `--color-admin-ink-subtle` `#6b7a8d` | có |
| Chữ báo động | `--color-danger` `#b62034` | `--color-danger-text` `#b3131d` | có |
| Chữ info | `--color-info` `#2f6fed` | `--color-info-strong` `#3d6dcc` | có |
| Viền | `--color-border-soft` `#e5e7eb` | `--color-admin-border` `#e5e9ef` | có |
| Nền | `--color-surface-muted` `#f7f8fa` | `--color-admin-surface` `#f3f5f8` | có |

`apps/web/src/lib/admin/tokens.ts` đã là **hợp đồng** ánh xạ hex → token, và có unit test khẳng định token không đổi giá trị (`token-values.test.ts`). Đó là lý do tồn tại họ `--color-admin-*`: chính T7 đã chốt "token hoá = thuần refactor, **không** đổi một pixel".

### PayOS — hợp đồng thực tế (đã đối chiếu tài liệu payOS chính thức)

**Webhook** (`POST /api/v1/payments/webhooks/payos`) — payload **phẳng**, KHÔNG phải mảng `transactions[]`:

```json
{ "code": "00", "desc": "success", "success": true,
  "data": { "orderCode": 123, "amount": 3000, "description": "VQRIO123",
            "accountNumber": "12345678", "reference": "TF230204212323",
            "transactionDateTime": "2023-02-04 18:25:00", "currency": "VND",
            "paymentLinkId": "124c...", "code": "00", "desc": "Thành công",
            "counterAccountBankId": "", "counterAccountBankName": "",
            "counterAccountName": "", "counterAccountNumber": "",
            "virtualAccountName": "", "virtualAccountNumber": "" },
  "signature": "8d86..." }
```

> 📌 **Giới hạn provider (cần nêu rõ trong UI)**: payOS chỉ trả `counterAccount*` cho **MB Bank, ACB, KiênlongBank**. Với ngân hàng khác, các trường này là **chuỗi rỗng** → đó chính là trường hợp "Ngân hàng ẩn số TK" mà yêu cầu mô tả.

**Đọc lại đơn** (`GET /v2/payment-requests/{id}`) — trả `data.transactions` là **object map** (không phải array):

```json
{ "code": "00", "data": { "id": "124c...", "orderCode": 123, "amount": 10000,
    "amountPaid": 0, "amountRemaining": 10000, "status": "PENDING",
    "createdAt": "2024-01-15T10:30:00.000Z", "transactions": { } } }
```

> ⚠️ **Điểm mấu chốt**: payOS **không** trả `counterAccount*` trong response của `GET /v2/payment-requests/{id}`. Thông tin người chuyển chỉ có trong **webhook**. Đây là lý do tính năng **backfill** (`sync-payos`) chỉ có thể lấy được phần *đã có trong DB*, không thể khôi phục dữ liệu người chuyển cho giao dịch cũ chưa từng nhận webhook. Spec phải nói rõ giới hạn này và UI phải hiển thị trung thực.

**Định nghĩa chức năng payOS hiện có** (`apps/api/src/features/payments/payos.client.ts`):

| Hàm | Endpoint | Phủ field ngân hàng? |
|---|---|---|
| `createPaymentLink` | `POST /v2/payment-requests` | n/a |
| `cancelPaymentLink` | `POST /v2/payment-requests/{id}/cancel` | n/a |
| `getPaymentStatus` | `GET /v2/payment-requests/{id}` | ❌ bỏ rơi `transactions` |
| `verifyWebhookPayload` | — (verify chữ ký) | ❌ bỏ rơi `counterAccount*`, `accountNumber`, `transactionDateTime` |

### Schema hiện tại (đã đọc)

- `payment_orders` (`supabase/migrations/202606250020_payments.sql`): có `provider_order_code`, `provider_payment_link_id`, `status`, `amount`, `description`, `succeeded_at`, `canceled_at`, `failure_code`, `review_reason`. **Thiếu** toàn bộ trường ngân hàng.
- `plan_subscriptions` (`supabase/migrations/202606250049_plan_subscriptions.sql`): có `provider_order_code`, `provider_payment_link_id`, `plan_code`, `source` (`self_purchase`|`admin_grant`), `status`, `amount`, `period_days`, `started_at`, `expires_at`. **Thiếu** toàn bộ trường ngân hàng.
- `payment_events` / `plan_subscription_events`: có `provider_reference`, `status`, `amount`, `currency`, `signature_valid`. **Thiếu** `raw_webhook_payload`.
- `app_users` (`004` + `047`): có `display_name`, `phone`, `phone_masked`, `address`, `avatar_url`. **Không có `email`** — email nằm ở `auth.users`, và `admin-user-management.service.ts:709-710` chỉ trả `display_name` + `phone_masked`.

> ⚠️ **Khoảng trống quan trọng cho yêu cầu UI**: dòng phụ "Tên + Email/SĐT tài khoản CareOnRoad" cần **email** của người mua, nhưng `app_users` **không** lưu email và `auth.users` là schema của Supabase mà backend không nên join trực tiếp trong lúc verify JWT (đọc `auth.users` bằng service role là mở đường lộ PII). Cần một cột email đã mask/lưu cache hoặc một lớp đọc được authorise.

### Web Admin hiện tại

- `/admin/payments` (`apps/web/src/app/admin/(protected)/payments/page.tsx`): chỉ có bảng "Đơn cần soát xét" (đọc `GET /api/v1/admin/operations/payments-needs-review`) + form tra cứu UUID thủ công.
- Backend chỉ có **một** route admin thanh toán: `POST /api/v1/admin/payments/orders/[paymentOrderId]/resolve` (`apps/api/app/api/v1/admin/payments/orders/[paymentOrderId]/resolve/route.ts`).
- **Không có** route `GET /api/v1/admin/payments` (danh sách) và **không có** `POST /api/v1/admin/payments/sync-payos`.
- `apps/web/src/lib/api/admin.ts` có 50 read wrapper + `admin-commands.ts` có 37 mutation wrapper — mỗi màn hình một hàm.
- `packages/api-contract/src/admin-payments.ts` hiện chỉ có schema resolve.
- Sidebar có 14 tab; "Thanh toán" nằm ở nhóm "Hệ thống" (`apps/web/src/lib/admin/nav.ts`).

---

## Quyết định đã chốt

| # | Câu hỏi | Quyết định | Ảnh hưởng |
|---|---|---|---|
| Q-01 | Trường ngân hàng lưu ở đâu? | **Cột riêng trên `payment_orders` VÀ `plan_subscriptions`** (2 bảng độc lập, dùng chung sequence order code). Không dùng bảng trung gian — giữ đúng mô hình "1 đơn = 1 hàng" của repo | FR-020…FR-024 |
| Q-02 | `raw_webhook_payload` lưu ở đâu? | Cột `jsonb` trên **cả hai** bảng đơn (snapshot payload đã verify). Không lưu vào `payment_events` vì event là bản ghi bất biến, không sửa được | FR-024 |
| Q-03 | `counterAccount*` rỗng thì hiển thị gì? | Nhãn **"Ngân hàng ẩn số TK"** + hiển thị phần có sẵn (tên chủ TK nếu có). Không hiển thị chuỗi rỗng | FR-031, FR-034 |
| Q-04 | Chưa thanh toán thì hiển thị gì? | Dòng người chuyển ghi **"Chờ thanh toán"** (không phải "—") | FR-033 |
| Q-05 | `sync-payos` gọi provider cho đơn nào? | Chỉ đơn **đã có `provider_order_code`** và **thiếu** thông tin người chuyển. Có giới hạn lô (batch) + idempotency key | FR-040, FR-041 |
| Q-06 | `sync-payos` có sửa trạng thái thanh toán không? | **Có** — nó là một đường đồng bộ thứ hai cạnh worker `payments/reconcile`, nên phải dùng **chung** `applyVerifiedProviderEvent` để không tạo trạng thái song song. Nhưng mặc định **chỉ backfill metadata**, không đổi `status` | FR-042 |
| Q-07 | Endpoint danh sách giao dịch gộp cả 2 loại? | **Có** — `GET /api/v1/admin/payments` trả về hợp nhất `payment_orders` + `plan_subscriptions` với cột `kind` (`repair_payment` \| `plan_subscription`). Admin cần xem tiền vào từ cả 2 nguồn trong 1 bảng | FR-050, FR-051 |
| Q-08 | Email người mua lấy ở đâu? | Thêm cột `payer_email` **đã mask/cached** trên bảng đơn, ghi khi webhook/sync xử lý; nguồn là JWT `email` claim lúc tạo đơn. Admin xem được email đã mask (dạng `r***@gmail.com`) + SĐT đã mask (`phone_masked`) | FR-027, FR-028 |
| Q-09 | Trang danh sách giao dịch ở đâu? | **Tái sử dụng tab "Thanh toán"** hiện có (`/admin/payments`) — thêm bảng giao dịch + panel "Đồng bộ dữ liệu từ PayOS" + drawer chi tiết. **Không** tạo tab mới (tránh phá 14-tab nav và audit script) | FR-050…FR-058 |
| Q-10 | Palette sửa thế nào? | **Không đổi giá trị token** (giữ nguyên lời hứa của T7 và unit test `token-values.test.ts`). Thay vào đó **tách token theo vai trò**: thêm các token *cặp* mới (nền/chữ/viền riêng cho mỗi trạng thái) và cập nhật component dùng đúng token | FR-001…FR-018 |
| Q-11 | Ai là người chuyển khi admin đã tạo đơn hộ? | `payer_display_name` / `payer_email` / `payer_phone_masked` chụp tại thời điểm tạo đơn (rider tự mua) hoặc lúc admin cấp gói (`admin_grant` — khi đó không có email, hiển thị "Cấp tay quản trị") | FR-027 |
| Q-12 | Cột "Người nhận" lấy ở đâu? | Từ **cấu hình payOS merchant** (`accountNumber` của tài khoản nhận tiền) — nhưng payOS **không** trả nó trong response. Vậy nguồn là **biến môi trường backend** `PAYOS_RECEIVER_ACCOUNT_NUMBER` (+ tên/ngân hàng tùy chọn), trả về qua endpoint mà **không** ghi log/audit | FR-025, FR-026 |

> ⚠️ **Lưu ý Q-06 + Q-12**: hai điểm này là rủi ro lớn nhất về mặt an toàn tài chính. Đặc biệt Q-12: **số tài khoản nhận tiền là dữ liệu nhạy cảm** — chỉ trả cho Admin đã xác thực, không đưa vào audit/outbox/log.

---

## User Scenarios & Testing *(mandatory)*

### User Story 1 — Admin đọc được mọi giao dịch tiền vào (Priority: P1)

Admin mở tab "Thanh toán" và thấy **mọi** giao dịch đã vào hệ thống — cả thanh toán sửa chữa lẫn mua gói dịch vụ — trong **một** bảng, có lọc và tìm kiếm. Không phải gõ UUID thủ công.

**Why this priority**: Đây là nhu cầu gốc của ticket. Hiện tại admin **không có cách nào** xem lịch sử giao dịch — chỉ thấy đơn `needs_review`. Không có bảng thì không đối soát được.

**Independent Test**: Mở `/admin/payments`, xác nhận bảng có dòng, lọc theo trạng thái/khoảng thời gian hoạt động, tìm theo `orderCode` hoặc email người mua ra đúng giao dịch.

**Acceptance Scenarios**:
1. **Given** hệ thống có giao dịch mua gói và giao dịch thanh toán sửa chữa, **When** admin mở `/admin/payments`, **Then** bảng hiển thị cả hai, phân biệt bằng cột "Loại" và ghi rõ gói dịch vụ hoặc mã yêu cầu.
2. **Given** admin lọc theo trạng thái "thành công", **When** lọc áp dụng, **Then** chỉ còn giao dịch thành công; lọc theo khoảng thời gian cũng vậy.
3. **Given** admin tìm theo mã đơn payOS hoặc email người mua, **When** nhập vào ô tìm kiếm, **Then** danh sách thu hẹp đúng giao dịch tương ứng.
4. **Given** endpoint danh sách lỗi, **When** trang render, **Then** hiện bảng lỗi tường minh — **không** hiện "không có giao dịch".

---

### User Story 2 — Admin đối chiếu được "ai đã chuyển tiền" (Priority: P1)

Admin cần xác minh tiền thật đã vào tài khoản của CareOnRoad và do ai trả. Với mỗi giao dịch, admin thấy thông tin ngân hàng người chuyển (tên chủ TK • số TK • ngân hàng), tài khoản nhận, nội dung chuyển khoản thực tế, mã giao dịch và thời gian sao kê — cùng dòng phụ là **tên + email/SĐT của tài khoản CareOnRoad** đã mua gói.

**Why this priority**: Đây là lý do tồn tại của tính năng. Không có dữ liệu người chuyển thì admin không đối soát được, và mọi giao dịch lệch tiền phải chuyển sang tra cứu thủ công ngoài hệ thống.

**Independent Test**: Bấm "Xem chi tiết" trên một giao dịch đã thanh toán → drawer hiển thị đủ 4 khối thông tin; giao dịch chưa thanh toán hiển thị "Chờ thanh toán".

**Acceptance Scenarios**:
1. **Given** giao dịch đã thanh toán, **When** admin mở chi tiết, **Then** dòng chính hiển thị "Tên chủ TK • Số TK • Ngân hàng" lấy từ dữ liệu payOS.
2. **Given** ngân hàng nguồn không hỗ trợ trả số TK (payOS trả chuỗi rỗng), **When** admin xem, **Then** hiển thị nhãn **"Ngân hàng ẩn số TK"** kèm phần thông tin còn có, không hiển thị chuỗi rỗng.
3. **Given** giao dịch chưa thanh toán, **When** admin xem, **Then** dòng người chuyển ghi **"Chờ thanh toán"**.
4. **Given** mọi giao dịch, **When** admin xem, **Then** có dòng phụ hiển thị **tên + email/SĐT** của tài khoản CareOnRoad đã mua gói để đối chiếu.
5. **Given** giao dịch, **When** admin xem, **Then** hiển thị **số tài khoản người nhận** (tài khoản ngân hàng cá nhân liên kết payOS) và **nội dung chuyển khoản thực tế**.

---

### User Story 3 — Giao dịch cũ được đồng bộ lại từ PayOS (Priority: P1)

Admin phát hiện giao dịch cũ thiếu thông tin người chuyển. Admin bấm một nút, hệ thống gọi payOS cho các đơn còn thiếu và cập nhật lại.

**Why this priority**: Dữ liệu cũ đã tồn tại từ trước khi tính năng này ra đời. Không có backfill thì trang mới chỉ đúng với giao dịch mới — tức là giá trị thấp nhất ngay lúc đầu.

**Independent Test**: Bấm "Đồng bộ dữ liệu từ PayOS" → thấy báo cáo số đơn đã đồng bộ / bỏ qua / lỗi, và bảng cập nhật.

**Acceptance Scenarios**:
1. **Given** có giao dịch cũ đã có `orderCode` nhưng thiếu thông tin người chuyển, **When** admin bấm "Đồng bộ dữ liệu từ PayOS", **Then** hệ thống gọi payOS và lưu được những gì payOS trả về.
2. **Given** một lượt đồng bộ đang chạy, **When** admin bấm lại lần nữa, **Then** lần thứ hai không tạo bản ghi trùng (idempotent).
3. **Given** payOS không trả thông tin người chuyển cho đơn đó, **When** đồng bộ xong, **Then** báo cáo ghi rõ "không có dữ liệu" thay vì báo lỗi, và UI vẫn hiển thị "Ngân hàng ẩn số TK".
4. **Given** payOS không khả dụng, **When** đồng bộ, **Then** hiện thông báo lỗi có hành động, không làm trắng bảng.

> ⚠️ **Giới hạn phải nói rõ (đã kiểm chứng)**: payOS **không** trả `counterAccount*` trong `GET /v2/payment-requests/{id}`. Backfill chỉ khôi phục được **những gì provider trả ở thời điểm đọc** (trạng thái, số tiền đã trả, mã tham chiếu, `transactions[]` nếu có). Với giao dịch cũ **chưa từng** nhận webhook, dữ liệu người chuyển **không thể khôi phục** — UI phải hiển thị trung thực điều này.

---

### User Story 4 — Admin nhìn thấy giao diện rõ ràng (Priority: P1)

Admin mở bất kỳ màn hình nào của console và đọc được mọi thứ: chữ không bị trùng màu nền, viền bảng thấy rõ, badge trạng thái phân biệt được, nút bấm nổi bật. Không có ô chữ trắng trên nền trắng.

**Why this priority**: Đây là lỗi "đang hỏng" người dùng báo đầu tiên. Một console mà không đọc được thì mọi tính năng khác vô nghĩa.

**Independent Test**: Chạy script tương phản → 0 cặp FAIL; chạy script token drift → 0 vi phạm trong khu vực admin; mở từng tab và xác nhận mọi chữ đọc được.

**Acceptance Scenarios**:
1. **Given** một màn hình Admin bất kỳ, **When** admin đọc, **Then** mọi đoạn chữ có tương phản ≥ 4.5:1 với nền của nó (chữ thường) hoặc ≥ 3:1 (chữ lớn ≥ 18.66px đậm / 24px).
2. **Given** badge trạng thái (thành công / cảnh báo / nguy hiểm / thông tin / trung tính), **When** hiển thị, **Then** nền và chữ của badge là **một cặp token chuyên biệt** đã được kiểm chứng tương phản, không phải cặp "viền dùng làm chữ".
3. **Given** tiêu đề cột bảng, ô nhập, viền bảng, badge và nút, **When** render, **Then** tất cả dùng **cùng một hệ token** của console — không trộn hệ màu public với hệ màu admin.
4. **Given** nền card/panel, **When** render, **Then** nền đến từ token, không phải `#fff` viết tay.
5. **Given** mọi màn hình Admin, **When** admin đổi giá trị một token trong hệ token, **Then** toàn bộ console đổi theo — chứng minh không còn literal cứng.

---

### User Story 5 — Mọi màn hình Admin dùng đúng API thật (Priority: P2)

Bảng giao dịch mới và các màn còn lại gọi đúng endpoint, đúng method. Một màn hình không bao giờ trắng vì gọi sai đường dẫn.

**Why this priority**: Tiền — sai endpoint nghĩa là sai dữ liệu tài chính, không chỉ sai hiển thị.

**Independent Test**: Chạy `audit-admin-web-paths.cjs` và `audit-admin-web-coverage.cjs` → 0 vấn đề.

**Acceptance Scenarios**:
1. **Given** wrapper API mới của trang giao dịch, **When** chạy script audit path/method, **Then** 0 `MISSING_ROUTE` và 0 `METHOD_NOT_ALLOWED`.
2. **Given** mọi mutation mới (đồng bộ payOS), **When** kiểm tra, **Then** có `X-Idempotency-Key` + `reason`, và backend ghi audit/outbox đã sanitize.
3. **Given** backend không có endpoint nào trả danh sách giao dịch trước đây, **When** xem lại diff, **Then** endpoint mới đã được thêm vào backend **và** đăng ký trong tầng API của web.

---

### User Story 6 — Dữ liệu giao dịch được lưu đúng và bất biến (Priority: P2)

Mọi giao dịch đều lưu được thông tin ngân hàng tại thời điểm nó xảy ra. Dữ liệu đã ghi không bị thay đổi vô hiệu bởi một lần đồng bộ sau.

**Why this priority**: Nếu dữ liệu giao dịch có thể bị ghi đè, nó mất giá trị làm bằng chứng đối soát.

**Independent Test**: Gửi webhook payOS có `counterAccount*` → đọc lại đơn, thấy đủ trường; gửi lại webhook khác → trường đã lưu không đổi.

**Acceptance Scenarios**:
1. **Given** webhook payOS hợp lệ chứa `counterAccountName`/`counterAccountNumber`/`counterAccountBankName`/`accountNumber`/`transactionDateTime`/`reference`, **When** backend xử lý, **Then** tất cả được lưu vào đơn tương ứng cùng `raw_webhook_payload`.
2. **Given** webhook cho đơn đăng ký gói (dùng chung sequence `payment_order_code_seq`), **When** backend xử lý, **Then** đơn gói cũng nhận đủ trường — không bị bản ghi sửa chữa bị bỏ qua.
3. **Given** webhook không hợp lệ, **When** backend nhận, **Then** từ chối và **không** ghi bất kỳ trường ngân hàng nào.
4. **Given** một đơn đã có dữ liệu ngân hàng, **When** chạy đồng bộ lại với payload khác, **Then** dữ liệu cũ **không** bị ghi đè bằng giá trị rỗng.

---

### Edge Cases

- **payOS trả `counterAccount*` rỗng** (ngân hàng ngoài MB/ACB/KiênlongBank) → UI hiển thị "Ngân hàng ẩn số TK"; backend lưu chuỗi rỗng → `null` (không lưu chuỗi rỗng để tránh hiểu nhầm là "có dữ liệu").
- **Webhook cho `orderCode` không khớp đơn nào** → ghi event "ignored" như hiện tại; **không** tạo đơn mới.
- **Webhook trùng lặp** (cùng `eventDedupeKey`) → trả `duplicate`, không ghi lại metadata.
- **`transactions` trong `GET /v2/payment-requests/{id}` là object map, không phải array** → phải đọc bằng `Object.values()`, không dùng `.map()` trực tiếp.
- **`transactions` rỗng `{}`** (đơn chưa thanh toán) → không lỗi, chỉ không có dòng giao dịch.
- **Đơn hủy rồi webhook đến muộn** → giữ nguyên hành vi hiện tại: **không** kích hoạt gói, không ghi đè trạng thái.
- **Giao dịch của `admin_grant`** → không có email người mua (admin cấp hộ) → dòng phụ hiển thị "Cấp tay quản trị" thay vì email rỗng.
- **`description` của payOS bị giới hạn `^[A-Z0-9]{3,12}$`** ở `payment_orders` nhưng `plan_subscriptions` không có check này → migration mới không được siết/nới các check cũ.
- **Số tiền VND là số nguyên** (`numeric(12,0)`) → không làm tròn khi hiển thị; hiển thị theo định dạng `vi-VN`.
- **Múi giờ** → mọi thời gian hiển thị theo `Asia/Ho_Chi_Minh` (khớp `formatDateTime` hiện có).
- **`counterAccountName` có thể chứa ký tự tiếng Việt** → giữ nguyên UTF-8, escape khi render (React tự escape, nhưng không được đưa vào `dangerouslySetInnerHTML`).
- **`raw_webhook_payload` có thể chứa dữ liệu nhạy cảm** → chỉ lưu trong DB, **không** đưa vào audit/outbox/log; admin console hiển thị ở chế độ đọc, có cảnh báo "dữ liệu thô từ payOS".
- **Bảng giao dịch rất rộng** (nhiều cột) → cuộn ngang trong vùng riêng (đã có `overflow-x-auto` ở `DataTable`), không kéo cả trang.

---

## Requirements *(mandatory)*

### Nhóm A — Khôi phục UI & màu sắc Web Admin

- **FR-001** Mọi cặp chữ/nền dùng thật trong `apps/web/src/components/admin/**` và `apps/web/src/app/admin/**` phải đạt **WCAG 2.1 AA**: ≥ 4.5:1 cho chữ thường, ≥ 3:1 cho chữ lớn.
- **FR-002** Hệ thống phải có **token riêng cho mỗi vai trò màu**, không dùng lại token "viền" làm "chữ":
  - Mỗi trạng thái (`success`, `warning`, `danger`, `info`, `neutral`) có **bộ 4 token**: nền, chữ, viền, chữ-trên-nền-đậm.
  - Mỗi token trạng thái có **một bản sáng** và **một bản tối**? **KHÔNG** — dark mode ngoài phạm vi (FR-019 của spec 025); chỉ một bản.
- **FR-003** Không được dùng **token bảng màu public** (`--color-ink*`, `--color-surface*`, `--color-border*`) trong khu vực Admin; phải dùng họ `--color-admin-*` và các token trạng thái chuyên biệt.
- **FR-004** Không được dùng literal `#fff` / `#ffffff` / `bg-white` / `text-white` trong khu vực Admin; phải dùng token. (Ngoại lệ duy nhất: token `--color-on-ink` được tạo riêng cho "chữ trên nền đậm".)
- **FR-005** Token mới phải được khai báo ở **cả hai** nơi: `:root` (giá trị thật) và `@theme inline` (bridge cho Tailwind) — nếu thiếu một trong hai, class Tailwind tương ứng **không được sinh ra** (Tailwind v4 im lặng bỏ class không xác định).
- **FR-006** Token mới phải được thêm vào `apps/web/src/lib/admin/tokens.ts` (`ADMIN_TOKEN_VARS`) và có unit test khẳng định **giá trị token không đổi** so với giá trị cũ tương ứng (giữ lời hứa thuần-refactor của T7).
- **FR-007** Mỗi badge trạng thái phải dùng **đúng cặp token** đã kiểm chứng tương phản, tính cả trường hợp badge nền đậm (chữ sáng).
- **FR-008** Tiêu đề cột bảng, viền bảng, viền ô nhập, nền card/panel, nền ô nhập phải đến từ token; không literal.
- **FR-009** Trạng thái focus phải nhìn thấy được (WCAG 2.2): viền focus ≥ 2px với tương phản ≥ 3:1 so với nền lân cận.
- **FR-010** Badge/label phải dùng **chữ trắng trên nền đậm** khi nền đậm, và **chữ đậm trên nền nhạt** khi nền nhạt — không bao giờ cả hai cùng độ sáng.
- **FR-011** Phải có script audit **tương phản** chạy offline: đọc `globals.css`, tính WCAG ratio cho từng cặp token khai báo trong một danh sách khai báo rõ ràng, fail khi có cặp < 4.5:1.
- **FR-012** Phải có script audit **token drift** chạy offline: fail khi khu vực Admin dùng token public hoặc literal trắng.
- **FR-013** Script audit token hiện có (`audit-admin-tokens.cjs`) phải mở rộng để phát hiện **hex trong biểu thức JSX ngoài chuỗi** và **màu viết tay trong `style={{}}` dạng `rgb()/hsl()`** — không chỉ hex trong chuỗi.
- **FR-014** Token mới phải có **tương phản không dưới ngưỡng** ở **cả** nền trắng **và** nền `--color-admin-surface` (nền app) — vì cùng một chip có thể nằm trên panel trắng hoặc trên nền app.
- **FR-015** Mọi màn hình Admin phải giữ nguyên hành vi hiện tại (không đổi nghiệp vụ, không đổi endpoint).
- **FR-016** Không được thêm dependency mới.
- **FR-017** Phải xoá các trang probe tạm (`apps/web/src/app/t7-probe/**`) — chúng là **file chưa commit** của phiên trước, không thuộc phạm vi sản phẩm.

### Nhóm B — Database & Webhook PayOS

- **FR-020** Phải có migration mới (số thứ tự tiếp theo sau `202606250052`) thêm vào **cả** `payment_orders` **và** `plan_subscriptions` các cột:
  - `counter_account_name text` — tên chủ tài khoản người chuyển
  - `counter_account_number text` — số tài khoản người chuyển
  - `counter_account_bank_id text` — mã ngân hàng nguồn
  - `counter_account_bank_name text` — tên ngân hàng nguồn
  - `receiver_account_number text` — số tài khoản **nhận** tiền của CareOnRoad
  - `transfer_description text` — nội dung chuyển khoản thực tế
  - `paid_at timestamptz` — thời điểm ghi nhận thanh toán (sao kê)
  - `transaction_datetime timestamptz` — thời gian giao dịch do ngân hàng cung cấp
  - `raw_webhook_payload jsonb` — payload payOS gốc đã verify
  - `payer_display_name text`, `payer_email text` (đã mask), `payer_phone_masked text`
  - `provider_reference text` — mã tham chiếu ngân hàng (`reference`)
- **FR-021** Migration phải **idempotent** (`if not exists`) và phải cập nhật biến thể `format_type`/`information_schema` đúng cho PostgreSQL của Supabase.
- **FR-022** Chỉ số tìm kiếm phải phục vụ trang danh sách: `provider_order_code`, `status`, `created_at`, `paid_at` trên cả hai bảng.
- **FR-023** `Paid_at` phải **không** thay thế `succeeded_at` — `succeeded_at` là thời điểm hệ thống ghi nhận, `paid_at`/`transaction_datetime` là thời điểm ngân hàng báo.
- **FR-024** `raw_webhook_payload` phải lưu **sau khi verify chữ ký thành công**; webhook sai chữ ký không được ghi bất kỳ trường nào.
- **FR-025** Số tài khoản nhận tiền (`receiver_account_number`) phải lấy từ **biến môi trường backend** (`PAYOS_RECEIVER_ACCOUNT_NUMBER`, tuỳ chọn `PAYOS_RECEIVER_ACCOUNT_NAME`, `PAYOS_RECEIVER_BANK_NAME`), **không** hardcode, **không** nằm trong migration.
- **FR-026** Giá trị `receiver_account_number` **không được** ghi vào audit log, outbox event, hay log server.
- **FR-027** Thông tin người mua (`payer_display_name`, `payer_email` đã mask, `payer_phone_masked`) phải được chụp tại thời điểm tạo đơn:
  - Tự mua → lấy từ actor hiện tại (`display_name`, email từ JWT claim, `phone_masked`).
  - `admin_grant` → không có email; hiển thị nhãn "Cấp tay quản trị".
- **FR-028** Email phải được **mask** trước khi lưu (`r***@gmail.com`) — cột `payer_email` KHÔNG lưu email đầy đủ; email đầy đủ vẫn nằm ở `auth.users` như backend hiện tại.
- **FR-029** `PayosClient.verifyWebhookPayload` phải trả về **đầy đủ** các trường: `counterAccountName`, `counterAccountNumber`, `counterAccountBankId`, `counterAccountBankName`, `accountNumber`, `reference`, `transactionDateTime`, `description`, và payload gốc.
- **FR-030** `PayosClient.getPaymentStatus` phải đọc `data.transactions` bằng `Object.values()` (payOS trả **object map**, không phải array) và trả về **mảng** giao dịch đã chuẩn hoá.
- **FR-031** Backend phải lưu các trường ngân hàng khi xử lý webhook **cho cả** `payment_orders` **và** `plan_subscriptions` (2 bảng dùng chung sequence order code).
- **FR-032** Việc ghi metadata **không được** thay đổi trạng thái thanh toán hiện có — logic kích hoạt gói và luồng sửa chữa giữ nguyên.
- **FR-033** Metadata đã lưu **không được** bị ghi đè bằng giá trị rỗng/null trong một lần đồng bộ sau.
- **FR-034** Giá trị rỗng từ payOS phải được chuẩn hoá thành `null` khi lưu (không lưu chuỗi rỗng) — để phân biệt "chưa có dữ liệu" với "có dữ liệu rỗng".
- **FR-035** `transactionDateTime` của payOS có định dạng `"YYYY-MM-DD HH:mm:ss"` (không có timezone) → phải quy đổi theo **Asia/Ho_Chi_Minh** rồi lưu `timestamptz`.
- **FR-036** Mọi log mới phải **sanitize**: không ghi số tài khoản, tên chủ TK, email đầy đủ, hay payload gốc.
- **FR-037** Phải có test cho: verify webhook trả đủ trường; webhook ghi metadata vào cả 2 bảng; webhook sai chữ ký ghi gì; chuẩn hoá giá trị rỗng; chuyển đổi timezone; đọc `transactions` dạng object map; đồng bộ không ghi đè dữ liệu cũ.
- **FR-038** Phải có test static xác nhận migration mới có đủ các cột và là idempotent (theo mẫu `apps/api/src/server/db/__tests__/payment-migration.test.ts`).

### Nhóm C — Endpoint đồng bộ & trang Quản lý Giao dịch

- **FR-040** Phải có `POST /api/v1/admin/payments/sync-payos`:
  - Yêu cầu `X-Idempotency-Key` + `reason` (10–500 ký tự).
  - Chỉ admin có vai trò `admin` mới gọi được.
  - Quét các đơn **đã có `provider_order_code`** và **thiếu** thông tin người chuyển, tối đa **một lô** (mặc định 50, tối đa 200).
  - Với mỗi đơn: gọi `GET /v2/payment-requests/{orderCode}`, cập nhật metadata provider trả về, **không** đổi trạng thái thanh toán.
  - Trả về báo cáo: `scanned`, `updated`, `skipped`, `failed`, và danh sách lỗi đã sanitize.
  - Phải **không** gọi provider nhiều hơn 1 lần cho cùng một `orderCode` trong một lượt.
  - Phải ghi audit (`payment.provider.sync`) + outbox đã sanitize.
- **FR-041** `sync-payos` phải **idempotent**: gọi lại với cùng idempotency key trả lại cùng response; gọi lại với key khác cũng không tạo bản ghi trùng.
- **FR-042** `sync-payos` phải **bỏ qua** đơn đã có đủ metadata người chuyển (để lần sau không gọi provider vô ích).
- **FR-043** `sync-payos` phải **nuốt lỗi provider** theo từng đơn — một đơn lỗi không được làm hỏng cả lượt; đơn lỗi được đếm vào `failed` với mã lỗi đã sanitize.
- **FR-044** Phải có `GET /api/v1/admin/payments`:
  - Trả về **hợp nhất** `payment_orders` + `plan_subscriptions`, phân biệt bằng `kind`.
  - Hỗ trợ phân trang cursor (`cursor`, `limit` ≤ 100).
  - Hỗ trợ lọc: `status`, `kind`, `plan_code`, `from`, `to`, `order_code`, `search` (orderCode / email / tên người mua).
  - Trả về `page: { limit, has_more, next_cursor }` theo envelope chuẩn.
  - Mỗi item phải có: thời gian sao kê, `orderCode`, mã tham chiếu ngân hàng, thông tin người chuyển, thông tin người mua (tên + email/SĐT đã mask), tài khoản người nhận, gói dịch vụ / mã yêu cầu, số tiền, nội dung chuyển khoản, trạng thái.
  - Phải là **read-only**, không đụng `X-Idempotency-Key`.
- **FR-045** `GET /api/v1/admin/payments` phải **redact**: không trả `raw_webhook_payload` ở cấp danh sách; chỉ trả ở endpoint chi tiết nếu có.
- **FR-046** Phải có `GET /api/v1/admin/payments/{id}` (chi tiết một giao dịch) trả đầy đủ, bao gồm `raw_webhook_payload` ở chế độ đọc.
- **FR-047** Tất cả endpoint Admin mới phải dùng **cùng** envelope lỗi chuẩn (`error_code`, `message`, `request_id`, `details`) và **cùng** cơ chế phân quyền admin hiện có (`loadActiveAdminActor`).
- **FR-048** Schema hợp đồng mới phải nằm trong `packages/api-contract/src/admin-payments.ts` (dùng chung backend + web), theo đúng mẫu `admin-service-requests.ts`.
- **FR-049** Endpoint mới phải được cover bởi `scripts/audit-admin-web-paths.cjs` (path + method) và `scripts/audit-admin-web-coverage.cjs` (wrapper có consumer).

### Nhóm D — Trang Quản lý Giao dịch trên Web Admin

- **FR-050** Trang `/admin/payments` phải có **bảng giao dịch** đọc từ `GET /api/v1/admin/payments`.
- **FR-051** Bảng phải hiển thị theo thứ tự ưu tiên đọc:
  1. **Cột 1 — Giao dịch:** thời gian sao kê, `orderCode`, mã tham chiếu ngân hàng (`reference`).
  2. **Cột 2 — Người chuyển (dòng chính):** `Tên chủ TK • Số TK • Ngân hàng`. Dòng phụ: **Tên + Email/SĐT** tài khoản CareOnRoad đã mua.
  3. **Cột 3 — Người nhận:** số tài khoản ngân hàng cá nhân liên kết payOS.
  4. **Cột 4 — Gói dịch vụ / Số tiền:** tên gói (Advance/VIP) hoặc mã yêu cầu sửa chữa, số tiền VND.
  5. **Cột 5 — Nội dung chuyển khoản + Trạng thái.**
- **FR-052** Trạng thái hiển thị bằng `StatusBadge` với tone đúng (succeeded→success, pending→warning, needs_review→warning, failed→danger, canceled→neutral).
- **FR-053** Nút **"Đồng bộ dữ liệu từ PayOS"** gọi Server Action → `POST /api/v1/admin/payments/sync-payos`, có `X-Idempotency-Key` + `reason`, và hiện **báo cáo kết quả** (đã đồng bộ / bỏ qua / lỗi).
- **FR-054** Nút đồng bộ phải có **bước xác nhận 2 bước** (theo FR-026 của spec 025) nêu rõ hậu quả: sẽ gọi payOS cho các đơn cũ.
- **FR-055** Phải có **Modal/Drawer xem chi tiết giao dịch** hiển thị đủ: mã đơn, trạng thái, số tiền, thời gian tạo/sao kê, thông tin người chuyển, thông tin người mua, tài khoản người nhận, nội dung chuyển khoản, mã tham chiếu, và `raw_webhook_payload` ở chế độ đọc.
- **FR-056** Drawer phải dùng **design token** và có **focus trap** + đóng bằng `Esc` + nút đóng rõ ràng (theo mẫu `components/admin/confirm-modal.tsx`).
- **FR-057** Bộ lọc (trạng thái, khoảng thời gian, loại giao dịch, gói) và ô tìm kiếm phải nằm trên **URL** để chia sẻ/bookmark được, và phải được giữ khi phân trang.
- **FR-058** Trang phải giữ nguyên **panel "Đơn cần soát xét"** và form resolve hiện có (không phá luồng đang chạy).
- **FR-059** Trang phải hiển thị **giới hạn backfill** một cách trung thực: nếu giao dịch cũ không có dữ liệu người chuyển vì chưa từng nhận webhook, hiển thị "Ngân hàng ẩn số TK" kèm ghi chú giải thích.
- **FR-060** Số tiền phải hiển thị theo `vi-VN` không làm tròn; thời gian theo `Asia/Ho_Chi_Minh`.
- **FR-061** Trang phải dùng `settle()` / `settleOrNotFound()` — lỗi **không** được trông giống danh sách rỗng.
- **FR-062** Mọi ô nhập, nút, badge, bảng trên trang mới phải tuân thủ Nhóm A (token + tương phản).
- **FR-063** Không được render `raw_webhook_payload` bằng `dangerouslySetInnerHTML`.

### Nhóm E — Chất lượng & an toàn

- **FR-070** Không được đưa `PAYOS_API_KEY`, `PAYOS_CHECKSUM_KEY`, `PAYOS_CLIENT_ID` ra frontend hoặc vào log.
- **FR-071** Không được ghi `receiver_account_number`, `counter_account_number`, email đầy đủ hay `raw_webhook_payload` vào audit log, outbox event, hay log server.
- **FR-072** `pnpm.cmd test` (API unit/static/route) phải pass.
- **FR-073** `pnpm.cmd run build` phải pass.
- **FR-074** `pnpm.cmd run typecheck` (API) và `pnpm.cmd --filter @careonroad/web run typecheck` phải pass.
- **FR-075** `pnpm.cmd run lint` và `pnpm.cmd run lint:web` phải pass, không warning mới.
- **FR-076** `pnpm.cmd run test:web` phải pass.
- **FR-077** `pnpm.cmd run audit:admin-tokens` phải pass (0 vấn đề).
- **FR-078** `pnpm.cmd run audit:admin-web-paths` và `node scripts/audit-admin-web-coverage.cjs` phải pass.
- **FR-079** Script audit tương phản mới và script audit token drift mới phải pass (0 vấn đề).
- **FR-080** Không được sửa `apps/mobile/**`.
- **FR-081** Migration phải được áp dụng và kiểm chứng trên Supabase hosted **test/development** trước khi bật endpoint; **không** áp dụng lên production.
- **FR-082** Phải cập nhật `apps/api/AGENTS.md` (mục "API Routes") và `AGENTS.md` gốc để mô tả endpoint mới + cột mới + trạng thái migration.

---

## Key Entities

- **Giao dịch thanh toán (Payment Order)** — một đơn sửa chữa đã tạo link payOS. Khoá: `id`. Liên hệ: `provider_order_code` (dùng chung sequence với gói), `quote_id`, `request_id`, `assignment_id`, `rider_id`.
- **Đơn đăng ký gói (Plan Subscription)** — một lượt mua gói Advance/VIP. Khoá: `id`. Liên hệ: `user_id`, `provider_order_code`.
- **Sự kiện thanh toán (Payment Event)** — bản ghi bất biến của một lần webhook/reconcile đã verify.
- **Hồ sơ người chuyển (Payer Bank Profile)** — tập trường ngân hàng người chuyển lấy từ payOS: tên chủ TK, số TK, mã/tên ngân hàng. Có thể **không đầy đủ** (payOS chỉ hỗ trợ MB/ACB/KiênlongBank).
- **Hồ sơ người mua (Payer Account)** — tên hiển thị + email **đã mask** + SĐT **đã mask** của tài khoản CareOnRoad đã mua.
- **Tài khoản nhận (Receiver Account)** — số tài khoản ngân hàng cá nhân liên kết payOS nhận tiền; đến từ cấu hình backend, **không** lưu trong migration.
- **Thẻ trạng thái màu (Status Tone Set)** — bộ 4 token cho mỗi trạng thái: nền, chữ, viền, chữ-trên-nền-đậm.

---

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% các cặp chữ/nền trong khu vực Admin đạt WCAG 2.1 AA (≥ 4.5:1 chữ thường) — kiểm chứng bằng script tương phản offline, 0 cặp FAIL.
- **SC-002**: 0 vị trí trong khu vực Admin dùng token bảng màu public hoặc literal trắng — kiểm chứng bằng script token drift, 0 vi phạm.
- **SC-003**: 0 utility màu nào bị Tailwind loại bỏ trong toàn bộ `apps/web` — kiểm chứng bằng script so sánh source ↔ CSS đã build (hiện còn 5 ở khu vực public).
- **SC-004**: 100% webhook payOS hợp lệ lưu được đủ 9 trường ngân hàng/sao kê vào đơn tương ứng — kiểm chứng bằng test tự động.
- **SC-005**: Admin tìm thấy một giao dịch bất kỳ trong ≤ 2 thao tác (lọc + tìm theo orderCode/email) mà không cần gõ UUID.
- **SC-006**: Một lượt đồng bộ trên 50 đơn cũ hoàn tất mà không làm sập trang danh sách (mỗi lỗi provider được cô lập).
- **SC-007**: 0 trường nhạy cảm (số tài khoản nhận, số tài khoản người chuyển, email đầy đủ, payload thô) xuất hiện trong audit log, outbox event hay log server.
- **SC-008**: 0 lỗi `MISSING_ROUTE` / `METHOD_NOT_ALLOWED` trong audit path/method sau khi thêm endpoint mới.
- **SC-009**: Admin đọc được tên, số tài khoản và ngân hàng người chuyển cho **mọi** giao dịch đã nhận webhook kể từ khi tính năng này ra đời (100%), và giao dịch cũ chưa có webhook được ghi rõ là "Ngân hàng ẩn số TK" thay vì hiển thị sai.
- **SC-010**: Toàn bộ gate hiện có vẫn xanh: audit tokens, audit web paths, audit web coverage, test, typecheck, lint, build.

---

## Assumptions

- **A-01**: payOS là nhà cung cấp thanh toán duy nhất (`payment_provider` enum chỉ có `payos`).
- **A-02**: `provider_order_code` đã tồn tại và đủ làm khoá tra cứu ngược về payOS (`GET /v2/payment-requests/{orderCode}`) — không cần thêm `paymentLinkId`.
- **A-03**: payOS **không** trả `counterAccount*` trong response của `GET /v2/payment-requests/{id}` → backfill **không thể** khôi phục dữ liệu người chuyển cho giao dịch cũ chưa từng nhận webhook. Giới hạn này được chấp nhận và phải hiển thị trung thực.
- **A-04**: `transactions` của payOS là **object map** (`{"0": {...}}`), không phải array — chuẩn hoá bằng `Object.values()`.
- **A-05**: Email người mua lấy từ **JWT claim `email`** lúc tạo đơn (backend đã verify JWT qua Supabase JWKS), mask trước khi lưu.
- **A-06**: Admin console là bề mặt nội bộ → dữ liệu người chuyển hiển thị cho admin là chấp nhận được, nhưng **không** được ghi vào log/audit.
- **A-07**: Tài khoản nhận tiền là **một** tài khoản cố định của merchant payOS, cấu hình qua biến môi trường.
- **A-08**: `apps/web` tiếp tục dùng Next.js App Router + React 19 + Tailwind v4; **không** đổi stack.
- **A-09**: `plan_subscriptions` không có check `description` như `payment_orders` → migration mới không được thêm/sửa check cũ.
- **A-10**: Cursor pagination là **forward-only** (cursor backend không đảo được) — trang danh sách giao dịch dùng cùng cơ chế `CursorPagination` hiện có.
- **A-11**: Trang `/admin/payments` hiện tại chỉ đọc hàng đợi `payments-needs-review` — sẽ **giữ nguyên** panel đó và **thêm** bảng giao dịch.
- **A-12**: Không triển khai dark mode (đã ngoài phạm vi từ spec 025, và có unit test khẳng định).

---

## Traceability

| Requirement | Nguồn / bằng chứng |
|---|---|
| FR-001, FR-014 | Script tương phản WCAG (12 cặp FAIL) — đo trên `globals.css` |
| FR-002, FR-006, FR-007 | `apps/web/src/lib/admin/tokens.ts`, `apps/web/src/lib/admin/__tests__/token-values.test.ts` |
| FR-003, FR-004 | Script token drift: 39 chỗ token public + 58 chỗ literal trắng |
| FR-005 | Tailwind v4 **im lặng** bỏ class không có trong `@theme inline` — kiểm chứng 5 class rơi ở khu vực public |
| FR-011, FR-012, FR-013 | `scripts/audit-admin-tokens.cjs` (hiện có) + 2 script mới |
| FR-017 | `apps/web/src/app/t7-probe/**` — file chưa commit của phiên trước |
| FR-020…FR-024 | `supabase/migrations/202606250020_payments.sql`, `202606250049_plan_subscriptions.sql` — đã đọc, thiếu toàn bộ trường |
| FR-025, FR-026 | `PAYOS_*` env hiện có trong `apps/api/src/features/payments/payos.client.ts` |
| FR-027, FR-028 | `supabase/migrations/202606250047_user_profile_extended.sql` (`phone`, `phone_masked`), `apps/api/src/features/admin/admin-user-management.service.ts:709-710` |
| FR-029, FR-030 | `apps/api/src/features/payments/payos.client.ts:107-142` (verify), `:242-256` (toProviderStatus) |
| FR-031…FR-034 | `apps/api/src/features/payments/payment.service.ts:607-719` (`applyVerifiedProviderEvent`), `apps/api/src/features/subscriptions/subscription.service.ts:646-810` |
| FR-035 | Tài liệu payOS: `transactionDateTime` = `"2023-02-04 18:25:00"` (không timezone) |
| FR-040…FR-043 | `apps/api/app/api/v1/admin/payments/**` — hiện chỉ có `orders/[paymentOrderId]/resolve` |
| FR-044…FR-046 | `packages/api-contract/src/admin-payments.ts` (hiện chỉ có schema resolve); envelope `packages/api-contract/src/common.ts` (`cursorPageSchema`) |
| FR-050…FR-062 | `apps/web/src/app/admin/(protected)/payments/page.tsx`, `apps/web/src/components/admin/data-table.tsx`, `confirm-modal.tsx` |
| FR-070, FR-071 | `apps/api/src/lib/server-logger.ts` (sanitizer) |
| A-03, A-04 | Tài liệu payOS: `GET /v2/payment-requests/{id}` trả `data.transactions` dạng object map, **không** có `counterAccount*`; `counterAccount*` chỉ hỗ trợ MB/ACB/KiênlongBank |
