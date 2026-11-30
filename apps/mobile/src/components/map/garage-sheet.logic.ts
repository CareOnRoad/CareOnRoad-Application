/**
 * Logic thuần cho bottom sheet của Map tab.
 *
 * Tách khỏi component để unit-test được bằng `node --test` (giống
 * `src/lib/map-markers.ts`): component dùng `react-native-reanimated` +
 * `react-native-gesture-handler` nên không chạy được ngoài React Native.
 *
 * Vì sao cần file này?
 *  - Sheet cũ dùng container cao CỐ ĐỊNH (420px) và chỉ 2 trạng thái, nên
 *    "thu gọn" chỉ là dịch panel xuống ~288px — panel vẫn chiếm ~nửa màn
 *    hình và không vuốt được.
 *  - Sheet mới có 3 snap point thật với chiều cao thay đổi theo TỈ LỆ màn
 *    hình, nên bản đồ luôn lộ phần lớn màn hình ở trạng thái thu gọn.
 *
 * Mọi hằng số ở đây là pixel-free: chỉ có tỉ lệ / ngưỡng, để màn hình nhỏ
 * (điện thoại 5") không bị sheet phủ quá nửa màn hình.
 */

/** Các trạng thái (snap point) của sheet. */
export type GarageSheetSnapPoint = "collapsed" | "half" | "expanded";

/** Thứ tự từ thu gọn nhất đến mở rộng nhất. */
export const GARAGE_SHEET_SNAP_POINTS: readonly GarageSheetSnapPoint[] = [
  "collapsed",
  "half",
  "expanded",
];

/**
 * Tỉ lệ chiều cao màn hình ở trạng thái thu gọn.
 *
 * 25% nằm trong khoảng 20-25% mà spec yêu cầu: đủ chỗ cho thanh kéo +
 * tiêu đề + tóm tắt 1 dòng, đồng thời lộ rõ bản đồ và các marker.
 */
export const GARAGE_SHEET_COLLAPSED_FRACTION = 0.25;

/** Tỉ lệ chiều cao màn hình ở trạng thái nửa. */
export const GARAGE_SHEET_HALF_FRACTION = 0.5;

/**
 * Tỉ lệ chiều cao màn hình ở trạng thái mở rộng.
 *
 * 85% thay vì 100% để vẫn thấy viền bản đồ phía trên — người dùng không
 * bao giờ hoàn toàn mất ngữ cảnh bản đồ.
 */
export const GARAGE_SHEET_EXPANDED_FRACTION = 0.85;

/**
 * Chiều cao tối thiểu của sheet ở trạng thái thu gọn (px).
 *
 * Chặn dưới để trên màn hình rất thấp (landscape / split screen) sheet không
 * bị bé quá mức và mất thanh kéo.
 */
export const GARAGE_SHEET_MIN_COLLAPSED_HEIGHT = 120;

/**
 * Chiều cao tối thiểu của sheet ở trạng thái mở rộng (px).
 */
export const GARAGE_SHEET_MIN_EXPANDED_HEIGHT = 280;

/**
 * Ngưỡng vuốt (px) để chuyển sang snap point kế cận.
 *
 * 48px là con số khuyến nghị cho "kéo đủ xa" trên mobile.
 */
export const GARAGE_SHEET_DRAG_THRESHOLD = 48;

/**
 * Chiều cao thật của sheet cho một snap point, tính theo chiều cao màn hình.
 *
 * @param snap         trạng thái muốn hiển thị
 * @param screenHeight chiều cao màn hình (px)
 */
export function garageSheetHeightFor(
  snap: GarageSheetSnapPoint,
  screenHeight: number,
): number {
  const height = Math.max(screenHeight, 1);

  if (snap === "collapsed") {
    return Math.max(
      Math.round(height * GARAGE_SHEET_COLLAPSED_FRACTION),
      GARAGE_SHEET_MIN_COLLAPSED_HEIGHT,
    );
  }
  if (snap === "half") {
    return Math.max(
      Math.round(height * GARAGE_SHEET_HALF_FRACTION),
      GARAGE_SHEET_MIN_COLLAPSED_HEIGHT,
    );
  }
  return Math.min(
    Math.max(
      Math.round(height * GARAGE_SHEET_EXPANDED_FRACTION),
      GARAGE_SHEET_MIN_EXPANDED_HEIGHT,
    ),
    height,
  );
}

/**
 * Chọn snap point khi người dùng thả tay.
 *
 * Cách tính: PROJECT vị trí thả tay xuống các snap point rồi chọn cái gần
 * nhất. Đây là cách bottom sheet chuẩn hoạt động — vuốt xa thì tới được
 * snap point xa, vuốt nhẹ thì chỉ nhích một bậc. Người dùng luôn kiểm soát
 * được vị trí cuối cùng bằng cách nhìn sheet bám theo ngón tay.
 *
 * @param current       snap point hiện tại
 * @param translationY  khoảng dịch chuyển dọc (px, âm = vuốt lên)
 * @param screenHeight  chiều cao màn hình (px) để quy đổi chiều cao
 */
export function snapGarageSheet(
  current: GarageSheetSnapPoint,
  translationY: number,
  screenHeight: number,
): GarageSheetSnapPoint {
  const currentHeight = garageSheetHeightFor(current, screenHeight);
  // Vuốt lên (translationY âm) -> sheet CAO hơn (lộ thêm nội dung).
  const projectedHeight = currentHeight - translationY;

  let best: GarageSheetSnapPoint = current;
  let bestDistance = Number.POSITIVE_INFINITY;

  for (const point of GARAGE_SHEET_SNAP_POINTS) {
    const distance = Math.abs(garageSheetHeightFor(point, screenHeight) - projectedHeight);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = point;
    }
  }

  return best;
}

/**
 * Giới hạn khoảng dịch chuyển trong khoảng hợp lệ.
 *
 * Không cho sheet trượt quá chiều cao mở rộng (trượt xuống quá sức sẽ để lộ
 * nền trống phía dưới) và không cho trượt quá 0 (vuốt lên quá sức sẽ đẩy
 * sheet khỏi màn hình).
 */
export function clampGarageSheetOffset(
  offset: number,
  screenHeight: number,
): number {
  const max = garageSheetHeightFor("expanded", screenHeight);
  if (!Number.isFinite(offset)) return 0;
  return Math.min(Math.max(offset, 0), max);
}

export interface GarageSheetSummaryInput {
  /** Số tiệm sửa xe bên ngoài. */
  garageCount: number;
  /** Số thợ CareOnRoad trong bán kính. */
  mechanicCount: number;
  /** Đang tải dữ liệu. */
  loading: boolean;
  /** Provider trả về lỗi (auth / quota / timeout...). */
  hasProviderError: boolean;
}

export interface GarageSheetSummary {
  /** Dòng tiêu đề trên thanh kéo. */
  title: string;
  /** Dòng phụ (mô tả ngắn) — có thể rỗng. */
  subtitle: string;
}

/**
 * Tóm tắt trạng thái cho thanh kéo.
 *
 * Ràng buộc quan trọng: khi provider LỖI, tiêu đề KHÔNG được trở thành
 * "không tìm thấy" — đó là hai thông điệp khác nhau và việc gộp chung
 * khiến người dùng tưởng bản đồ rỗng bị lỗi.
 */
export function resolveGarageSheetSummary(
  input: GarageSheetSummaryInput,
): GarageSheetSummary {
  const { garageCount, mechanicCount, loading, hasProviderError } = input;

  if (loading) {
    return {
      title: "Đang tìm tiệm sửa xe gần đây…",
      subtitle: "",
    };
  }

  if (hasProviderError) {
    return {
      title: "Không tải được dữ liệu bản đồ",
      subtitle: "Dịch vụ bản đồ đang gặp sự cố. Vuốt lên để xem chi tiết.",
    };
  }

  if (garageCount > 0) {
    const suffix = mechanicCount > 0 ? ` · ${mechanicCount} thợ CareOnRoad` : "";
    return {
      title: `${garageCount} tiệm sửa xe gần nhất${suffix}`,
      subtitle: "Vuốt lên để xem danh sách đầy đủ",
    };
  }

  if (mechanicCount > 0) {
    return {
      title: `${mechanicCount} thợ CareOnRoad gần đây`,
      subtitle: "Chưa thấy tiệm sửa xe bên ngoài trong bán kính này",
    };
  }

  return {
    title: "Chưa tìm thấy tiệm sửa xe gần đây",
    subtitle: "Vuốt lên để xem chi tiết",
  };
}
