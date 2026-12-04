import type { AdminPaymentSyncError } from "@careonroad/api-contract/admin/payments";

/**
 * Báo cáo kết quả một lượt đồng bộ metadata từ payOS.
 *
 * Báo cáo phải nói rõ BA điều: đã đồng bộ bao nhiêu, bỏ qua bao nhiêu và
 * lỗi bao nhiêu. Một admin không thể biết lệnh đã làm gì nếu chỉ thấy
 * "thành công" — và một lượt đồng bộ mà im lặng bỏ qua 50 đơn là một lượt
 * đồng bộ thất bại.
 *
 * Mã lỗi đã được backend sanitize (FR-043): chỉ có `order_code` và
 * `error_code`, không có message gốc của provider — vì message gốc có thể
 * chứa tên dự án / khoá.
 */
export function formatSyncReport(report: {
  scanned: number;
  updated: number;
  skipped: number;
  failed: number;
  errors: AdminPaymentSyncError[];
}): string {
  const summary = [
    `Đã quét ${report.scanned} đơn`,
    `đồng bộ ${report.updated}`,
    `bỏ qua ${report.skipped}`,
    `lỗi ${report.failed}`
  ].join(" · ");

  if (report.errors.length === 0) {
    return `${summary}.`;
  }

  const MAX_LISTED_ERRORS = 10;
  const details = report.errors
    .slice(0, MAX_LISTED_ERRORS)
    .map((error) => `#${error.order_code} (${error.error_code})`)
    .join(", ");
  const overflow =
    report.errors.length > MAX_LISTED_ERRORS
      ? ` và ${report.errors.length - MAX_LISTED_ERRORS} lỗi khác`
      : "";

  return `${summary}. Các đơn lỗi: ${details}${overflow}.`;
}
