/**
 * Helper thuần cho style vector của Goong.
 *
 * File này KHÔNG import React / React Native để có thể unit-test trực tiếp
 * bằng `node --test`.
 *
 * Vì sao style URL là thứ duy nhất chứa key trong bundle mobile:
 *   - `EXPO_PUBLIC_GOONG_MAPTILES_KEY` là key Maptiles, bị giới hạn theo
 *     domain/tầng sử dụng, KHÔNG phải secret.
 *   - `GOONG_API_KEY` (REST) là secret backend-only và KHÔNG BAO GIỜ được
 *     đưa vào mobile bundle.
 */

/**
 * Gốc URL của Goong Maptiles.
 */
export const GOONG_MAP_STYLE_BASE_URL = 'https://tiles.goong.io/assets';

/**
 * Hai style vector chính thức của Goong.
 *
 * - `street` -> bản đồ sáng (tên file `goong_map_web.json`).
 * - `dark`   -> bản đồ tối  (`goong_map_dark.json`).
 */
export type GoongMapStyleId = 'street' | 'dark';

/**
 * File style tương ứng với từng style id.
 */
const STYLE_FILE_BY_ID: Record<GoongMapStyleId, string> = {
  street: 'goong_map_web.json',
  dark: 'goong_map_dark.json',
};

/**
 * Dựng URL style vector.
 *
 * Trả `null` khi thiếu key — tốt hơn là dựng một URL không hợp lệ, vì bản đồ
 * sẽ hiện lưới trắng và không có thông báo lỗi nào cho người dùng. UI cần
 * một trạng thái "chưa cấu hình" rõ ràng (FR-020).
 */
export function goongMapStyleUrl(
  styleId: GoongMapStyleId,
  apiKey: string | null | undefined,
): string | null {
  const trimmed = typeof apiKey === 'string' ? apiKey.trim() : '';
  if (!trimmed) {
    return null;
  }
  return `${GOONG_MAP_STYLE_BASE_URL}/${STYLE_FILE_BY_ID[styleId]}?api_key=${encodeURIComponent(trimmed)}`;
}

/**
 * Chọn style theo color scheme của app.
 *
 * Scheme lạ -> `street` (style sáng) vì đó là lựa chọn an toàn, và sáng hơn
 * luôn đọc được.
 */
export function goongMapStyleIdForScheme(
  scheme: string | null | undefined,
): GoongMapStyleId {
  return scheme === 'dark' ? 'dark' : 'street';
}
