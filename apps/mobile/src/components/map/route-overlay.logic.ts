/**
 * Helper thuần cho RouteOverlay — format nhãn tuyến đường + dựng GeoJSON.
 *
 * File này KHÔNG import React / React Native để unit-test được trực tiếp bằng
 * `node --test`.
 *
 * Hình học đến từ backend theo thứ tự GeoJSON: `[longitude, latitude]`.
 */
import type { PlaceDirectionsGeometry } from '@/lib/place-directions-service';

/**
 * Format quãng đường.
 *
 * - `< 1000` -> mét (`"245 m"`).
 * - `>= 1000` -> km với dấu phẩy thập phân (`"1,2 km"`) chuẩn tiếng Việt.
 * - `null` -> `"—"`, KHÔNG đoán.
 */
export function formatRouteDistanceLabel(
  distanceMeters: number | null | undefined,
): string {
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
 * Format thời gian đi.
 *
 * - `< 60 giây` -> `"45 giây"`.
 * - `< 60 phút` -> `"12 phút"`.
 * - `>= 60 phút` -> `"1 giờ 5 phút"`.
 * - `null` -> `"—"`.
 */
export function formatRouteDurationLabel(
  durationSeconds: number | null | undefined,
): string {
  if (typeof durationSeconds !== 'number' || !Number.isFinite(durationSeconds)) {
    return '—';
  }
  const total = Math.round(durationSeconds);
  if (total < 60) {
    return `${Math.max(0, total)} giây`;
  }
  const minutes = Math.round(total / 60);
  if (minutes < 60) {
    return `${minutes} phút`;
  }
  const hours = Math.floor(minutes / 60);
  const restMinutes = minutes % 60;
  return restMinutes > 0
    ? `${hours} giờ ${restMinutes} phút`
    : `${hours} giờ`;
}

/**
 * Dựng GeoJSON FeatureCollection cho lớp đường của MapLibre.
 *
 * Trả `null` khi geometry rỗng hoặc không hợp lệ — vẽ đường rỗng sẽ hiện
 * một lớp vô nghĩa và che mất trạng thái "chưa có tuyến đường".
 */
export function routeCoordinatesToGeoJson(
  geometry: PlaceDirectionsGeometry | null | undefined,
): {
  type: 'FeatureCollection';
  features: {
    type: 'Feature';
    properties: Record<string, unknown>;
    geometry: { type: 'LineString'; coordinates: [number, number][] };
  }[];
} | null {
  const coordinates = geometry?.coordinates;
  if (!Array.isArray(coordinates) || coordinates.length < 2) {
    return null;
  }
  const valid = coordinates.filter(
    (point) =>
      Array.isArray(point) &&
      point.length >= 2 &&
      Number.isFinite(point[0]) &&
      Number.isFinite(point[1]),
  );
  if (valid.length < 2) {
    return null;
  }
  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: {},
        geometry: {
          type: 'LineString',
          coordinates: valid.map((point) => [point[0], point[1]] as [number, number]),
        },
      },
    ],
  };
}
