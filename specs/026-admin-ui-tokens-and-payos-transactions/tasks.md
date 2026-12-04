# Tasks: Admin UI Token Recovery & PayOS Transaction Management

**Feature**: `specs/026-admin-ui-tokens-and-payos-transactions`
**Status**: Ticket 1 ✅ · Ticket 2 ✅ (trừ T2-044 — áp migration hosted) · Ticket 3 ✅ (trừ T3-036 — kiểm thử tay)

**Các ticket độc lập (có thể làm song song hoặc tuần tự):**

| Ticket | Phạm vi | Rủi ro |
|---|---|---|
| **Ticket 1** | Sửa lỗi mất màu / tương phản / token drift trên Web Admin | Thấp — thuần refactor token + script audit |
| **Ticket 2** | Migration + Backend PayOS (webhook + sync) | Trung bình — chạm schema & logic tài chính |
| **Ticket 3** | Giao diện Quản lý Giao dịch trên Web Admin | Thấp-Trung bình — phụ thuộc Ticket 2 |

> ⚠️ **Ràng buộc bất biến**: Ticket nào cũng **không** được sửa `apps/mobile/**`.

---

## Ticket 1 — Khôi phục UI & màu sắc Web Admin

**Mục tiêu**: Mọi màn hình Admin đọc được rõ ràng, 100% dùng design token hợp lệ, không còn class bị Tailwind loại bỏ.

**Phụ thuộc**: Không.
**Chặn**: Không chặn ticket nào.

### Nhóm 1.1 — Hạ tầng audit (Làm trước, để đo được)

- [ ] **T1-001** Thêm `scripts/audit-admin-contrast.cjs` — đọc `apps/web/src/app/globals.css`, parse tất cả biến `:root`, tính WCAG 2.1 contrast ratio cho **từng cặp token khai báo trong bảng cặp** (mảng `CONTRAST_PAIRS` ở đầu file, dễ mở rộng), in bảng `ratio` + `PASS/FAIL`, exit code 1 nếu có cặp < 4.5:1.
- [ ] **T1-002** Thêm `scripts/audit-admin-token-drift.cjs` — quét `apps/web/src/components/admin/**` + `apps/web/src/app/admin/**`, fail khi:
  - dùng token public (`--color-ink`, `--color-ink-muted`, `--color-ink-subtle`, `--color-surface*`, `--color-border*`) hoặc utility tương ứng (`text-ink`, `bg-surface`, `border-border-soft`, …) trong khu vực admin;
  - dùng literal `#fff` / `#ffffff` / `bg-white` / `text-white` / `bg-[#fff]`;
  - dùng token không khai báo trong `globals.css` (undefined token).
- [ ] **T1-003** Thêm `scripts/audit-web-dropped-utilities.cjs` — so sánh class màu dùng trong source với CSS đã build (`.next/static/css/*.css`), fail khi có utility bị Tailwind v4 im lặng loại bỏ. Hiện phát hiện 5: `bg-brand-primary`, `bg-brand-primary/30`, `shadow-figma`, `divide-y`, `divide-border-soft`.
- [ ] **T1-004** Mở rộng `scripts/audit-admin-tokens.cjs`: phát hiện hex trong biểu thức JSX (ngoài chuỗi) và màu viết tay dạng `rgb()/hsl()` trong `style={{}}`.
- [ ] **T1-005** Thêm lệnh pnpm cho 3 script mới trong `package.json` (`audit:admin-contrast`, `audit:admin-token-drift`, `audit:web-utilities`) và ghi vào `scripts/` docs hiện có.
- [ ] **T1-006** Chạy 3 script mới → **ghi lại số liệu baseline** (12 cặp FAIL tương phản, 99 vi phạm drift, 5 utility rơi) vào đầu file script dưới dạng comment.

### Nhóm 1.2 — Token mới (không đổi giá trị token cũ)

- [ ] **T1-010** Trong `apps/web/src/app/globals.css` (`:root`) **thêm** (không sửa) các token:
  - Bộ trạng thái mỗi tone gồm 4 token: `{tone}-bg`, `{tone}-fg`, `{tone}-border`, `{tone}-on-solid`
    - tone: `success`, `warning`, `danger`, `info`, `neutral`
    - Giá trị phải được chọn để đạt ≥ 4.5:1 trên **cả** nền trắng **và** `--color-admin-surface`.
  - `--color-on-ink` (chữ trên nền đậm, dùng cho avatar admin + badge nền đậm).
  - `--color-admin-ink-disabled` (token disabled hợp lệ thay cho `ink-disabled`).
  - Token focus: `--color-focus-ring` (≥ 3:1 so với nền).
- [ ] **T1-011** Thêm **bridge `@theme inline`** cho **toàn bộ** token mới trong `globals.css` (thiếu bridge ⇒ class Tailwind không sinh ra).
- [ ] **T1-012** Thêm token mới vào `apps/web/src/lib/admin/tokens.ts` (`ADMIN_TOKEN_VARS`) — và map các hex cũ tương ứng sang token mới để `audit-admin-tokens.cjs` vẫn pass.
- [ ] **T1-013** Cập nhật/thêm unit test trong `apps/web/src/lib/admin/__tests__/token-values.test.ts`: khẳng định **giá trị token cũ không đổi** và token mới có giá trị hợp lệ.
- [ ] **T1-014** Bridge các token đang thiếu ở khu vực public: `--color-brand-primary`, `--shadow-figma`, `divide-*` — để 5 utility rơi kia được sinh lại.

### Nhóm 1.3 — Sửa component theo token

- [ ] **T1-020** `apps/web/src/components/admin/status-badge.tsx` — dùng cặp token trạng thái chuyên biệt; bỏ `info-strong` trên `info-tint-strong` (4.11) và `success/warning/danger` trên tint (4.67/4.86/5.70 → nâng lên ≥ 4.5 cho chữ thường).
- [ ] **T1-021** `apps/web/src/components/admin/metrics-bento.tsx` — `toneStyles` dùng `{tone}-fg` thay vì `{tone}-border`; xử lý cả chip nền nhạt (2.80–4.21) và chip nền đậm.
- [ ] **T1-022** `apps/web/src/components/admin/needs-attention.tsx` (hoặc component tương ứng) — chip success 2.93 / warning 2.85 → dùng token mới.
- [ ] **T1-023** `apps/web/src/components/admin/admin-nav.tsx` — `DrawerBrand` nhãn "Trung tâm Điều hành" (danger 2.91) → token chữ thoáng/tương phản đạt chuẩn.
- [ ] **T1-024** `apps/web/src/components/admin/admin-layout.tsx` — avatar chữ trắng trên nền đậm (3.37) → dùng `--color-on-ink` + nền đậm đủ tương phản.
- [ ] **T1-025** `apps/web/src/components/admin/data-table.tsx` — tiêu đề cột, viền bảng, nền zebra/hover dùng token admin; bỏ literal trắng.
- [ ] **T1-026** `apps/web/src/components/admin/confirm-modal.tsx` + `command-form.tsx` + `data-table-toolbar`/input — viền input, nền input, nút, focus ring dùng token.
- [ ] **T1-027** Quét toàn bộ `apps/web/src/components/admin/**` còn lại → thay literal trắng & token public bằng token admin.
- [ ] **T1-028** Quét toàn bộ `apps/web/src/app/admin/**` → thay literal trắng & token public bằng token admin.
- [ ] **T1-029** Focus ring toàn cục: đảm bảo mọi focusable element có viền focus ≥ 2px, tương phản ≥ 3:1.
- [ ] **T1-030** Xoá `apps/web/src/app/t7-probe/**` (file chưa commit của phiên trước).

### Nhóm 1.4 — Xác minh Ticket 1

- [ ] **T1-040** `pnpm.cmd run audit:admin-tokens` → 0 vấn đề.
- [ ] **T1-041** `pnpm.cmd run audit:admin-contrast` → 0 cặp FAIL.
- [ ] **T1-042** `pnpm.cmd run audit:admin-token-drift` → 0 vi phạm.
- [ ] **T1-043** `pnpm.cmd run audit:web-utilities` → 0 utility rơi.
- [ ] **T1-044** `pnpm.cmd run test:web` → pass.
- [ ] **T1-045** `pnpm.cmd --filter @careonroad/web run typecheck` → pass.
- [ ] **T1-046** `pnpm.cmd run lint:web` → pass, không warning mới.
- [ ] **T1-047** `pnpm.cmd run build` → pass.
- [ ] **T1-048** Duyệt thủ công 14 tab admin: xác nhận không còn chữ trùng nền, viền bảng thấy rõ, badge phân biệt được.

---

## Ticket 2 — Migration & Backend PayOS

**Mục tiêu**: Lưu đầy đủ thông tin ngân hàng người chuyển / người nhận / nội dung chuyển khoản / thời gian sao kê / payload thô; cung cấp endpoint đồng bộ ngược và endpoint danh sách + chi tiết.

**Phụ thuộc**: Không (độc lập với Ticket 1).
**Chặn**: Ticket 3.

### Nhóm 2.1 — Migration

- [x] **T2-001** Tạo `supabase/migrations/202606250053_payos_transaction_metadata.sql`:
  - `ALTER TABLE payment_orders ADD COLUMN IF NOT EXISTS ...` cho 12 cột (FR-020).
  - `ALTER TABLE plan_subscriptions ADD COLUMN IF NOT EXISTS ...` cho 12 cột tương ứng.
  - `ALTER TABLE payment_events ADD COLUMN IF NOT EXISTS raw_webhook_payload jsonb`.
  - `ALTER TABLE plan_subscription_events ADD COLUMN IF NOT EXISTS raw_webhook_payload jsonb`.
  - **Idempotent** (`if not exists`), tương thích `information_schema` của PostgreSQL Supabase.
- [x] **T2-002** Thêm chỉ mục: `payment_orders(provider_order_code)`, `payment_orders(status, created_at desc)`, `payment_orders(paid_at desc)`, `plan_subscriptions(provider_order_code)`, `plan_subscriptions(status, created_at desc)`, `plan_subscriptions(paid_at desc)` — dùng `CREATE INDEX IF NOT EXISTS`.
- [x] **T2-003** Comment `COMMENT ON COLUMN` cho từng cột mới (tài liệu hóa nguồn: webhook payOS vs sync).
- [x] **T2-004** Test static kiểm tra migration: đủ cột, đủ `IF NOT EXISTS`, đúng tên bảng/cột (theo mẫu `apps/api/src/server/db/__tests__/payment-migration.test.ts`).

### Nhóm 2.2 — Client payOS

- [x] **T2-010** `apps/api/src/features/payments/payos.client.ts`:
  - `verifyWebhookPayload` trả về thêm: `counterAccountName`, `counterAccountNumber`, `counterAccountBankId`, `counterAccountBankName`, `accountNumber`, `transactionDateTime`, `reference`, `description`, `rawPayload` (FR-029).
  - Chuẩn hoá chuỗi rỗng → `null` (FR-034).
  - Parse `transactionDateTime` (`"YYYY-MM-DD HH:mm:ss"`, không timezone) theo `Asia/Ho_Chi_Minh` → `timestamptz` (FR-035).
- [x] **T2-011** `getPaymentStatus` đọc `data.transactions` bằng `Object.values()` (payOS trả **object map**, không phải array) và trả về mảng giao dịch chuẩn hoá (FR-030).
- [x] **T2-012** Thêm `getPaymentRequestDetail` nếu cần truyền `orderCode` (payOS nhận cả `id` lẫn `orderCode`).
- [x] **T2-013** Bổ sung biến môi trường `PAYOS_RECEIVER_ACCOUNT_NUMBER`, `PAYOS_RECEIVER_ACCOUNT_NAME` (tuỳ chọn), `PAYOS_RECEIVER_BANK_NAME` (tuỳ chọn) vào `.env.example` + đọc trong client (FR-025).
- [x] **T2-014** Test: verify webhook trả đủ trường; chuẩn hoá rỗng; parse timezone; đọc `transactions` dạng object map; `transactions` rỗng `{}` không lỗi.

### Nhóm 2.3 — Ghi metadata vào DB

- [x] **T2-020** `apps/api/src/features/payments/payment.service.ts` — `applyVerifiedProviderEvent`: lưu metadata ngân hàng vào `payment_orders` + `raw_webhook_payload`; **không** đổi logic trạng thái (FR-031, FR-032).
- [x] **T2-021** `apps/api/src/features/subscriptions/subscription.service.ts` — tương tự cho `plan_subscriptions` (dùng chung sequence order code ⇒ webhook giao dịch gói cũng phải ghi được).
- [x] **T2-022** Repository layer: thêm cột mới vào interface `PaymentOrder` / `PlanSubscription` + Postgres adapter + in-memory testing adapter (`src/server/repositories/testing/**`).
- [x] **T2-023** Quy tắc **không ghi đè bằng rỗng**: metadata đã có không bị xoá/null bởi lần sync sau (FR-033).
- [x] **T2-024** Chụp thông tin người mua tại thời điểm tạo đơn: `payer_display_name`, `payer_email` (**đã mask**), `payer_phone_masked`; `admin_grant` → không có email (FR-027, FR-028).
- [x] **T2-025** Ghi `receiver_account_number` từ env, **không** ghi vào audit/outbox/log (FR-026, FR-071).
- [x] **T2-026** Test: webhook hợp lệ ghi đủ 9 trường vào cả 2 bảng; webhook sai chữ ký ghi gì; giá trị rỗng → `null`; đồng bộ không ghi đè dữ liệu cũ.

### Nhóm 2.4 — Endpoint Admin

- [x] **T2-030** `POST /api/v1/admin/payments/sync-payos`:
  - `X-Idempotency-Key` + `reason` (10–500 ký tự), admin-only.
  - Quét đơn có `provider_order_code` và thiếu metadata người chuyển, giới hạn lô (mặc định 50, tối đa 200).
  - Gọi `GET /v2/payment-requests/{orderCode}` **một lần** mỗi đơn; lỗi provider cô lập theo từng đơn.
  - **Không** đổi trạng thái thanh toán.
  - Trả `{ scanned, updated, skipped, failed, errors[] }` (đã sanitize).
  - Audit `payment.provider.sync` + outbox đã sanitize.
- [x] **T2-031** Idempotency của `sync-payos`: cùng key → cùng response; key khác → không tạo bản ghi trùng.
- [x] **T2-032** `GET /api/v1/admin/payments` — hợp nhất `payment_orders` + `plan_subscriptions`, `kind` phân biệt; lọc `status`, `kind`, `plan_code`, `from`, `to`, `order_code`, `search`; phân trang cursor `cursor` + `limit` (≤ 100); envelope `page: { limit, has_more, next_cursor }` (FR-044).
- [x] **T2-033** `GET /api/v1/admin/payments/{id}` — chi tiết đầy đủ, gồm `raw_webhook_payload` ở chế độ đọc (FR-046).
- [x] **T2-034** Redaction: danh sách **không** trả `raw_webhook_payload` (FR-045); dùng cơ chế redact hiện có của `src/features/admin`.
- [x] **T2-035** Dùng **chung** envelope lỗi chuẩn + `loadActiveAdminActor` (FR-047).
- [x] **T2-036** `packages/api-contract/src/admin-payments.ts` — thêm `adminPaymentListQuerySchema`, `adminPaymentListResponseSchema`, `adminPaymentDetailResponseSchema`, `adminPaymentSyncResponseSchema`, `adminPaymentSyncRequestSchema` (FR-048).
- [x] **T2-037** Test route: auth (không phải admin → 403), thiếu idempotency key → 400, thiếu reason → 400, danh sách phân trang + lọc, sync với provider giả lập (không gọi network thật).

### Nhóm 2.5 — Xác minh Ticket 2

- [x] **T2-040** `pnpm.cmd test` → pass.
- [x] **T2-041** `pnpm.cmd run typecheck` → pass.
- [x] **T2-042** `pnpm.cmd run lint` → pass.
- [x] **T2-043** `pnpm.cmd run build:api` → pass.
- [ ] **T2-044** Áp migration trên Supabase hosted **test/dev**: `npx.cmd supabase migration list` → `npx.cmd supabase db push --dry-run` → `npx.cmd supabase db push` → xác minh cột tồn tại (FR-081). **Không** áp lên production.
- [x] **T2-045** Cập nhật `apps/api/AGENTS.md` + `AGENTS.md` gốc: endpoint mới, cột mới, trạng thái migration (FR-082).

---

## Ticket 3 — Giao diện Quản lý Giao dịch trên Web Admin

**Mục tiêu**: Trang `/admin/payments` hiển thị toàn bộ giao dịch với thông tin đối soát đầy đủ, có tìm kiếm/lọc, nút đồng bộ payOS và drawer chi tiết.

**Phụ thuộc**: Ticket 2 (cần endpoint). Có thể làm **song song** với Ticket 2 nếu chốt hợp đồng schema trước.
**Chặn**: Không.

### Nhóm 3.1 — Tầng API web

- [x] **T3-001** `apps/web/src/lib/api/admin.ts` — thêm read wrapper: `listAdminPayments`, `getAdminPaymentDetail` (theo mẫu 50 wrapper hiện có).
- [x] **T3-002** `apps/web/src/lib/api/admin-commands.ts` — thêm mutation wrapper: `syncAdminPayosPayments` (gửi `X-Idempotency-Key` + `reason` qua runner chung).
- [x] **T3-003** `apps/web/src/lib/api/admin-command-runner.ts` — dùng runner chung (đã gửi idempotency key + validate contract + map lỗi tiếng Việt); chỉ bổ sung message riêng cho lỗi payOS nếu cần.
- [x] **T3-004** Cập nhật `apps/web/src/lib/admin/service-types.ts` (nếu có option trạng thái thanh toán) — **dùng enum từ `@careonroad/api-contract`**, không hardcode.
- [x] **T3-005** Xác minh `pnpm.cmd run audit:admin-web-paths` → 0 `MISSING_ROUTE` / `METHOD_NOT_ALLOWED`.
- [x] **T3-006** Xác minh `node scripts/audit-admin-web-coverage.cjs` → 0 vấn đề (wrapper có consumer; Server Action được render).

### Nhóm 3.2 — Thành phần hiển thị

- [x] **T3-010** Component `admin/payment-transactions-table.tsx` (mới) — bảng giao dịch theo thứ tự cột FR-051:
  1. **Giao dịch:** thời gian sao kê, `orderCode`, mã tham chiếu ngân hàng.
  2. **Người chuyển:** dòng chính `Tên chủ TK • Số TK • Ngân hàng`; dòng phụ **Tên + Email/SĐT** tài khoản CareOnRoad.
  3. **Người nhận:** số tài khoản ngân hàng cá nhân liên kết payOS.
  4. **Gói dịch vụ / Số tiền:** tên gói (Advance/VIP) hoặc mã yêu cầu sửa chữa + số tiền VND.
  5. **Nội dung chuyển khoản + Trạng thái.**
- [x] **T3-011** Nhánh hiển thị "Người chuyển":
  - có đủ dữ liệu → `Tên chủ TK • Số TK • Ngân hàng`;
  - `counterAccountNumber` rỗng → nhãn **"Ngân hàng ẩn số TK"** + phần thông tin còn có;
  - chưa thanh toán → **"Chờ thanh toán"**.
- [x] **T3-012** Component `admin/payment-transaction-drawer.tsx` (mới) — Modal/Drawer chi tiết: mã đơn, trạng thái, số tiền, thời gian tạo/sao kê, người chuyển, người mua, tài khoản nhận, nội dung chuyển khoản, mã tham chiếu, `raw_webhook_payload` ở chế độ đọc (FR-055, FR-063).
- [x] **T3-013** Drawer dùng design token, có focus trap, đóng bằng `Esc` + nút đóng rõ ràng (theo mẫu `confirm-modal.tsx`) (FR-056).
- [x] **T3-014** Bộ lọc + ô tìm kiếm: trạng thái, khoảng thời gian, loại giao dịch, gói; lưu trên **URL** (searchParams) và giữ khi phân trang (FR-057).
- [x] **T3-015** Phân trang cursor dùng component `CursorPagination` hiện có.
- [x] **T3-016** Số tiền format `vi-VN` không làm tròn; thời gian theo `Asia/Ho_Chi_Minh` (FR-060).
- [x] **T3-017** Trạng thái dùng `StatusBadge` với tone đúng (FR-052).

### Nhóm 3.3 — Trang `/admin/payments`

- [x] **T3-020** `apps/web/src/app/admin/(protected)/payments/page.tsx`:
  - Thêm bảng giao dịch (đọc `GET /api/v1/admin/payments`).
  - **Giữ nguyên** panel "Đơn cần soát xét" + form resolve (FR-058).
  - Dùng `settle()` / `settleOrNotFound()` — lỗi **không** trông giống danh sách rỗng (FR-061).
- [x] **T3-021** Nút **"Đồng bộ dữ liệu từ PayOS"** → Server Action → `POST /api/v1/admin/payments/sync-payos`; có **bước xác nhận 2 bước** nêu rõ hậu quả (gọi payOS cho đơn cũ) (FR-053, FR-054).
- [x] **T3-022** Hiển thị **báo cáo kết quả** đồng bộ: đã đồng bộ / bỏ qua / lỗi (danh sách lỗi đã sanitize) (FR-053).
- [x] **T3-023** Hiển thị **giới hạn backfill** một cách trung thực: giao dịch cũ chưa từng nhận webhook → ghi chú "Ngân hàng ẩn số TK — dữ liệu chỉ có từ thời điểm nhận webhook" (FR-059).
- [x] **T3-024** Mọi ô nhập / nút / badge / bảng của trang mới tuân thủ Ticket 1 (token + tương phản) (FR-062).
- [x] **T3-025** Sidebar/nav **không** đổi (tái sử dụng tab "Thanh toán" hiện có) — không phá 14-tab nav.

### Nhóm 3.4 — Xác minh Ticket 3

- [x] **T3-030** `pnpm.cmd run test:web` → pass (thêm test cho logic hiển thị người chuyển).
- [x] **T3-031** `pnpm.cmd --filter @careonroad/web run typecheck` → pass.
- [x] **T3-032** `pnpm.cmd run lint:web` → pass.
- [x] **T3-033** `pnpm.cmd run build` → pass.
- [x] **T3-034** `pnpm.cmd run audit:admin-web-paths` + `node scripts/audit-admin-web-coverage.cjs` → 0 vấn đề.
- [x] **T3-035** `pnpm.cmd run audit:admin-tokens` + `audit:admin-contrast` + `audit:admin-token-drift` → 0 vấn đề.
- [ ] **T3-036** Kiểm thử tay: lọc, tìm kiếm, phân trang, đồng bộ, mở drawer, xử lý lỗi provider.

### Nhóm 3.5 — Sửa sau code review (Ticket 3)

Kết quả `/code-review` (Standards + Spec) trên diff Ticket 3 đã bắt được 4 lỗi
thật. Tất cả đã được sửa và có test bảo vệ:

- [x] **T3-040** **Hai danh sách trên cùng một trang dùng chung `cursor`** — bảng
  giao dịch và hàng đợi "Đơn cần soát xét" cùng đọc `?cursor=`, nên phân trang
  bảng này làm hỏng phân trang bảng kia (mỗi bảng nhảy sang một trang không
  liên quan, vẫn HTTP 200). Sửa: `buildCursorHref` nhận thêm tham số
  `cursorParam`; trang `/admin/payments` dùng `cursor` cho bảng giao dịch và
  `review_cursor` cho hàng đợi. Test: `build-cursor-href.test.ts`.
- [x] **T3-041** **Bộ lọc "đến ngày" mất một ngày** — `<input type="date">` cho ra
  `YYYY-MM-DD`, backend đọc thành `00:00:00Z`, nên mọi giao dịch tạo trong ngày
  đó đều bị loại. Sửa: `paymentDateRange` chuyển `YYYY-MM-DD` thành khoảng
  `[00:00, 23:59:59.999]` theo `Asia/Ho_Chi_Minh` trước khi gửi lên API.
  Test: `payment-transactions.test.ts`.
- [x] **T3-042** **`role="button"` trên `<tr>` phá ngữ nghĩa bảng** — dòng bảng
  không còn là hàng cho trình đọc màn hình, và nút con mắt ở cột "Người nhận"
  có thể bị kích hoạt ngoài ý muốn. Sửa: `<tr>` trở lại là hàng bảng thuần; mã
  đơn ở cột 1 là một `<button>` thật (bấm chuột / Tab / Enter đều được).
  Test: `payment-transactions-table.test.tsx`.
- [x] **T3-043** **Đơn đã chết bị gọi nhầm là "Ngân hàng ẩn số TK"** — đơn
  huỷ/hết hạn/thất bại chưa bao giờ có giao dịch chuyển khoản, nên nhãn đó là
  lời nói dối. Sửa: thêm nhánh `none` → "Không có giao dịch chuyển khoản".
- [x] **T3-044** Bộ lọc `order_code` (FR-044) chưa có ô nhập → thêm ô "Mã đơn
  payOS"; chỉ gửi lên API khi là chữ số thuần.
- [x] **T3-045** `aria-labelledby` của drawer dùng id cứng → dùng `useId()`.

---

- ❌ Dark mode.
- ❌ Sửa `apps/mobile/**`.
- ❌ Refund / settlement / payout / invoice / lưu thẻ.
- ❌ Giao diện thanh toán phía rider (mobile/web).
- ❌ Thanh toán tiền mặt / nhiều ngân hàng / nhiều merchant payOS.
- ❌ Tự động khớp giao dịch ngân hàng qua API ngân hàng (ngoài phạm vi payOS).
- ❌ Đọc trực tiếp `auth.users` từ backend để lấy email đầy đủ.
- ❌ Thay đổi state machine thanh toán / kích hoạt gói.
- ❌ Deploy, seed production, commit/push.
