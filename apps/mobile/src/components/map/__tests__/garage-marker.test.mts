import assert from "node:assert/strict";
import { test } from "node:test";

/**
 * Helper phân loại marker + format nhãn cho Map tab.
 *
 * Marker phân biệt bằng ICON (không chỉ bằng màu) vì nhiều user không phân
 * biệt được màu sắc — FR-025 của spec.
 */

const { buildMarkerData, formatDistanceLabel, formatOpenLabel, formatRatingLabel } =
  await import("@/lib/map-markers");

test("garage -> kind garage, icon wrench", () => {
  const marker = buildMarkerData({
    kind: "garage",
    latitude: 10.8231,
    longitude: 106.6297,
    label: "Tiệm sửa xe Minh",
    distanceMeters: 245,
  });
  assert.equal(marker.kind, "garage");
  assert.equal(marker.iconKey, "wrench");
  assert.equal(marker.label, "Tiệm sửa xe Minh");
});

test("mechanic -> kind mechanic, icon shield", () => {
  const marker = buildMarkerData({
    kind: "mechanic",
    latitude: 10.8231,
    longitude: 106.6297,
    label: "Tho CareOnRoad",
    distanceMeters: 800,
  });
  assert.equal(marker.kind, "mechanic");
  assert.equal(marker.iconKey, "shield");
});

test("rider -> kind rider, icon navigation", () => {
  const marker = buildMarkerData({
    kind: "rider",
    latitude: 10.8231,
    longitude: 106.6297,
    label: "Vị trí của bạn",
  });
  assert.equal(marker.kind, "rider");
  assert.equal(marker.iconKey, "navigation");
});

test("marker luôn có accent khác nhau theo kind", () => {
  const base = { latitude: 1, longitude: 2, label: "x" };
  const accents = new Set([
    buildMarkerData({ ...base, kind: "garage" }).accent,
    buildMarkerData({ ...base, kind: "mechanic" }).accent,
    buildMarkerData({ ...base, kind: "rider" }).accent,
  ]);
  assert.equal(accents.size, 3);
});

test("thợ đang bận -> icon shield-off (khác icon thợ sẵn sàng)", () => {
  const base = { kind: "mechanic" as const, latitude: 1, longitude: 2, label: "Tho A" };
  const free = buildMarkerData({ ...base, available: true });
  const busy = buildMarkerData({ ...base, available: false });
  assert.equal(free.iconKey, "shield");
  assert.equal(busy.iconKey, "shield-off");
  assert.notEqual(free.iconKey, busy.iconKey);
  assert.notEqual(free.accent, busy.accent);
});

test("trạng thái thợ không xác định -> giữ icon shield", () => {
  const marker = buildMarkerData({
    kind: "mechanic",
    latitude: 1,
    longitude: 2,
    label: "Tho A",
    available: null,
  });
  assert.equal(marker.iconKey, "shield");
});

test("khoang cach duoi 1 km -> met", () => {
  assert.equal(formatDistanceLabel(245), "245 m");
  assert.equal(formatDistanceLabel(999), "999 m");
  assert.equal(formatDistanceLabel(0), "0 m");
});

test("khoang cach tu 1 km -> km voi dau phay decimal", () => {
  assert.equal(formatDistanceLabel(1000), "1,0 km");
  assert.equal(formatDistanceLabel(1234), "1,2 km");
  assert.equal(formatDistanceLabel(15_400), "15,4 km");
});

test("khoang cach khong xac dinh -> dau gach", () => {
  assert.equal(formatDistanceLabel(null), "—");
  assert.equal(formatDistanceLabel(undefined), "—");
});

test("chua co danh gia -> chu, khong phai 0", () => {
  assert.equal(formatRatingLabel(null, null), "Chưa có đánh giá");
  assert.equal(formatRatingLabel(undefined, undefined), "Chưa có đánh giá");
});

test("co danh gia -> so sao + so danh gia", () => {
  assert.equal(formatRatingLabel(4.5, 120), "4,5 ★ (120)");
  assert.equal(formatRatingLabel(5, 3), "5,0 ★ (3)");
});

test("co rating nhung khong co so danh gia -> van hien rating", () => {
  assert.equal(formatRatingLabel(4.2, null), "4,2 ★");
});

test("trang thai mo/dong", () => {
  assert.equal(formatOpenLabel(true), "Đang mở cửa");
  assert.equal(formatOpenLabel(false), "Đã đóng cửa");
});

test("trang thai mo/dong khong xac dinh -> dau gach, khong doan", () => {
  assert.equal(formatOpenLabel(null), "—");
  assert.equal(formatOpenLabel(undefined), "—");
});
