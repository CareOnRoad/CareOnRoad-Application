/**
 * Client wrapper cho endpoint chỉ đường.
 *
 * Backend contract: `GET /api/v1/places/directions?from_lat=&from_lng=&to_lat=&to_lng=&vehicle=`
 *
 * Lỗi provider KHÔNG làm fail request: backend trả HTTP 200 với
 * `provider_status` + `provider_message` và geometry rỗng. Client phải hiển
 * thị đúng thông điệp đó, không được ném lỗi và không được vẽ đường rỗng.
 */
import { apiGet } from '@/lib/api';

import type { PlacesProviderStatus } from '@/lib/places-service';

export type PlaceDirectionsVehicle = 'motorcycle' | 'car';

/**
 * Hình học GeoJSON của tuyến đường.
 *
 * `coordinates` là danh sách `[longitude, latitude]` — thứ tự GeoJSON, KHÁC
 * với thứ tự `latitude`/`longitude` dùng ở phần còn lại của API.
 */
export interface PlaceDirectionsGeometry {
  type: 'LineString';
  coordinates: [number, number][];
}

export interface PlaceDirectionsResult {
  origin: { latitude: number; longitude: number };
  destination: { latitude: number; longitude: number };
  vehicle: PlaceDirectionsVehicle;
  /** True khi provider từ chối `motorcycle` và backend fallback sang `car`. */
  vehicle_fallback: boolean;
  distance_meters: number | null;
  duration_seconds: number | null;
  geometry: PlaceDirectionsGeometry;
  provider_status: PlacesProviderStatus;
  provider_message: string | null;
  cached: boolean;
  generated_at: string;
}

/**
 * Gọi backend để lấy tuyến đường.
 *
 * @param params.toLatitude/toLongitude garage được chọn.
 * @param params.fromLatitude/fromLongitude vị trí hiện tại của rider.
 * @param params.vehicle mặc định `motorcycle` (sản phẩm phục vụ xe máy).
 */
export async function fetchPlaceDirections(params: {
  fromLatitude: number;
  fromLongitude: number;
  toLatitude: number;
  toLongitude: number;
  vehicle?: PlaceDirectionsVehicle;
  signal?: AbortSignal;
}): Promise<PlaceDirectionsResult> {
  const res = await apiGet<PlaceDirectionsResult>('/api/v1/places/directions', {
    query: {
      from_lat: params.fromLatitude,
      from_lng: params.fromLongitude,
      to_lat: params.toLatitude,
      to_lng: params.toLongitude,
      vehicle: params.vehicle ?? 'motorcycle',
    },
    ...(params.signal ? { signal: params.signal } : {}),
  });
  return {
    ...res,
    vehicle_fallback: res.vehicle_fallback ?? false,
    distance_meters: res.distance_meters ?? null,
    duration_seconds: res.duration_seconds ?? null,
    provider_message: res.provider_message ?? null,
    cached: res.cached ?? false,
    geometry: res.geometry ?? { type: 'LineString', coordinates: [] },
  };
}
