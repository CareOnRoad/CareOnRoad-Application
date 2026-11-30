/**
 * Deep-link helpers for the Map tab.
 *
 * - Gọi điện: `tel:<phone>`.
 * - Chỉ đường: ưu tiên app bản đồ qua `google.navigation:`; nếu thiết bị
 *   không có app bản đồ thì mở web map.
 *
 * Lưu ý về `mode=d`: Android maps hỗ trợ `driving` / `bicycling` / `transit`
 * nhưng KHÔNG có chế độ đi xe máy, nên `driving` là lựa chọn đáng tin cậy
 * nhất. Biến thể `bicycling` không có trên mọi thiết bị.
 */
import { Linking } from 'react-native';

/**
 * URL mở app bản đồ với điểm đến.
 */
export function buildDirectionsUrl(latitude: number, longitude: number): string {
  return `google.navigation:q=${latitude},${longitude}&mode=d`;
}

/**
 * URL bản đồ web (fallback khi thiết bị không có app bản đồ).
 */
export function buildWebDirectionsUrl(latitude: number, longitude: number): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${latitude},${longitude}`;
}

/**
 * URL quay số. Trả `null` khi không có số điện thoại để caller KHÔNG render
 * nút gọi (thay vì render nút hỏng).
 */
export function buildTelUrl(phone: string | null | undefined): string | null {
  const trimmed = phone?.trim();
  if (!trimmed) return null;
  const digits = trimmed.replace(/[^\d+]/g, '');
  if (!digits || digits === '+') return null;
  return `tel:${digits}`;
}

/**
 * Mở app bản đồ để chỉ đường, fallback sang web map.
 *
 * @returns `true` nếu mở được app bản đồ, `false` nếu phải dùng web map.
 */
export async function openDirections(
  latitude: number,
  longitude: number,
): Promise<boolean> {
  const nativeUrl = buildDirectionsUrl(latitude, longitude);
  try {
    const supported = await Linking.canOpenURL(nativeUrl);
    if (supported) {
      await Linking.openURL(nativeUrl);
      return true;
    }
  } catch {
    // ignore - fallback sang web
  }
  try {
    await Linking.openURL(buildWebDirectionsUrl(latitude, longitude));
  } catch {
    // ignore - không mở được
  }
  return false;
}

/**
 * Mở trình quay số của hệ điều hành.
 */
export async function openDialer(phone: string | null | undefined): Promise<boolean> {
  const url = buildTelUrl(phone);
  if (!url) return false;
  try {
    const supported = await Linking.canOpenURL(url);
    if (!supported) return false;
    await Linking.openURL(url);
    return true;
  } catch {
    return false;
  }
}
