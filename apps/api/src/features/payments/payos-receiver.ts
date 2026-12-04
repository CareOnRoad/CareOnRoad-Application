/**
 * Snapshot của tài khoản NGƯỜI NHẬN tiền của CareOnRoad.
 *
 * payOS KHÔNG trả trường này trong bất kỳ response nào — kể cả webhook đã
 * verify và `GET /v2/payment-requests/{id}`. Vì vậy nguồn duy nhất của nó là
 * biến môi trường backend (FR-025):
 *
 *  - `PAYOS_RECEIVER_ACCOUNT_NUMBER` — số tài khoản nhận (bắt buộc để hiện).
 *  - `PAYOS_RECEIVER_ACCOUNT_NAME` — tên chủ tài khoản (tuỳ chọn).
 *  - `PAYOS_RECEIVER_BANK_NAME` — tên ngân hàng nhận (tuỳ chọn).
 *
 * Số tài khoản này là dữ liệu nhạy cảm: nó cho biết tài khoản nào đang thu
 * tiền. Vì vậy nó TUYỆT ĐỐI không được ghi vào log / audit / outbox
 * (FR-026, FR-071) — chỉ được trả về qua API Admin đã xác thực.
 */
export type PayosReceiverAccount = {
  /** Số tài khoản nhận tiền. */
  accountNumber?: string;
  /** Tên chủ tài khoản nhận. */
  accountName?: string;
  /** Tên ngân hàng nhận. */
  bankName?: string;
};

/**
 * Đọc snapshot tài khoản người nhận từ biến môi trường.
 *
 * Mọi giá trị đều được trim và chuẩn hoá: một chuỗi rỗng KHÔNG phải dữ
 * liệu (FR-034) — nó phải biến mất thay vì được lưu/hiển thị.
 */
export function readPayosReceiverAccount(
  environment: Record<string, string | undefined> = process.env
): PayosReceiverAccount {
  const accountNumber = environment.PAYOS_RECEIVER_ACCOUNT_NUMBER?.trim();
  const accountName = environment.PAYOS_RECEIVER_ACCOUNT_NAME?.trim();
  const bankName = environment.PAYOS_RECEIVER_BANK_NAME?.trim();

  return {
    ...(accountNumber ? { accountNumber } : {}),
    ...(accountName ? { accountName } : {}),
    ...(bankName ? { bankName } : {})
  };
}

/**
 * Snapshot rỗng — dùng khi backend chưa cấu hình tài khoản nhận.
 *
 * Tồn tại để code đọc được dễ hơn: `{}` nghĩa là "chưa có cấu hình", khác
 * với `undefined` (chưa biết).
 */
export const EMPTY_PAYOS_RECEIVER_ACCOUNT: PayosReceiverAccount = {};

/**
 * Snapshot có dùng được hay không.
 *
 * Chỉ số tài khoản mới đủ để hiển thị cột "Người nhận" — tên và ngân hàng
 * là dữ liệu bổ sung.
 */
export function hasPayosReceiverAccount(
  value: PayosReceiverAccount | undefined
): boolean {
  return Boolean(value?.accountNumber);
}
