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
  buildMapsUri,
  openDirections,
  openDialer,
  openMapsUri,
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

// ---------------------------------------------------------------------------
// `maps_uri` — deep-link mở app bản đồ CỦA MÁY.
//
// Backend dựng sẵn URL này (nó biết provider đang dùng là Goong hay Google)
// và gửi kèm trong contract. Vì vậy client KHÔNG tự chế URL: nó dùng đúng
// URL backend gửi, và chỉ fallback sang web map khi máy không có app bản đồ.
// ---------------------------------------------------------------------------

test("buildMapsUri dùng đúng URI backend gửi", () => {
  assert.equal(
    buildMapsUri("geo:0,0?q=10.8251,106.6311"),
    "geo:0,0?q=10.8251,106.6311",
  );
});

test("buildMapsUri trả null khi không có URI", () => {
  assert.equal(buildMapsUri(null), null);
  assert.equal(buildMapsUri(undefined), null);
  assert.equal(buildMapsUri("   "), null);
});

test("openMapsUri mở app bản đồ của máy", async () => {
  opened.length = 0;
  unavailable.clear();
  const usedNative = await openMapsUri("geo:0,0?q=10.8251,106.6311");
  assert.equal(usedNative, true);
  assert.equal(opened[0], "geo:0,0?q=10.8251,106.6311");
});

test("openMapsUri fallback sang bản đồ web khi máy không có app bản đồ", async () => {
  opened.length = 0;
  unavailable.clear();
  unavailable.add("geo:0,0?q=10.8251,106.6311");
  const usedNative = await openMapsUri(
    "geo:0,0?q=10.8251,106.6311",
    10.8251,
    106.6311,
  );
  assert.equal(usedNative, false);
  assert.equal(
    opened[0],
    "https://www.google.com/maps/dir/?api=1&destination=10.8251,106.6311",
  );
});

test("openMapsUri không làm gì khi không có URI", async () => {
  opened.length = 0;
  const usedNative = await openMapsUri(null, 10.8251, 106.6311);
  assert.equal(usedNative, false);
  assert.equal(opened.length, 0);
});
