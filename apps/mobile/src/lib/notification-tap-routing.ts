/**
 * Deep-link cho PUSH notification (tap trên thanh trạng thái).
 *
 * Hộp thư trong app dùng `notification-routing.ts` (dựa trên `NotificationItem`
 * đã được BE chuẩn hoá). Push payload thô chỉ có `type` + `data` nên cần bảng
 * map riêng — nhưng bảng map PHẢI khớp với hộp thư để cùng một sự kiện mở
 * cùng một màn.
 *
 * Payload do BE sanitize (`apps/api/src/features/notifications/notification-data.ts`)
 * nên chỉ chứa UUID hợp lệ; mọi giá trị thiếu → không navigate.
 */

export type PushRole = 'rider' | 'mechanic';

export interface PushPayload {
  /** BE notification type, vd `reminder.due`, `dispatch.offer`. */
  type?: string | null;
  /** Sanitized navigation payload. */
  data?: Record<string, unknown> | null;
}

function pickString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

/**
 * Resolve href từ push payload.
 *
 * @returns href Expo Router, hoặc `null` khi không có màn phù hợp.
 */
export function hrefForPushPayload(
  payload: PushPayload,
  role: PushRole,
): string | null {
  const type = (payload.type ?? '').toLowerCase();
  const data = payload.data ?? {};
  const requestId = pickString(data.request_id);
  const assignmentId = pickString(data.assignment_id);
  const reminderId = pickString(data.reminder_id);

  // --- Rider -------------------------------------------------------------
  if (role === 'rider') {
    if (type.startsWith('reminder.') || type === 'maintenance.reminder') {
      return reminderId
        ? `/rider/(tabs)/reminders?reminderId=${encodeURIComponent(reminderId)}`
        : '/rider/(tabs)/reminders';
    }
    if (type.startsWith('review.')) {
      return requestId
        ? `/rider/review?requestId=${encodeURIComponent(requestId)}`
        : null;
    }
    if (type.startsWith('system.')) {
      return '/rider/notifications';
    }
    // Các nhóm nghiệp vụ (cứu hộ / báo giá / thanh toán / assignment) bị ẩn
    // khỏi hộp thư rider → push cũng không mở màn đó.
    return null;
  }

  // --- Mechanic ----------------------------------------------------------
  if (role === 'mechanic') {
    if (type.startsWith('dispatch.')) {
      return '/mechanic/(tabs)/offers';
    }
    if (type.startsWith('assignment.')) {
      return assignmentId
        ? `/mechanic/jobs/detail?id=${encodeURIComponent(assignmentId)}`
        : '/mechanic/(tabs)/jobs';
    }
    if (type.startsWith('system.')) {
      return '/mechanic/notifications';
    }
    return null;
  }

  return null;
}
