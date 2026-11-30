import assert from "node:assert/strict";
import { mock, test } from "node:test";

/**
 * Push service trên emulator/simulator.
 *
 * `Device.isDevice` là hằng số được `mock.module` chụp lại lúc import, nên
 * test này nằm ở file riêng với `isDevice: false`.
 */
mock.module("@react-native-async-storage/async-storage", {
  defaultExport: {
    getItem: async () => null,
    setItem: async () => undefined,
    removeItem: async () => undefined,
  },
});

mock.module("expo-notifications", {
  namedExports: {
    getPermissionsAsync: async () => ({
      status: "granted",
      granted: true,
      canAskAgain: false,
    }),
    requestPermissionsAsync: async () => ({
      status: "granted",
      granted: true,
      canAskAgain: false,
    }),
    setNotificationHandler: () => undefined,
    getExpoPushTokenAsync: async () => "ExponentPushToken[should-not-be-used]",
    addNotificationResponseReceivedListener: () => ({ remove: () => undefined }),
    getLastNotificationResponseAsync: async () => null,
  },
});

mock.module("expo-device", {
  namedExports: {
    isDevice: false,
  },
});

mock.module("@/lib/devices-service", {
  namedExports: {
    registerCurrentDevice: async () => "device-123",
    updatePushToken: async () => undefined,
  },
});

const { getExpoPushToken } = await import("@/lib/push-service");

test("không lấy push token khi chạy trên emulator (không phải thiết bị thật)", async () => {
  assert.equal(await getExpoPushToken(), null);
});
