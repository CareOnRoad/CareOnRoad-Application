/**
 * Helper thuần cho Map tab — phân loại marker + format nhãn.
 *
 * File này KHÔNG import React / React Native để có thể unit-test trực tiếp
 * bằng `node --test` (xem `src/components/map/__tests__/garage-marker.test.mts`).
 *
 * Quyết định thiết kế (FR-025): marker phân biệt bằng ICON **và** màu, không
 * chỉ bằng màu — nhiều người dùng không phân biệt được màu sắc, và màu là
 * tín hiệu không truy cập được.
 */

export type MarkerKind = 'rider' | 'garage' | 'mechanic';

/**
 * Khoá icon dùng để render marker. Icon là tín hiệu chính phân biệt marker.
 *
 * - `shield`     : thợ CareOnRoad đang sẵn sàng nhận việc.
 * - `shield-off` : thợ CareOnRoad đang bận / không nhận việc.
 */
export type MarkerIconKey = 'navigation' | 'wrench' | 'shield' | 'shield-off';

/**
 * Tên token màu (`theme-tokens.ts`) cho từng loại marker.
 *
 * - `rider` -> `primary` (màu thương hiệu, dễ thấy).
 * - `garage` -> `accent` (amber, "tiệm bên ngoài").
 * - `mechanic` -> `success` (green, "thợ CareOnRoad").
 * - `mutedForeground` -> thợ đang bận (mờ đi nhưng icon vẫn khác).
 */
export type MarkerAccentToken =
  | 'primary'
  | 'accent'
  | 'success'
  | 'mutedForeground';

export interface MarkerInput {
  kind: MarkerKind;
  latitude: number;
  longitude: number;
  label: string;
  /** Khoảng cách (mét) từ điểm tâm. `null` = không xác định. */
  distanceMeters?: number | null;
  /** Rating trung bình (0-5). `null` = chưa có đánh giá. */
  rating?: number | null;
  /** Số lượt đánh giá. `null` = không xác định. */
  ratingCount?: number | null;
  /**
   * Chỉ áp dụng cho marker `mechanic`: `true` = thợ đang nhận việc,
   * `false` = thợ đang bận. Icon khác nhau để phân biệt không chỉ bằng màu.
   */
  available?: boolean | null;
}

export interface MarkerData {
  kind: MarkerKind;
  iconKey: MarkerIconKey;
  accent: MarkerAccentToken;
  latitude: number;
  longitude: number;
  label: string;
  distanceLabel: string;
  ratingLabel: string;
}

const ICON_BY_KIND: Record<MarkerKind, MarkerIconKey> = {
  rider: 'navigation',
  garage: 'wrench',
  mechanic: 'shield',
};

const ACCENT_BY_KIND: Record<MarkerKind, MarkerAccentToken> = {
  rider: 'primary',
  garage: 'accent',
  mechanic: 'success',
};

/**
 * Dựng dữ liệu marker chuẩn hoá từ garage / mechanic / rider.
 *
 * Với marker `mechanic`, `available === false` đổi icon sang `shield-off` và
 * màu sang `mutedForeground` — thợ đang bận vẫn hiện (rider có thể thấy mạng
 * lưới CareOnRoad) nhưng phân biệt được bằng ICON chứ không chỉ bằng màu.
 */
export function buildMarkerData(input: MarkerInput): MarkerData {
  const isBusyMechanic = input.kind === 'mechanic' && input.available === false;
  return {
    kind: input.kind,
    iconKey: isBusyMechanic ? 'shield-off' : ICON_BY_KIND[input.kind],
    accent: isBusyMechanic ? 'mutedForeground' : ACCENT_BY_KIND[input.kind],
    latitude: input.latitude,
    longitude: input.longitude,
    label: input.label,
    distanceLabel: formatDistanceLabel(input.distanceMeters ?? null),
    ratingLabel: formatRatingLabel(input.rating ?? null, input.ratingCount ?? null),
  };
}

/**
 * Format khoảng cách.
 *
 * - `< 1000` -> mét (`"245 m"`).
 * - `>= 1000` -> km với **dấu phẩy** thập phân (`"1,2 km"`) đúng chuẩn tiếng
 *   Việt (không phải `"1.2 km"`).
 * - `null` -> `"—"`, KHÔNG đoán.
 */
export function formatDistanceLabel(distanceMeters: number | null | undefined): string {
  if (typeof distanceMeters !== 'number' || !Number.isFinite(distanceMeters)) {
    return '—';
  }
  if (distanceMeters < 1000) {
    return `${Math.round(distanceMeters)} m`;
  }
  const km = distanceMeters / 1000;
  return `${km.toFixed(1).replace('.', ',')} km`;
}

/**
 * Format rating.
 *
 * - Chưa có rating -> `"Chưa có đánh giá"` (KHÔNG dùng `0` — "chưa đánh giá"
 *   và "0 sao" là hai thông điệp khác nhau).
 * - Có rating + số lượt -> `"4,5 ★ (120)"`.
 * - Có rating, không rõ số lượt -> `"4,2 ★"`.
 */
export function formatRatingLabel(
  rating: number | null | undefined,
  ratingCount: number | null | undefined,
): string {
  if (typeof rating !== 'number' || !Number.isFinite(rating)) {
    return 'Chưa có đánh giá';
  }
  const ratingText = rating.toFixed(1).replace('.', ',');
  if (typeof ratingCount === 'number' && Number.isFinite(ratingCount)) {
    return `${ratingText} ★ (${Math.round(ratingCount)})`;
  }
  return `${ratingText} ★`;
}

/**
 * Format trạng thái mở/đóng cửa.
 *
 * `null` -> `"—"` (KHÔNG đoán trạng thái khi provider không trả về).
 */
export function formatOpenLabel(isOpen: boolean | null | undefined): string {
  if (isOpen === true) return 'Đang mở cửa';
  if (isOpen === false) return 'Đã đóng cửa';
  return '—';
}
