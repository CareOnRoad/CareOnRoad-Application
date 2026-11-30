import assert from "node:assert/strict";
import { mock, test } from "node:test";

/**
 * Deep-link của Map tab: gọi điện + chỉ đường.
 *
 * `react-native` được mock vì `Linking` là native module.
 */

const opened: string[] = [];
const unavailable = new Set<string>();

mock.module("react-native", {
  namedExports: {
    Linking: {
      canOpenURL: async (url: string) => !unavailable.has(url),
      openURL: async (url: string) => {
        opened.push(url);
      },
      openSettings: async () => undefined,
    },
  },
});

const {
  buildDirectionsUrl,
  buildWebDirectionsUrl,
  buildTelUrl,
  openDirections,
  openDialer,
} = await import("@/lib/map-directions");

test("URL chỉ đường dùng google.navigation với mode=d", () => {
  assert.equal(
    buildDirectionsUrl(10.8231, 106.6297),
    "google.navigation:q=10.8231,106.6297&mode=d",
  );
});

test("URL bản đồ web là fallback khi không có app bản đồ", () => {
  assert.equal(
    buildWebDirectionsUrl(10.8231, 106.6297),
    "https://www.google.com/maps/dir/?api=1&destination=10.8231,106.6297",
  );
});

test("URL quay số giữ số điện thoại", () => {
  assert.equal(buildTelUrl("+84901234567"), "tel:+84901234567");
  assert.equal(buildTelUrl("090 123 4567"), "tel:0901234567");
});

test("không có số điện thoại thì không tạo URL (nút gọi không render)", () => {
  assert.equal(buildTelUrl(null), null);
  assert.equal(buildTelUrl(undefined), null);
  assert.equal(buildTelUrl("   "), null);
});

test("mở app bản đồ khi thiết bị hỗ trợ", async () => {
  opened.length = 0;
  unavailable.clear();
  const usedNative = await openDirections(10.8231, 106.6297);
  assert.equal(usedNative, true);
  assert.equal(opened[0], "google.navigation:q=10.8231,106.6297&mode=d");
});

test("không có app bản đồ thì fallback sang web map", async () => {
  opened.length = 0;
  unavailable.clear();
  unavailable.add("google.navigation:q=10.8231,106.6297&mode=d");
  const usedNative = await openDirections(10.8231, 106.6297);
  assert.equal(usedNative, false);
  assert.equal(
    opened[0],
    "https://www.google.com/maps/dir/?api=1&destination=10.8231,106.6297",
  );
});

test("mở trình quay số", async () => {
  opened.length = 0;
  unavailable.clear();
  const ok = await openDialer("+84901234567");
  assert.equal(ok, true);
  assert.equal(opened[0], "tel:+84901234567");
});

test("không có số điện thoại thì không mở trình quay số", async () => {
  opened.length = 0;
  const ok = await openDialer(null);
  assert.equal(ok, false);
  assert.equal(opened.length, 0);
});
