/**
 * Helper thuần cho GarageCard — quyết định affordance nào được render.
 *
 * File này KHÔNG import React / React Native để unit-test được trực tiếp bằng
 * `node --test`.
 *
 * Contract là CAPABILITY-BASED: provider (Goong Place Detail v2) không tài liệu
 * `phone` / `rating` / `opening_hours`, nên backend VẮNG field không có thay vì
 * trả `null` hay `0`. Vì vậy UI phải quyết định "có render hay không" dựa
 * trên sự hiện diện thực sự của field — không dựa trên giá trị falsy.
 */
import type { NearbyGarage } from '@/lib/places-service';

/**
 * Có nút gọi hay không.
 *
 * Chỉ true khi garage thực sự có số điện thoại khác rỗng.
 */
export function hasCallAction(garage: Pick<NearbyGarage, 'phone_number'>): boolean {
  const phone = garage.phone_number?.trim();
  return Boolean(phone);
}

/**
 * Có hiển thị dòng địa chỉ hay không.
 */
export function hasAddress(garage: Pick<NearbyGarage, 'address'>): boolean {
  return Boolean(garage.address?.trim());
}

/**
 * Nhãn rating của garage.
 *
 * - Không có rating -> `"Chưa có đánh giá"` (KHÔNG dùng `0`).
 * - Có rating + số lượt -> `"4,5 ★ (120)"`.
 *
 * Dấu phẩy thập phân theo chuẩn tiếng Việt.
 */
export function ratingLabelFor(
  garage: Pick<NearbyGarage, 'rating' | 'rating_count'>,
): string {
  const rating = garage.rating;
  if (typeof rating !== 'number' || !Number.isFinite(rating)) {
    return 'Chưa có đánh giá';
  }
  const ratingText = rating.toFixed(1).replace('.', ',');
  const count = garage.rating_count;
  if (typeof count === 'number' && Number.isFinite(count)) {
    return `${ratingText} ★ (${Math.round(count)})`;
  }
  return `${ratingText} ★`;
}

/**
 * Nhãn trạng thái mở/đóng cửa.
 *
 * - `true` -> `"Đang mở cửa"`, `false` -> `"Đã đóng cửa"`.
 * - Không có dữ liệu -> `"—"`. KHÔNG đoán trạng thái khi provider không trả về.
 */
export function openLabelFor(garage: Pick<NearbyGarage, 'is_open'>): string {
  if (garage.is_open === true) return 'Đang mở cửa';
  if (garage.is_open === false) return 'Đã đóng cửa';
  return '—';
}

/**
 * Có render badge trạng thái mở/đóng hay không.
 *
 * Provider không có dữ liệu giờ mở cửa -> KHÔNG render badge, thay vì render
 * một badge "—" trông như lỗi hiển thị.
 */
export function hasOpenBadge(garage: Pick<NearbyGarage, 'is_open'>): boolean {
  return garage.is_open === true || garage.is_open === false;
}
