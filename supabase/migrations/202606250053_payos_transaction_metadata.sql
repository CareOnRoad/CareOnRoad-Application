-- PayOS transaction metadata (bank / payer / reconciliation fields).
--
-- Feature 026 — Ticket 2: "Quản lý Giao dịch thanh toán" trên Web Admin.
--
-- WHY THIS MIGRATION EXISTS
--
-- Backend đã lưu `provider_order_code` và `provider_payment_link_id`, nhưng chưa
-- lưu BẤT KỲ trường ngân hàng nào. `PayosClient.verifyWebhookPayload` chỉ đọc
-- `orderCode/amount/currency/code/reference/paymentLinkId` → mất sạch thông tin
-- người chuyển. Admin không thể đối soát "tiền đã vào tài khoản, do ai trả".
--
-- Nguồn dữ liệu:
--   - `counter_account_*` / `account_number` / `transaction_datetime` /
--     `reference` / `description` : CHỈ có trong webhook payOS đã verify.
--   - `payer_*` : chụp tại thời điểm tạo đơn từ actor hiện tại
--     (display_name, email đã MASK từ JWT claim, phone_masked).
--   - `receiver_account_number` : KHÔNG lưu ở đây. Nó đến từ biến môi
--     trường backend `PAYOS_RECEIVER_ACCOUNT_NUMBER` (FR-025) vì payOS không
--     trả nó trong bất kỳ response nào. Cột này chỉ giữ BẢN SAO chụp tại thời
--     điểm webhook (có thể null) — nguồn sự thật vẫn là env.
--
-- IDEMPOTENCY
--
-- Mọi câu `ALTER TABLE ... ADD COLUMN` dùng `IF NOT EXISTS` và mọi index dùng
-- `CREATE INDEX IF NOT EXISTS`, nên migration này chạy lại được an toàn (chỉ
-- cần cho một lượt `db push` bị gián đoạn).
--
-- RUNTIME CONSTRAINT
--
-- `payment_orders.description` có check `^[A-Z0-9]{3,12}$` còn
-- `plan_subscriptions` thì không có. Migration này KHÔNG siết/nới check cũ.

-- ---------------------------------------------------------------------------
-- payment_orders — thanh toán sửa chữa
-- ---------------------------------------------------------------------------

alter table payment_orders
  add column if not exists counter_account_name text,
  add column if not exists counter_account_number text,
  add column if not exists counter_account_bank_id text,
  add column if not exists counter_account_bank_name text,
  add column if not exists receiver_account_number text,
  add column if not exists transfer_description text,
  add column if not exists provider_reference text,
  add column if not exists paid_at timestamptz,
  add column if not exists transaction_datetime timestamptz,
  add column if not exists raw_webhook_payload jsonb,
  add column if not exists payer_display_name text,
  add column if not exists payer_email text,
  add column if not exists payer_phone_masked text;

comment on column payment_orders.counter_account_name is
  'Tên chủ tài khoản người chuyển — nguồn: webhook payOS đã verify (chỉ MB/ACB/KiênlongBank trả được).';
comment on column payment_orders.counter_account_number is
  'Số tài khoản người chuyển — nguồn: webhook payOS đã verify. Rỗng => null (xem FR-034).';
comment on column payment_orders.counter_account_bank_id is
  'Mã ngân hàng nguồn của người chuyển — nguồn: webhook payOS đã verify.';
comment on column payment_orders.counter_account_bank_name is
  'Tên ngân hàng nguồn của người chuyển — nguồn: webhook payOS đã verify.';
comment on column payment_orders.receiver_account_number is
  'Bản chụp số TK nhận tiền lúc webhook về — nguồn chuẩn là env PAYOS_RECEIVER_ACCOUNT_NUMBER.';
comment on column payment_orders.transfer_description is
  'Nội dung chuyển khoản thực tế — nguồn: webhook payOS đã verify.';
comment on column payment_orders.provider_reference is
  'Mã tham chiếu ngân hàng (payOS `reference`) — nguồn: webhook payOS đã verify.';
comment on column payment_orders.paid_at is
  'Thời điểm hệ thống ghi nhận thanh toán từ webhook. KHÔNG thay thế succeeded_at.';
comment on column payment_orders.transaction_datetime is
  'Thời gian giao dịch do ngân hàng báo (payOS transactionDateTime, quy đổi Asia/Ho_Chi_Minh).';
comment on column payment_orders.raw_webhook_payload is
  'Payload payOS gốc đã verify chữ ký. Chỉ đọc ở endpoint chi tiết; không ghi vào audit/outbox/log.';
comment on column payment_orders.payer_display_name is
  'Tên hiển thị của người mua, chụp tại thời điểm tạo đơn.';
comment on column payment_orders.payer_email is
  'Email người mua ĐÃ MASK (vd r***@gmail.com), chụp tại thời điểm tạo đơn. Không lưu email đầy đủ.';
comment on column payment_orders.payer_phone_masked is
  'Số điện thoại người mua đã mask (dạng phone_masked), chụp tại thời điểm tạo đơn.';

-- ---------------------------------------------------------------------------
-- plan_subscriptions — mua gói dịch vụ
-- ---------------------------------------------------------------------------

alter table plan_subscriptions
  add column if not exists counter_account_name text,
  add column if not exists counter_account_number text,
  add column if not exists counter_account_bank_id text,
  add column if not exists counter_account_bank_name text,
  add column if not exists receiver_account_number text,
  add column if not exists transfer_description text,
  add column if not exists provider_reference text,
  add column if not exists paid_at timestamptz,
  add column if not exists transaction_datetime timestamptz,
  add column if not exists raw_webhook_payload jsonb,
  add column if not exists payer_display_name text,
  add column if not exists payer_email text,
  add column if not exists payer_phone_masked text;

comment on column plan_subscriptions.counter_account_name is
  'Tên chủ tài khoản người chuyển — nguồn: webhook payOS đã verify.';
comment on column plan_subscriptions.counter_account_number is
  'Số tài khoản người chuyển — nguồn: webhook payOS đã verify. Rỗng => null.';
comment on column plan_subscriptions.counter_account_bank_id is
  'Mã ngân hàng nguồn của người chuyển — nguồn: webhook payOS đã verify.';
comment on column plan_subscriptions.counter_account_bank_name is
  'Tên ngân hàng nguồn của người chuyển — nguồn: webhook payOS đã verify.';
comment on column plan_subscriptions.receiver_account_number is
  'Bản chụp số TK nhận tiền lúc webhook về — nguồn chuẩn là env PAYOS_RECEIVER_ACCOUNT_NUMBER.';
comment on column plan_subscriptions.transfer_description is
  'Nội dung chuyển khoản thực tế — nguồn: webhook payOS đã verify.';
comment on column plan_subscriptions.provider_reference is
  'Mã tham chiếu ngân hàng (payOS `reference`) — nguồn: webhook payOS đã verify.';
comment on column plan_subscriptions.paid_at is
  'Thời điểm hệ thống ghi nhận thanh toán từ webhook. KHÔNG thay thế succeeded_at.';
comment on column plan_subscriptions.transaction_datetime is
  'Thời gian giao dịch do ngân hàng báo (quy đổi Asia/Ho_Chi_Minh).';
comment on column plan_subscriptions.raw_webhook_payload is
  'Payload payOS gốc đã verify chữ ký. Chỉ đọc ở endpoint chi tiết.';
comment on column plan_subscriptions.payer_display_name is
  'Tên hiển thị của người mua, chụp tại thời điểm tạo đơn.';
comment on column plan_subscriptions.payer_email is
  'Email người mua ĐÃ MASK. admin_grant thì null (không có email người mua).';
comment on column plan_subscriptions.payer_phone_masked is
  'Số điện thoại người mua đã mask, chụp tại thời điểm tạo đơn.';

-- ---------------------------------------------------------------------------
-- Event tables — snapshot payload đã verify
-- ---------------------------------------------------------------------------

alter table payment_events
  add column if not exists raw_webhook_payload jsonb;

comment on column payment_events.raw_webhook_payload is
  'Payload payOS gốc đã verify chữ ký cho event này. Không ghi vào audit/outbox/log.';

alter table plan_subscription_events
  add column if not exists raw_webhook_payload jsonb;

comment on column plan_subscription_events.raw_webhook_payload is
  'Payload payOS gốc đã verify chữ ký cho event này. Không ghi vào audit/outbox/log.';

-- ---------------------------------------------------------------------------
-- Indexes — phục vụ trang danh sách giao dịch của Admin
-- ---------------------------------------------------------------------------

-- `payment_orders (provider, provider_order_code)` đã có unique constraint
-- từ migration 020 nên không cần index riêng.
-- `plan_subscriptions (provider, provider_order_code)` đã có index
-- `plan_subscriptions_provider_code_idx` từ migration 049.

create index if not exists payment_orders_status_created_idx
  on payment_orders (status, created_at desc);

create index if not exists payment_orders_paid_at_idx
  on payment_orders (paid_at desc);

create index if not exists plan_subscriptions_status_created_idx
  on plan_subscriptions (status, created_at desc);

create index if not exists plan_subscriptions_paid_at_idx
  on plan_subscriptions (paid_at desc);
