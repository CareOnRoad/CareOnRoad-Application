import assert from "node:assert/strict";
import { mock, test } from "node:test";

/**
 * Map permission state machine.
 *
 * `expo-location` là native module nên không chạy được ngoài React Native →
 * mock bằng bản in-memory có lập trình trạng thái.
 *
 * `mock.module` phải chạy TRƯỚC khi module được import, nên import
 * `@/lib/map-permissions` bằng dynamic `import()`.
 */

type PermissionStatus = "undetermined" | "denied" | "granted";

const locationState = {
  permission: "undetermined" as PermissionStatus,
  requestCallCount: 0,
  captureError: null as { code: string; message: string } | null,
  settingsOpened: 0,
};

mock.module("expo-location", {
  namedExports: {
    getForegroundPermissionsAsync: async () => ({
      status: locationState.permission,
      granted: locationState.permission === "granted",
      canAskAgain: locationState.permission === "undetermined",
    }),
    requestForegroundPermissionsAsync: async () => {
      locationState.requestCallCount += 1;
      if (locationState.requestCallCount === 1) {
        locationState.permission = "granted";
      } else {
        locationState.permission = "denied";
      }
      return {
        status: locationState.permission,
        granted: locationState.permission === "granted",
        canAskAgain: false,
      };
    },
    getCurrentPositionAsync: async () => {
      if (locationState.captureError) {
        const error = new Error(locationState.captureError.message);
        (error as Error & { code?: string }).code = locationState.captureError.code;
        throw error;
      }
      return { coords: { latitude: 10.8231, longitude: 106.6297, accuracy: 12 } };
    },
    reverseGeocodeAsync: async () => [],
    Accuracy: { Balanced: 3 },
  },
});

mock.module("react-native", {
  namedExports: {
    Linking: {
      openSettings: async () => {
        locationState.settingsOpened += 1;
      },
      canOpenURL: async () => true,
      openURL: async () => undefined,
    },
  },
});

const {
  describePermissionState,
  requestMapPermission,
  openMapSettings,
  resolveMapErrorState,
} = await import("@/lib/map-permissions");

const { LocationCaptureError } = await import("@/lib/location-service");

test("trạng thái chưa quyết định -> undetermined", async () => {
  locationState.permission = "undetermined";
  assert.equal(await describePermissionState(), "undetermined");
});

test("đã cấp quyền -> granted", async () => {
  locationState.permission = "granted";
  assert.equal(await describePermissionState(), "granted");
});

test("đã từ chối -> denied", async () => {
  locationState.permission = "denied";
  assert.equal(await describePermissionState(), "denied");
});

test("đã cấp quyền thì không hỏi lại (không hiện dialog)", async () => {
  locationState.permission = "granted";
  locationState.requestCallCount = 0;
  assert.equal(await requestMapPermission(), "granted");
  assert.equal(locationState.requestCallCount, 0);
});

test("chưa quyết định thì hỏi đúng 1 lần", async () => {
  locationState.permission = "undetermined";
  locationState.requestCallCount = 0;
  const first = await requestMapPermission();
  assert.equal(first, "granted");
  assert.equal(locationState.requestCallCount, 1);
});

test("đã từ chối thì không hỏi lại, trả về denied", async () => {
  locationState.permission = "denied";
  locationState.requestCallCount = 0;
  assert.equal(await requestMapPermission(), "denied");
  assert.equal(locationState.requestCallCount, 0);
});

test("mở cài đặt hệ thống được gọi khi bị từ chối", async () => {
  locationState.settingsOpened = 0;
  await openMapSettings();
  assert.equal(locationState.settingsOpened, 1);
});

test("lỗi PERMISSION_DENIED -> trạng thái denied", () => {
  const error = new LocationCaptureError(
    "PERMISSION_DENIED",
    "Bạn cần cấp quyền vị trí để dùng tính năng này.",
  );
  assert.equal(resolveMapErrorState(error), "denied");
});

test("lỗi LOCATION_UNAVAILABLE / TIMEOUT -> trạng thái unavailable", () => {
  const unavailable = new LocationCaptureError(
    "LOCATION_UNAVAILABLE",
    "Không lấy được vị trí hiện tại.",
  );
  const timeout = new LocationCaptureError("TIMEOUT", "Không lấy được vị trí (timeout).");
  assert.equal(resolveMapErrorState(unavailable), "unavailable");
  assert.equal(resolveMapErrorState(timeout), "unavailable");
});
