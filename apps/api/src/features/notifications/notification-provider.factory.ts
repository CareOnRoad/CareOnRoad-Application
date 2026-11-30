import { createExpoNotificationProvider } from "./expo-notification-provider";
import { createFcmNotificationProvider } from "./fcm-notification-provider";
import type {
  NotificationProvider,
  NotificationProviderInput,
  NotificationProviderOutcome
} from "./notification-provider";

/**
 * Provider push điều phối theo `credential.provider`.
 *
 * Mỗi loại token thuộc về một provider khác nhau:
 * - `fcm`  → FCM HTTP v1 (registration token của Firebase SDK)
 * - `expo` → Expo Push Service (token dạng ExponentPushToken[...])
 *
 * Provider không được hỗ trợ trả về `PUSH_PROVIDER_UNSUPPORTED` — KHÔNG
 * được im lặng bỏ qua, vì nếu không thì notification sẽ bị coi là đã gửi.
 */
export function createNotificationProvider(
  environment: Record<string, string | undefined> = process.env
): NotificationProvider {
  const providers: Partial<Record<string, NotificationProvider>> = {
    fcm: createFcmNotificationProvider(environment),
    expo: createExpoNotificationProvider(environment)
  };

  return {
    async send(input: NotificationProviderInput): Promise<NotificationProviderOutcome> {
      const provider = providers[input.provider];
      if (!provider) {
        return {
          kind: "permanent_failure",
          errorCode: "PUSH_PROVIDER_UNSUPPORTED"
        };
      }
      return provider.send(input);
    }
  };
}
