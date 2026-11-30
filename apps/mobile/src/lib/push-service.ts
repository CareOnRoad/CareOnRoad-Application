/**
 * Push notification service (Expo Push Service).
 *
 * Luồng đầy đủ:
 *  1. `getPushPermissionState()` — đọc trạng thái quyền hiện tại (không hỏi).
 *  2. `requestPushPermissionOnce()` — hỏi quyền **đúng một lần**; nếu người dùng
 *     đã từ chối thì không hỏi lại (Android không cho hỏi lại vĩnh viễn, iOS
 *     cũng chỉ cho hỏi lại một số lần → hỏi liên tục gây khó chịu).
 *  3. `getExpoPushToken()` — lấy `ExponentPushToken[...]` trên thiết bị thật.
 *  4. `registerPushToken()` — đẩy token lên BE qua
 *     `PUT /api/v1/auth/devices/{deviceId}/push-token` với `push_provider=expo`.
 *
 * Mọi lỗi đều bị nuốt: đăng ký push KHÔNG được chặn luồng đăng nhập.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';

import { registerCurrentDevice, updatePushToken } from '@/lib/devices-service';

/** AsyncStorage key đánh dấu người dùng đã từ chối quyền thông báo. */
export const PUSH_PERMISSION_DENIED_KEY = 'careonroad.push.permission.denied';

export type PushPermissionState = 'undetermined' | 'denied' | 'granted';

export interface PushRegistrationResult {
  registered: boolean;
  error?: string;
}

/**
 * App tự hiển thị hộp thư thông báo trong app, nên KHÔNG hiện banner hệ
 * thống — tránh thông báo trùng (một lần ở thanh trạng thái, một lần trong app).
 */
export function configureNotificationHandler(): void {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: false,
      shouldShowList: false,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
}

/** Trạng thái quyền hiện tại. Không bao giờ hỏi người dùng. */
export async function getPushPermissionState(): Promise<PushPermissionState> {
  try {
    const status = await Notifications.getPermissionsAsync();
    return normalizePermissionStatus(status.status);
  } catch {
    return 'undetermined';
  }
}

/**
 * Xin quyền thông báo — tối đa một lần cho mỗi lần cài app.
 *
 * @returns trạng thái quyền sau khi xin.
 */
export async function requestPushPermissionOnce(): Promise<PushPermissionState> {
  try {
    // Đã từ chối trước đó (Android không cho hỏi lại vĩnh viễn) → không hỏi.
    const remembered = await AsyncStorage.getItem(PUSH_PERMISSION_DENIED_KEY);
    if (remembered === '1') {
      const current = await getPushPermissionState();
      if (current !== 'granted') return 'denied';
    }

    // Trạng thái hiện tại đã quyết định rồi → không hỏi lại.
    const current = await getPushPermissionState();
    if (current === 'denied') {
      await AsyncStorage.setItem(PUSH_PERMISSION_DENIED_KEY, '1');
      return 'denied';
    }
    if (current === 'granted') {
      await AsyncStorage.removeItem(PUSH_PERMISSION_DENIED_KEY);
      return 'granted';
    }

    const status = await Notifications.requestPermissionsAsync({
      ios: { allowAlert: true, allowBadge: true, allowSound: true },
    });
    const state = normalizePermissionStatus(status.status);
    if (state === 'denied') {
      await AsyncStorage.setItem(PUSH_PERMISSION_DENIED_KEY, '1');
    } else if (state === 'granted') {
      await AsyncStorage.removeItem(PUSH_PERMISSION_DENIED_KEY);
    }
    return state;
  } catch {
    return 'denied';
  }
}

/**
 * Lấy Expo push token.
 *
 * Trả `null` khi:
 *  - chạy trên emulator/simulator (`Device.isDevice === false`) — Expo không
 *    cấp token thật ở đó;
 *  - thiếu `projectId` (app build bằng EAS chưa gắn project);
 *  - bất kỳ lỗi nào khác.
 */
export async function getExpoPushToken(): Promise<string | null> {
  try {
    if (!Device.isDevice) return null;
    const token = await Notifications.getExpoPushTokenAsync();
    // SDK trả `{ type: 'expo', data }` — backend cần đúng chuỗi token.
    return token?.data ?? null;
  } catch {
    return null;
  }
}

/**
 * Đăng ký push token lên backend.
 *
 * Không throw — trả về `{ registered: false, error }` để UI chỉ cần log.
 */
export async function registerPushToken(): Promise<PushRegistrationResult> {
  try {
    const token = await getExpoPushToken();
    if (!token) {
      return { registered: false, error: 'Không lấy được mã thiết bị để gửi thông báo.' };
    }

    const deviceId = await registerCurrentDevice();
    if (!deviceId) {
      return { registered: false, error: 'Chưa đăng ký thiết bị với máy chủ.' };
    }

    await updatePushToken(deviceId, token, 'expo');
    return { registered: true };
  } catch (error) {
    return {
      registered: false,
      error:
        error instanceof Error
          ? `Không đăng ký được thông báo đẩy: ${error.message}`
          : 'Không đăng ký được thông báo đẩy.',
    };
  }
}

/**
 * Đăng ký token + xin quyền nếu cần.
 *
 * Dùng sau khi đăng nhập. Luôn silent-fail.
 */
export async function ensurePushRegistered(): Promise<PushRegistrationResult> {
  try {
    const state = await getPushPermissionState();
    if (state === 'undetermined') {
      const requested = await requestPushPermissionOnce();
      if (requested !== 'granted') {
        return { registered: false, error: 'Người dùng chưa cho phép gửi thông báo.' };
      }
    } else if (state === 'denied') {
      return { registered: false, error: 'Người dùng chưa cho phép gửi thông báo.' };
    }
    return await registerPushToken();
  } catch {
    return { registered: false, error: 'Không đăng ký được thông báo đẩy.' };
  }
}

/**
 * Đọc response của notification mà user vừa bấm khi app ĐANG MỞ TỪ TRƯỚC
 * (cold start).
 *
 * Khi app bị kill và user bấm notification, `addNotificationResponseReceivedListener`
 * KHÔNG bắn (app chưa chạy lúc đó) → phải đọc `getLastNotificationResponseAsync`
 * một lần khi khởi động.
 *
 * @returns response nếu có, `null` nếu app được mở bình thường.
 */
export async function getLastNotificationTap(): Promise<unknown | null> {
  try {
    const response = await Notifications.getLastNotificationResponseAsync();
    return response ?? null;
  } catch {
    return null;
  }
}

/**
 * Đăng ký listener khi người dùng tap notification.
 *
 * @returns hàm huỷ listener.
 */
export function subscribeToNotificationTap(
  listener: (response: unknown) => void,
): () => void {
  const subscription = Notifications.addNotificationResponseReceivedListener(
    listener as (response: Notifications.NotificationResponse) => void,
  );
  return () => subscription.remove();
}

function normalizePermissionStatus(status: unknown): PushPermissionState {
  if (status === 'granted') return 'granted';
  if (status === 'denied') return 'denied';
  return 'undetermined';
}
