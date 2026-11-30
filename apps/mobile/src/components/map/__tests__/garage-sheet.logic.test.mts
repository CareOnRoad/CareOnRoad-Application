import assert from "node:assert/strict";
import { test } from "node:test";

/**
 * Logic thuần cho bottom sheet của Map tab.
 *
 * Tách ra khỏi component để unit-test được bằng `node --test` (giống
 * `map-markers.ts`): component dùng `react-native-reanimated` + gesture
 * handler nên không chạy được ngoài React Native.
 *
 * Vấn đề đang sửa: sheet cũ dùng container cao CỐ ĐỊNH (420px) và chỉ có 2
 * trạng thái, nên "thu gọn" chỉ là dịch panel xuống — vẫn chiếm ~nửa màn hình
 * và không vuốt được. Sheet mới có 3 snap point thật, chiều cao thật sự thay
 * đổi theo trạng thái.
 */

const {
  GARAGE_SHEET_SNAP_POINTS,
  GARAGE_SHEET_COLLAPSED_FRACTION,
  garageSheetHeightFor,
  snapGarageSheet,
  clampGarageSheetOffset,
  resolveGarageSheetSummary,
} = await import("@/components/map/garage-sheet.logic");

type GarageSheetSnapPoint = "collapsed" | "half" | "expanded";

test("có 3 snap point: collapsed / half / expanded", () => {
  assert.deepEqual(
    [...GARAGE_SHEET_SNAP_POINTS].sort(),
    ["collapsed", "expanded", "half"],
  );
});

test("trạng thái mặc định là collapsed (mặc định thu gọn gọn ở đáy)", () => {
  assert.equal(snapGarageSheet("collapsed", 0), "collapsed");
  assert.equal(snapGarageSheet("half", 0), "half");
  assert.equal(snapGarageSheet("expanded", 0), "expanded");
});

test("chiều cao collapsed là ~25% chiều cao màn hình, không phải 1 nửa", () => {
  const screenHeight = 800;
  const collapsed = garageSheetHeightFor("collapsed", screenHeight);
  const fraction = collapsed / screenHeight;
  assert.ok(
    fraction >= 0.18 && fraction <= 0.3,
    `collapsed phải chiếm 18-30% màn hình, thực tế ${(fraction * 100).toFixed(1)}%`,
  );
});

test("collapsed luôn nhỏ hơn half, half luôn nhỏ hơn expanded", () => {
  const screenHeight = 800;
  const collapsed = garageSheetHeightFor("collapsed", screenHeight);
  const half = garageSheetHeightFor("half", screenHeight);
  const expanded = garageSheetHeightFor("expanded", screenHeight);
  assert.ok(collapsed < half, "collapsed phải nhỏ hơn half");
  assert.ok(half < expanded, "half phải nhỏ hơn expanded");
});

test("chiều cao không bao giờ vượt quá chiều cao màn hình", () => {
  for (const point of GARAGE_SHEET_SNAP_POINTS) {
    for (const screenHeight of [400, 640, 800, 1200]) {
      const height = garageSheetHeightFor(point, screenHeight);
      assert.ok(height > 0, `${point}/${screenHeight} phải > 0`);
      assert.ok(
        height <= screenHeight,
        `${point}/${screenHeight} không được vượt chiều cao màn hình`,
      );
    }
  }
});

test("màn hình thấp vẫn giữ tỉ lệ (không dùng pixel cứng)", () => {
  // Nếu dùng pixel cứng, màn hình 500px sẽ cho collapsed > 30%.
  const collapsed = garageSheetHeightFor("collapsed", 500);
  assert.ok(collapsed <= 500 * 0.3);
});

test("vuốt lên đủ xa -> snap lên snap point cao hơn", () => {
  // Kéo lên (translationY giảm) -> sheet cao hơn.
  // Màn hình 800px: collapsed=200, half=400, expanded=680.
  assert.equal(snapGarageSheet("collapsed", -120, 800), "half");
  assert.equal(snapGarageSheet("collapsed", -400, 800), "expanded");
});

test("vuốt xuống đủ xa -> snap xuống snap point thấp hơn", () => {
  // Vuốt xuống (translationY dương) -> sheet THẤP hơn.
  // Màn hình 800px: collapsed=200, half=400, expanded=680.
  assert.equal(snapGarageSheet("expanded", 280, 800), "half");
  assert.equal(snapGarageSheet("half", 200, 800), "collapsed");
  assert.equal(snapGarageSheet("expanded", 480, 800), "collapsed");
});

test("vuốt quá nhẹ -> giữ nguyên snap point hiện tại", () => {
  assert.equal(snapGarageSheet("collapsed", -10, 800), "collapsed");
  assert.equal(snapGarageSheet("half", 10, 800), "half");
  assert.equal(snapGarageSheet("expanded", -10, 800), "expanded");
});

test("vuốt nhẹ nhưng đã qua nửa khoảng cách -> chọn snap point gần vị trí kết thúc", () => {
  // Kéo lên 120px từ collapsed (200) -> 320, gần half (400) hơn collapsed (200).
  const next = snapGarageSheet("collapsed", -120, 800);
  assert.equal(next, "half");
});

test("vuốt từ half lên -> expanded, không nhảy tới collapsed", () => {
  assert.equal(snapGarageSheet("half", -200, 800), "expanded");
});

test("offset luôn được clamp trong khoảng hợp lệ", () => {
  const screenHeight = 800;
  const max = garageSheetHeightFor("expanded", screenHeight);
  const min = garageSheetHeightFor("collapsed", screenHeight);

  assert.ok(clampGarageSheetOffset(99999, screenHeight) <= max);
  assert.ok(clampGarageSheetOffset(-99999, screenHeight) >= 0);
  assert.equal(clampGarageSheetOffset(50, screenHeight), 50);
  assert.ok(clampGarageSheetOffset(0, screenHeight) >= 0);
  assert.ok(
    clampGarageSheetOffset(0, screenHeight) <= garageSheetHeightFor("collapsed", screenHeight),
  );
});

test("tóm tắt khi có gara: hiện số lượng", () => {
  const summary = resolveGarageSheetSummary({
    garageCount: 3,
    mechanicCount: 1,
    loading: false,
    hasProviderError: false,
  });
  assert.ok(summary.title.includes("3"), `tiêu đề phải có số lượng: ${summary.title}`);
});

test("tóm tắt khi không có gara nhưng có thợ -> nói rõ còn thợ CareOnRoad", () => {
  const summary = resolveGarageSheetSummary({
    garageCount: 0,
    mechanicCount: 2,
    loading: false,
    hasProviderError: false,
  });
  assert.ok(
    summary.title.includes("thợ") || summary.title.includes("Thợ"),
    `phải nhắc thợ CareOnRoad: ${summary.title}`,
  );
});

test("tóm tắt khi đang tải -> nói đang tìm", () => {
  const summary = resolveGarageSheetSummary({
    garageCount: 0,
    mechanicCount: 0,
    loading: true,
    hasProviderError: false,
  });
  assert.ok(summary.title.includes("Đang"), summary.title);
});

test("tóm tắt khi provider lỗi -> nói rõ lỗi, không nói 'không tìm thấy'", () => {
  const summary = resolveGarageSheetSummary({
    garageCount: 0,
    mechanicCount: 0,
    loading: false,
    hasProviderError: true,
  });
  assert.ok(
    !summary.title.toLowerCase().includes("không tìm thấy"),
    `lỗi provider không được hiện thành empty state: ${summary.title}`,
  );
});

test("tóm tắt khi rỗng hoàn toàn -> nói rõ không có tiệm gần đó", () => {
  const summary = resolveGarageSheetSummary({
    garageCount: 0,
    mechanicCount: 0,
    loading: false,
    hasProviderError: false,
  });
  assert.ok(summary.title.includes("Chưa tìm thấy"), summary.title);
});

test("snap point hợp lệ là type an toàn", () => {
  const points: GarageSheetSnapPoint[] = ["collapsed", "half", "expanded"];
  assert.equal(points.length, 3);
  assert.equal(GARAGE_SHEET_COLLAPSED_FRACTION, 0.25);
});
