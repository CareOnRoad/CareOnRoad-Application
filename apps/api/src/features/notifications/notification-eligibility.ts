/**
 * Quy tắc ai được nhận push notification.
 *
 * Lý do cần rule ở backend (không chỉ ở app):
 *  - Khi app đã đóng/killed, không còn tầng app nào để lọc → backend buộc
 *    phải không gửi những thông báo mà người dùng không nhìn thấy trong
 *    hộp thư. Nếu không, rider sẽ nhận push dẫn tới màn hình đã bị ẩn.
 *  - Rule phải giống hệt `HIDDEN_RIDER_CATEGORIES` ở mobile
 *    (`apps/mobile/src/lib/notifications-service.ts`) để hộp thư và thanh
 *    trạng thái nhất quán.
 */

export type PushCategory =
  | "service_request"
  | "assignment"
  | "quote"
  | "payment"
  | "reminder"
  | "review"
  | "system";

export type PushAudience = "rider" | "mechanic" | "admin";

/**
 * Category bị ẩn khỏi hộp thư rider.
 * Phải khớp với `HIDDEN_RIDER_CATEGORIES` ở mobile.
 */
export const HIDDEN_RIDER_PUSH_CATEGORIES: readonly PushCategory[] = [
  "service_request",
  "assignment",
  "quote",
  "payment"
];

/**
 * Category mà mechanic không nhận (review là phản hồi của rider, không liên
 * quan tới mechanic).
 */
const HIDDEN_MECHANIC_PUSH_CATEGORIES: readonly PushCategory[] = ["review"];

export function pushCategoryFor(type: string): PushCategory {
  const value = String(type ?? "").toLowerCase();
  if (value.startsWith("rescue.") || value.startsWith("maintenance.booking")) {
    return "service_request";
  }
  if (value.startsWith("assignment.")) return "assignment";
  if (value.startsWith("quote.")) return "quote";
  if (value.startsWith("payment.")) return "payment";
  if (value === "maintenance.reminder" || value.startsWith("reminder.")) {
    return "reminder";
  }
  if (value.startsWith("review.")) return "review";
  return "system";
}

export function isPushEligible(type: string, audience: PushAudience): boolean {
  const category = pushCategoryFor(type);
  if (audience === "rider") {
    return !HIDDEN_RIDER_PUSH_CATEGORIES.includes(category);
  }
  if (audience === "mechanic") {
    return !HIDDEN_MECHANIC_PUSH_CATEGORIES.includes(category);
  }
  return true;
}

/**
 * Suy ra vai trò người nhận từ danh sách roles của actor.
 *
 * Nếu user có cả `admin` và `rider` → admin thắng (quyền cao hơn, nhận nhiều
 * hơn). Nếu có `mechanic` → mechanic. Còn lại → rider.
 */
export function pushAudienceForRoles(roles: readonly string[]): PushAudience {
  if (roles.includes("admin")) return "admin";
  if (roles.includes("mechanic")) return "mechanic";
  return "rider";
}
