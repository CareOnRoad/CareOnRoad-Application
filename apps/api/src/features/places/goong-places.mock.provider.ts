import type { PlacesProvider } from "./places.provider";
import type {
  PlacesProviderInput,
  PlacesProviderPlace,
  PlacesProviderResult
} from "./places.types";

/**
 * Mock provider — sinh dữ liệu mẫu định vị quanh toạ độ rider.
 *
 * Vì sao là một provider THẬT chứ không phải fixture test?
 *   - Cho phép kiểm chứng UI trước khi có Goong key (rider thấy marker,
 *     danh sách, bottom sheet, dark mode, chỉ đường) mà không đốt quota.
 *   - Đi qua đúng đường service/cache/rate-limit như production, nên một lỗi
 *     ở tầng orchestration vẫn bị lộ ra.
 *
 * Quan trọng: mock mode là trạng thái RIÊNG với "chưa có key". Không có
 * key -> provider `disabled` (rider thấy "đang được cấu hình"). Mock mode ->
 * provider `available` với cờ `mock: true` (rider thấy dữ liệu như thật).
 * Gộp hai thứ này lại sẽ làm một key thiếu trông như feature đang chạy.
 *
 * Mock KHÔNG bịa dữ liệu: không rating, không số điện thoại, không trạng thái
 * mở/đóng — đúng như capability contract quy định.
 */
export class MockPlacesProvider implements PlacesProvider {
  readonly source = "mock" as const;

  async searchNearby(
    input: PlacesProviderInput
  ): Promise<PlacesProviderResult> {
    return { places: buildMockGarages(input) };
  }
}

/**
 * Mẫu 8 tiệm, dùng lại vòng lặp để mọi lần tìm kiếm đều có dữ liệu.
 *
 * Offset tối đa ~0.03 độ (~3,3 km) nằm trong bán kính tìm kiếm mặc định.
 */
const MOCK_GARAGE_NAMES = [
  "Tiệm sửa xe Minh Phát",
  "Gara Tân Phát",
  "Trung tâm sửa xe Hoàng Long",
  "Tiệm sửa xe Thanh Phong",
  "Gara Quốc Bảo",
  "Tiệm sửa xe Kim Long",
  "Trung tâm sửa xe Đại Nam",
  "Gara Bảo Hưng"
] as const;

/** Offset toạ độ (độ) cho từng tiệm mẫu. */
const MOCK_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [0.004, 0.003],
  [-0.008, 0.006],
  [0.011, -0.007],
  [-0.015, -0.004],
  [0.019, 0.011],
  [-0.022, 0.014],
  [0.026, -0.018],
  [-0.029, -0.021]
];

function buildMockGarages(
  input: PlacesProviderInput
): PlacesProviderPlace[] {
  return MOCK_GARAGE_NAMES.map((name, index) => {
    const [latOffset, lngOffset] = MOCK_OFFSETS[index]!;
    return {
      id: `mock-garage-${index + 1}`,
      name,
      latitude: input.latitude + latOffset,
      longitude: input.longitude + lngOffset,
      // Không có địa chỉ / rating / điện thoại / trạng thái mở cửa: mock
      // không được bịa dữ liệu mà provider thật không cung cấp.
      distanceMeters: undefined
    };
  });
}
