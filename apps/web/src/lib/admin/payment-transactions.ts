import {
  adminPaymentTransactionKinds,
  adminPaymentTransactionStatuses,
  type AdminPaymentTransactionKind,
  type AdminPaymentTransactionStatus
} from "@careonroad/api-contract/admin/payments";
import { adminPlanCodes } from "@careonroad/api-contract/admin/users";

/**
 * Logic hiển thị của bảng "Giao dịch" trên `/admin/payments`.
 *
 * Mọi quyết định về "admin nhìn thấy gì" nằm ở đây, TÁCH khỏi component, vì
 * đây là nơi quyết định có nên hiển thị dữ liệu PII hay không — và vì nó
 * phải test được mà không cần dựng DOM.
 *
 * Nguyên tắc trung thực (FR-059, Q-03, Q-04):
 *
 *  - payOS CHỈ trả `counterAccount*` cho MB Bank, ACB, KiênlongBank. Ngân hàng
 *    khác trả chuỗi rỗng → backend chuẩn hoá thành `null` → UI phải nói
 *    thật là "Ngân hàng ẩn số TK", KHÔNG được bịa ra một số tài khoản.
 *  - Giao dịch chưa thanh toán thì dòng người chuyển ghi "Chờ thanh toán",
 *    KHÔNG phải "—".
 *  - Giao dịch cũ chưa từng nhận webhook thì dữ liệu người chuyển KHÔNG THỂ
 *    khôi phục được (payOS không trả `counterAccount*` trong
 *    `GET /v2/payment-requests/{id}`), nên UI phải kèm ghi chú giải thích
 *    thay vì im lặng.
 */

/** Nhãn tiếng Việt của loại giao dịch. */
export const PAYMENT_KIND_LABELS: Record<string, string> = {
  repair_payment: "Sửa chữa",
  plan_subscription: "Mua gói"
};

/** Nhãn tiếng Việt của trạng thái giao dịch. */
export const PAYMENT_STATUS_LABELS: Record<string, string> = {
  created: "Đã tạo",
  pending: "Chờ thanh toán",
  succeeded: "Thành công",
  failed: "Thất bại",
  canceled: "Đã huỷ",
  expired: "Hết hạn",
  needs_review: "Cần soát xét"
};

/**
 * Tone của badge trạng thái (FR-052).
 *
 * `succeeded` → success, `pending` → warning, `needs_review` → warning,
 * `failed` → danger, `canceled` → neutral. `created`/`expired` là neutral:
 * chúng không phải lỗi, chỉ là không còn hiệu lực.
 */
export const PAYMENT_STATUS_TONES: Record<
  AdminPaymentTransactionStatus,
  "neutral" | "success" | "warning" | "danger" | "info"
> = {
  created: "neutral",
  pending: "warning",
  succeeded: "success",
  failed: "danger",
  canceled: "neutral",
  expired: "neutral",
  needs_review: "warning"
};

/** Các trạng thái mà giao dịch CHƯA được thanh toán. */
const AWAITING_PAYMENT_STATUSES: readonly string[] = ["created", "pending"];

/**
 * Các trạng thái mà giao dịch đã CHẾT — không còn mong đợi tiền.
 *
 * Một đơn đã huỷ/hết hạn/thất bại thì KHÔNG THỂ có dữ liệu người chuyển:
 * nó chưa bao giờ được thanh toán. Nói "Ngân hàng ẩn số TK" cho những đơn này
 * là nói dối — nó ám chỉ ngân hàng giấu số, trong khi sự thật là không có
 * giao dịch nào để báo.
 */
const DEAD_PAYMENT_STATUSES: readonly string[] = [
  "canceled",
  "expired",
  "failed"
];

/** Nhãn gói dịch vụ. */
export const PAYMENT_PLAN_LABELS: Record<string, string> = {
  free: "Miễn phí",
  advance: "Nâng cao",
  vip: "VIP"
};

/**
 * Nhãn cho trường lọc `plan_code`.
 *
 * Nguồn: `adminPlanCodes` trong `@careonroad/api-contract/admin/users` — danh
 * sách gói là hợp đồng dùng chung, không hardcode ở UI (T3-004).
 */
export const PAYMENT_PLAN_OPTIONS: readonly { value: string; label: string }[] =
  adminPlanCodes.map((value) => ({
    value,
    label: PAYMENT_PLAN_LABELS[value] ?? value
  }));

/** Các lựa chọn loại giao dịch cho bộ lọc, theo đúng enum hợp đồng. */
export const PAYMENT_KIND_OPTIONS: readonly {
  value: AdminPaymentTransactionKind;
  label: string;
}[] = adminPaymentTransactionKinds.map((value) => ({
  value,
  label: PAYMENT_KIND_LABELS[value] ?? value
}));

/** Các lựa chọn trạng thái cho bộ lọc, theo đúng enum hợp đồng. */
export const PAYMENT_STATUS_OPTIONS: readonly {
  value: AdminPaymentTransactionStatus;
  label: string;
}[] = adminPaymentTransactionStatuses.map((value) => ({
  value,
  label: PAYMENT_STATUS_LABELS[value] ?? value
}));

/** Nhãn loại giao dịch, rơi về giá trị thô khi chưa biết. */
export function paymentKindLabel(kind: string): string {
  return PAYMENT_KIND_LABELS[kind] ?? kind;
}

/** Nhãn trạng thái, rơi về giá trị thô khi chưa biết. */
export function paymentStatusLabel(status: string): string {
  return PAYMENT_STATUS_LABELS[status] ?? status;
}

/** Tone của badge trạng thái, rơi về neutral khi chưa biết. */
export function paymentStatusTone(
  status: string
): "neutral" | "success" | "warning" | "danger" | "info" {
  return (
    PAYMENT_STATUS_TONES[status as AdminPaymentTransactionStatus] ?? "neutral"
  );
}

/** Hồ sơ người chuyển rút gọn từ hợp đồng. */
export type PaymentSenderLike = {
  account_name?: string | undefined;
  account_number?: string | undefined;
  bank_id?: string | undefined;
  bank_name?: string | undefined;
};

/** Hồ sơ người mua rút gọn từ hợp đồng. */
export type PaymentBuyerLike = {
  display_name?: string | undefined;
  email?: string | undefined;
  phone_masked?: string | undefined;
};

/**
 * Kết quả hiển thị của dòng "Người chuyển".
 *
 * `kind`:
 *  - `awaiting` — giao dịch chưa thanh toán.
 *  - `known` — có đủ số tài khoản người chuyển.
 *  - `hidden` — ngân hàng nguồn không trả số tài khoản, hoặc giao dịch cũ
 *    chưa từng nhận webhook.
 *  - `legacy` — đơn cũ KHÔNG có dữ liệu ngân hàng người chuyển, nhưng admin
 *    vẫn cần một định danh: tài khoản CareOnRoad của người mua.
 *  - `none` — giao dịch đã chết, không có (và không thể có) dữ liệu người
 *    chuyển.
 */
export type PaymentSenderDisplay = {
  kind: "awaiting" | "known" | "hidden" | "legacy" | "none";
  /** Dòng chính. */
  primary: string;
  /** Dòng phụ (phần thông tin còn biết được). */
  secondary?: string | undefined;
  /** Ghi chú giải thích tại sao dữ liệu không đầy đủ. */
  note?: string | undefined;
};

/** Dòng chính khi ngân hàng ẩn số tài khoản. */
export const SENDER_HIDDEN_LABEL = "Ngân hàng ẩn số TK";
/** Dòng chính khi giao dịch chưa thanh toán. */
export const SENDER_AWAITING_LABEL = "Chờ thanh toán";
/** Dòng chính khi giao dịch đã chết — không có tiền vào. */
export const SENDER_NONE_LABEL = "Không có giao dịch chuyển khoản";
/** Ghi chú về giới hạn backfill của payOS (FR-059). */
export const SENDER_BACKFILL_NOTE =
  "Dữ liệu người chuyển chỉ có từ thời điểm nhận webhook payOS. " +
  "Giao dịch cũ chưa từng nhận webhook không thể khôi phục từ payOS.";
/**
 * Ghi chú cho đơn cũ: không có dữ liệu người chuyển, định danh bằng tài
 * khoản CareOnRoad của người mua.
 */
export const SENDER_LEGACY_NOTE =
  "Dữ liệu trước nâng cấp (Chưa có thông tin ngân hàng)";

/**
 * Dựng dòng "Người chuyển" của một giao dịch.
 *
 * @param status  Trạng thái giao dịch.
 * @param sender  Hồ sơ người chuyển từ payOS (đã có thể thiếu trường).
 * @param buyer   Hồ sơ người mua — dùng làm ĐỊNH DANH dự phòng cho đơn cũ
 *                không có dữ liệu người chuyển.
 */
export function paymentSenderDisplay(
  status: string,
  sender: PaymentSenderLike | undefined,
  buyer?: PaymentBuyerLike | undefined
): PaymentSenderDisplay {
  const accountName = sender?.account_name?.trim();
  const accountNumber = sender?.account_number?.trim();
  const bankName = sender?.bank_name?.trim();
  const bankId = sender?.bank_id?.trim();

  const hasAnySenderData = Boolean(
    accountName || accountNumber || bankName || bankId
  );

  // Chưa thanh toán → dòng người chuyển nói đúng điều đó (Q-04).
  if (AWAITING_PAYMENT_STATUSES.includes(status)) {
    return { kind: "awaiting", primary: SENDER_AWAITING_LABEL };
  }

  // Giao dịch đã chết → không có tiền vào, nên không có người chuyển.
  // (Đặt SAU nhánh "chưa thanh toán" để một đơn `pending` không bị gọi là
  // đã chết.)
  if (DEAD_PAYMENT_STATUSES.includes(status)) {
    return { kind: "none", primary: SENDER_NONE_LABEL };
  }

  // Đủ số tài khoản → hiển thị "Tên chủ TK • Số TK • Ngân hàng".
  if (accountNumber) {
    const parts = [accountName, accountNumber, bankName || bankId].filter(
      (part): part is string => Boolean(part)
    );
    return { kind: "known", primary: parts.join(" • ") };
  }

  // Không có số tài khoản nhưng còn thông tin khác → nói thật là ẩn số TK và
  // vẫn hiển thị phần còn biết được (Q-03).
  if (hasAnySenderData) {
    const parts = [accountName, bankName || bankId].filter(
      (part): part is string => Boolean(part)
    );
    return {
      kind: "hidden",
      primary: SENDER_HIDDEN_LABEL,
      ...(parts.length > 0 ? { secondary: parts.join(" • ") } : {}),
      note: SENDER_BACKFILL_NOTE
    };
  }

  // Không có dữ liệu người chuyển, nhưng biết người mua là ai → định danh
  // bằng tài khoản CareOnRoad. Đây là trạng thái "ĐƠN CŨ": giao dịch đã
  // thành công nhưng tạo trước khi có bản chụp thông tin ngân hàng.
  //
  // Nó KHÁC "Ngân hàng ẩn số TK": ở đó, ngân hàng CỐ TÌM che số. Ở đây,
  // dữ liệu chưa tồn tại. Gộp hai nhánh lại sẽ nói dối admin về lý do.
  const buyerIdentity = buyerIdentityLabel(buyer);
  if (buyerIdentity) {
    return {
      kind: "legacy",
      primary: buyerIdentity,
      note: SENDER_LEGACY_NOTE
    };
  }

  return {
    kind: "hidden",
    primary: SENDER_HIDDEN_LABEL,
    note: SENDER_BACKFILL_NOTE
  };
}

/**
 * Định danh người mua dùng làm dự phòng cho dòng "Người chuyển".
 *
 * Tên tài khoản CareOnRoad là định danh đầu tiên; email/SĐT đã mask là
 * phần bổ sung. Không có gì thì rỗng — để nhánh gọi xử lý.
 */
function buyerIdentityLabel(
  buyer: PaymentBuyerLike | undefined
): string | undefined {
  const parts = [
    buyer?.display_name?.trim(),
    buyer?.email?.trim(),
    buyer?.phone_masked?.trim()
  ].filter((part): part is string => Boolean(part));

  return parts.length > 0 ? parts.join(" · ") : undefined;
}

/**
 * Dòng phụ của cột "Người chuyển": tài khoản CareOnRoad đã mua.
 *
 * Đơn được admin cấp tay (`admin_grant`) không có email người mua → ghi
 * "Cấp tay quản trị" thay vì một chuỗi rỗng (Q-11).
 */
export function paymentBuyerDisplay(
  buyer: PaymentBuyerLike | undefined,
  subscriptionSource?: string | undefined
): string {
  if (subscriptionSource === "admin_grant") {
    return "Cấp tay quản trị";
  }

  const parts = [
    buyer?.display_name?.trim(),
    buyer?.email?.trim(),
    buyer?.phone_masked?.trim()
  ].filter((part): part is string => Boolean(part));

  return parts.length > 0 ? parts.join(" · ") : "—";
}

/**
 * Che số tài khoản người nhận.
 *
 * Chỉ 4 số cuối được giữ lại (`****6789`). Một số quá ngắn bị che hoàn toàn
 * — che 1–2 số cuối vẫn gần như không che.
 */
export function maskAccountNumber(value: string | undefined | null): string {
  const digits = (value ?? "").replace(/\s+/g, "");
  if (!digits) {
    return "—";
  }
  if (digits.length <= 4) {
    return "*".repeat(digits.length);
  }
  return `****${digits.slice(-4)}`;
}

/**
 * Thời điểm hiển thị của một giao dịch.
 *
 * Thứ tự ưu tiên: thời điểm ngân hàng báo (sao kê) → thời điểm hệ thống
 * ghi nhận → thời điểm tạo đơn.
 */
export function paymentTransactionTimestamp(transaction: {
  transaction_datetime?: string | undefined;
  paid_at?: string | undefined;
  created_at?: string | undefined;
}): string | undefined {
  return transaction.transaction_datetime ?? transaction.paid_at ?? transaction.created_at;
}

/**
 * Khoảng ngày (theo giờ Việt Nam) dạng ISO để gửi lên API.
 *
 * Ô nhập ngày (`<input type="date">`) cho ra `YYYY-MM-DD`. Nếu gửi thẳng
 * chuỗi đó, backend đọc thành `00:00:00Z` — nghĩa là:
 *
 *  - `to = 2026-12-04` chỉ khớp tới đầu ngày 04/12, nên MỌT giao dịch tạo
 *    trong ngày 04/12 đều bị loại (sai một ngày);
 *  - `from = 2026-12-04` bắt đầu từ 07:00 ngày 04/12 theo giờ Việt Nam, nên
 *    mất luôn 7 tiếng đầu ngày.
 *
 * Admin đối soát trong giờ Việt Nam, nên một "ngày" ở đây là một ngày lịch
 * theo `Asia/Ho_Chi_Minh`. Hàm này chuyển mốc ngày thành khoảng
 * `[00:00, 23:59:59.999]` giờ Việt Nam rồi phát ra ISO có offset.
 *
 * Giá trị không phải ngày `YYYY-MM-DD` (ví dụ một URL cũ đã lưu ISO đầy đủ)
 * được giữ nguyên — backend tự đọc.
 */
export function paymentDateRange(
  from?: string | undefined,
  to?: string | undefined
): { from?: string; to?: string } {
  const start = toVietnamDayStart(from);
  const end = toVietnamDayEnd(to);

  return {
    ...(start ? { from: start } : {}),
    ...(end ? { to: end } : {})
  };
}

/** `YYYY-MM-DD` → ISO của 00:00:00 giờ Việt Nam. */
function toVietnamDayStart(value: string | undefined): string | undefined {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return value ? value : undefined;
  }
  return `${value}T00:00:00+07:00`;
}

/** `YYYY-MM-DD` → ISO của 23:59:59.999 giờ Việt Nam. */
function toVietnamDayEnd(value: string | undefined): string | undefined {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return value ? value : undefined;
  }
  return `${value}T23:59:59.999+07:00`;
}

/**
 * Nhãn "Gói / Dịch vụ" của một giao dịch.
 *
 * Gói dịch vụ → tên gói. Sửa chữa → mã yêu cầu. Cả hai đều rơi về "—" khi
 * thiếu, vì một ô trống im lặng dễ bị đọc là "không có dữ liệu" trong khi
 * thực tế là "chưa đồng bộ".
 */
export function paymentSubjectLabel(transaction: {
  kind: string;
  plan_code?: string | undefined;
  request_code?: string | undefined;
}): string {
  if (transaction.kind === "plan_subscription") {
    return transaction.plan_code
      ? (PAYMENT_PLAN_LABELS[transaction.plan_code] ?? transaction.plan_code)
      : "Gói dịch vụ";
  }
  return transaction.request_code ?? "—";
}
