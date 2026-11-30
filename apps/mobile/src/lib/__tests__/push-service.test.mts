import assert from "node:assert/strict";
import { mock, test } from "node:test";

/**
 * Push service (expo-notifications) — quyền, token, đăng ký lên BE.
 *
 * `expo-notifications` + `expo-device` là native module nên không chạy được
 * ngoài React Native → mock bằng bản in-memory có lập trình trạng thái.
 *
 * `mock.module` phải chạy TRƯỚC khi module được import, nên import
 * `@/lib/push-service` bằng dynamic `import()`.
 *
 * Lưu ý: `mock.module` chụp lại giá trị export tại thời điểm import, nên
 * `Device.isDevice` (hằng số) không đổi theo state sau đó — test emulator
 * nằm ở file riêng `push-service.emulator.test.mts`.
 */

// ---------------------------------------------------------------- state ----

type PermissionState = "undetermined" | "denied" | "granted";

const notificationsState = {
  permission: "undetermined" as PermissionState,
  requestCallCount: 0,
  handler: null as null | {
    handleNotification: () => Promise<{
      shouldShowBanner: boolean;
      shouldShowList: boolean;
      shouldPlaySound: boolean;
      shouldSetBadge: boolean;
    }>;
  },
  token: "ExponentPushToken[abcdefghij0123456789]",
  tokenError: null as Error | null,
  listeners: [] as Array<(response: unknown) => void>,
};

const storage = new Map<string, string>();

mock.module("@react-native-async-storage/async-storage", {
  defaultExport: {
    getItem: async (key: string) => storage.get(key) ?? null,
    setItem: async (key: string, value: string) => {
      storage.set(key, value);
    },
    removeItem: async (key: string) => {
      storage.delete(key);
    },
  },
});

mock.module("expo-notifications", {
  namedExports: {
    getPermissionsAsync: async () => ({
      status: notificationsState.permission,
      granted: notificationsState.permission === "granted",
      canAskAgain: notificationsState.permission === "undetermined",
    }),
    requestPermissionsAsync: async () => {
      notificationsState.requestCallCount += 1;
      // Người dùng chỉ được hỏi 1 lần; lần sau trả về denied.
      if (notificationsState.requestCallCount === 1) {
        notificationsState.permission = "granted";
      } else {
        notificationsState.permission = "denied";
      }
      return {
        status: notificationsState.permission,
        granted: notificationsState.permission === "granted",
        canAskAgain: false,
      };
    },
    setNotificationHandler: (handler: unknown) => {
      notificationsState.handler = handler as typeof notificationsState.handler;
    },
    getExpoPushTokenAsync: async () => {
      if (notificationsState.tokenError) throw notificationsState.tokenError;
      // SDK 57 trả `{ type: 'expo', data }`.
      return { type: "expo", data: notificationsState.token };
    },
    addNotificationResponseReceivedListener: (listener: (response: unknown) => void) => {
      notificationsState.listeners.push(listener);
      return { remove: () => undefined };
    },
    getLastNotificationResponseAsync: async () => null,
  },
});

mock.module("expo-device", {
  namedExports: {
    isDevice: true,
  },
});

const pushTokenCalls: Array<{ provider: string; token: string }> = [];

mock.module("@/lib/devices-service", {
  namedExports: {
    registerCurrentDevice: async () => "device-123",
    updatePushToken: async (_deviceId: string, token: string, provider: string) => {
      pushTokenCalls.push({ token, provider });
    },
  },
});

const {
  PUSH_PERMISSION_DENIED_KEY,
  configureNotificationHandler,
  getExpoPushToken,
  getPushPermissionState,
  registerPushToken,
  requestPushPermissionOnce,
} = await import("@/lib/push-service");

function reset() {
  notificationsState.permission = "undetermined";
  notificationsState.requestCallCount = 0;
  notificationsState.handler = null;
  notificationsState.tokenError = null;
  notificationsState.token = "ExponentPushToken[abcdefghij0123456789]";
  notificationsState.listeners = [];
  pushTokenCalls.length = 0;
  storage.clear();
}

// ---------------------------------------------------------------- tests ----

test("trạng thái quyền là undetermined khi người dùng chưa quyết định", async () => {
  reset();
  assert.equal(await getPushPermissionState(), "undetermined");
});

test("hỏi quyền đúng một lần và trả về granted", async () => {
  reset();
  const result = await requestPushPermissionOnce();
  assert.equal(result, "granted");
  assert.equal(notificationsState.requestCallCount, 1);
});

test("không hỏi lại khi người dùng đã từ chối", async () => {
  reset();
  notificationsState.permission = "denied";
  const result = await requestPushPermissionOnce();
  assert.equal(result, "denied");
  assert.equal(notificationsState.requestCallCount, 0);
  // Trạng thái denied được ghi nhớ để lần sau không hỏi nữa.
  assert.equal(storage.get(PUSH_PERMISSION_DENIED_KEY), "1");
});

test("sau khi được hỏi một lần và từ chối, lần sau không hỏi lại", async () => {
  reset();
  await requestPushPermissionOnce(); // lần 1 -> granted
  notificationsState.permission = "denied";
  const result = await requestPushPermissionOnce();
  assert.equal(result, "denied");
  assert.equal(notificationsState.requestCallCount, 1);
});

test("lấy được push token trên thiết bị thật", async () => {
  reset();
  assert.equal(
    await getExpoPushToken(),
    "ExponentPushToken[abcdefghij0123456789]",
  );
});

test("lỗi khi lấy token trả về null thay vì ném lỗi", async () => {
  reset();
  notificationsState.tokenError = new Error("no project id");
  assert.equal(await getExpoPushToken(), null);
});

test("đăng ký push token lên BE với provider expo", async () => {
  reset();
  const result = await registerPushToken();
  assert.equal(result.registered, true);
  assert.equal(pushTokenCalls.length, 1);
  assert.equal(pushTokenCalls[0]?.provider, "expo");
  assert.equal(pushTokenCalls[0]?.token, "ExponentPushToken[abcdefghij0123456789]");
});

test("đăng ký push token lỗi thì không throw mà trả về thông báo tiếng Việt", async () => {
  reset();
  notificationsState.tokenError = new Error("boom");
  const result = await registerPushToken();
  assert.equal(result.registered, false);
  assert.ok(result.error);
  assert.ok(result.error!.length > 0);
});

test("notification handler không hiện banner (app tự render hộp thư)", async () => {
  reset();
  configureNotificationHandler();
  assert.ok(notificationsState.handler);
  const behavior = await notificationsState.handler!.handleNotification();
  assert.equal(behavior.shouldShowBanner, false);
  assert.equal(behavior.shouldShowList, false);
});
