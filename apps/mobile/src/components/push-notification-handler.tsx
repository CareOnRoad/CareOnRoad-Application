import { useEffect } from 'react';
import { useRouter } from 'expo-router';
import * as Notifications from 'expo-notifications';

import { useAuth } from '@/contexts/auth-context';
import { hrefForPushPayload } from '@/lib/notification-tap-routing';
import { markRead } from '@/lib/notifications-service';
import {
  configureNotificationHandler,
  getLastNotificationTap,
  subscribeToNotificationTap,
} from '@/lib/push-service';

/**
 * Xử lý tap vào push notification.
 *
 * Khi người dùng bấm notification trên thanh trạng thái:
 *  1. Đánh dấu notification đó là đã đọc (nếu backend gửi kèm id).
 *  2. Điều hướng tới màn hình đích theo loại thông báo.
 *
 * Bảng map deep-link nằm ở `@/lib/notification-tap-routing` (khớp với bảng
 * map của hộp thư trong app).
 */
export function PushNotificationHandler() {
  const router = useRouter();
  const { role } = useAuth();

  useEffect(() => {
    configureNotificationHandler();
  }, []);

  useEffect(() => {
    if (!role) return undefined;

    const handleResponse = (response: unknown) => {
      const notification = (response as { notification?: Notifications.Notification })
        ?.notification;
      const data = notification?.request?.content?.data ?? {};
      const notificationId =
        typeof data.notification_id === 'string' ? data.notification_id : undefined;
      if (notificationId) {
        void markRead(notificationId).catch(() => undefined);
      }

      const href = hrefForPushPayload(
        {
          type:
            typeof data.notification_type === 'string'
              ? data.notification_type
              : (notification?.request?.content?.data?.type as string | undefined),
          data: data as Record<string, unknown>,
        },
        role,
      );
      if (href) router.push(href as never);
    };

    const unsubscribe = subscribeToNotificationTap(handleResponse);

    // Cold start: app được mở từ chính notification → listener chưa kịp bắn.
    // Đọc `getLastNotificationResponseAsync` một lần để không bỏ sót.
    let cancelled = false;
    void (async () => {
      const last = await getLastNotificationTap();
      if (cancelled || !last) return;
      handleResponse(last);
    })();

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [router, role]);

  return null;
}
