-- Bản chụp đầy đủ tài khoản NGƯỜI NHẬN tiền của CareOnRoad.
--
-- Feature 026 — bổ sung sau migration "payos transaction metadata".
--
-- WHY THIS MIGRATION EXISTS
--
-- Migration "payos transaction metadata" đã thêm `receiver_account_number` (số
-- TK nhận) vào cả hai bảng đơn. Nhưng admin cần đối chiếu "tiền vào tài khoản
-- nào, tên gì, ngân hàng nào" — và chỉ có số TK thì không đủ: một số tài
-- khoản có thể trùng giữa các ngân hàng.
--
-- Nguồn của cả ba trường là BIẾN MÔI TRƯỜNG backend (FR-025):
--   - `PAYOS_RECEIVER_ACCOUNT_NUMBER` → `receiver_account_number`
--   - `PAYOS_RECEIVER_ACCOUNT_NAME`   → `receiver_account_name`
--   - `PAYOS_RECEIVER_BANK_NAME`      → `receiver_bank_name`
--
-- payOS KHÔNG trả bất kỳ trường nào trong số này — kể cả webhook đã verify.
-- Vì vậy cột chỉ giữ BẢN SAO chụp tại thời điểm ghi; nguồn sự thật vẫn là env
-- và backend luôn fallback về env khi cột còn NULL (đơn cũ trước nâng cấp).
--
-- PII
-- Số tài khoản nhận là dữ liệu nhạy cảm: nó cho biết tài khoản nào đang thu
-- tiền. Vì vậy nó KHÔNG BAO GIỜ được ghi vào audit log / outbox event / log
-- server (FR-026, FR-071) — chỉ đọc qua API Admin đã xác thực.
--
-- IDEMPOTENCY
--
-- Mọi câu `ALTER TABLE ... ADD COLUMN` dùng `IF NOT EXISTS`, nên migration này
-- chạy lại được an toàn (chỉ cần cho một lượt `db push` bị gián đoạn).
--
-- RUNTIME CONSTRAINT
-- Migration này KHÔNG đụng tới bất kỳ check constraint nào của `payment_orders`
-- hay `plan_subscriptions`.

-- ---------------------------------------------------------------------------
-- payment_orders — thanh toán sửa chữa
-- ---------------------------------------------------------------------------

alter table payment_orders
  add column if not exists receiver_account_name text,
  add column if not exists receiver_bank_name text;

comment on column payment_orders.receiver_account_name is
  'Tên chủ tài khoản NHẬN tiền — nguồn chuẩn là env PAYOS_RECEIVER_ACCOUNT_NAME. Null ở đơn cũ trước nâng cấp.';
comment on column payment_orders.receiver_bank_name is
  'Tên ngân hàng NHẬN tiền — nguồn chuẩn là env PAYOS_RECEIVER_BANK_NAME. Null ở đơn cũ trước nâng cấp.';

-- ---------------------------------------------------------------------------
-- plan_subscriptions — mua gói dịch vụ
-- ---------------------------------------------------------------------------

alter table plan_subscriptions
  add column if not exists receiver_account_name text,
  add column if not exists receiver_bank_name text;

comment on column plan_subscriptions.receiver_account_name is
  'Tên chủ tài khoản NHẬN tiền — nguồn chuẩn là env PAYOS_RECEIVER_ACCOUNT_NAME. Null ở đơn cũ trước nâng cấp.';
comment on column plan_subscriptions.receiver_bank_name is
  'Tên ngân hàng NHẬN tiền — nguồn chuẩn là env PAYOS_RECEIVER_BANK_NAME. Null ở đơn cũ trước nâng cấp.';
