/**
 * Client wrapper cho endpoint tìm tiệm sửa xe gần nhất.
 *
 * Backend contract: `GET /api/v1/places/nearby?lat=&lng=&radius=`
 * (xem `specs/024-mobile-map-goong-migration/contracts/nearby-garages.openapi.yaml`).
 *
 * Endpoint là read-only: không tạo service request, assignment, quote hay
 * payment, và không lưu toạ độ rider vào database.
 *
 * Provider chính thức là Goong Maps (goong.io). Goong Place Detail v2 KHÔNG
 * tài liệu `phone` / `rating` / `opening_hours`, nên contract là
 * CAPABILITY-BASED: field provider không cung cấp thì VẮNG MẶT khỏi object
 * (không phải `null`, không phải `0`), và `fields` liệt kê đúng những gì
 * thực sự có.
 */
import { apiGet } from '@/lib/api';

export type PlacesProviderStatus =
  | 'available'
  | 'disabled'
  | 'quota_exceeded'
  | 'rate_limited'
  | 'timeout'
  | 'unavailable'
  | 'invalid_response';

/**
 * Optional field của một garage.
 */
export type NearbyGarageOptionalField =
  | 'address'
  | 'rating'
  | 'rating_count'
  | 'is_open'
  | 'phone_number'
  | 'maps_uri'
  | 'primary_type'
  | 'distance_meters';

export interface NearbyGarage {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  distance_meters: number;
  /** Chỉ có mặt khi provider cung cấp địa chỉ. */
  address?: string;
  /** Chỉ có mặt khi provider cung cấp điểm đánh giá (0..5). */
  rating?: number;
  rating_count?: number;
  is_open?: boolean;
  phone_number?: string;
  /** Deep-link mở app bản đồ của máy. */
  maps_uri?: string;
  primary_type?: string;
  /** Danh sách optional field thực sự có mặt trên garage này. */
  fields?: NearbyGarageOptionalField[];
}

export interface CareOnRoadMechanicMarker {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  distance_meters: number;
  rating_avg: number | null;
  rating_count: number;
  is_available: boolean;
  profile_status: string;
}

export interface NearbyGarageResult {
  center: { latitude: number; longitude: number };
  radius_meters: number;
  garages: NearbyGarage[];
  mechanics: CareOnRoadMechanicMarker[];
  provider_status: PlacesProviderStatus;
  provider_message: string | null;
  cached: boolean;
  /** True khi dữ liệu đến từ mock provider của backend. */
  mock: boolean;
  generated_at: string;
}

export const DEFAULT_SEARCH_RADIUS_METERS = 3000;

/**
 * Gọi backend tìm tiệm sửa xe + thợ CareOnRoad gần vị trí hiện tại.
 */
export async function fetchNearbyGarages(params: {
  latitude: number;
  longitude: number;
  radius?: number;
  signal?: AbortSignal;
}): Promise<NearbyGarageResult> {
  const res = await apiGet<NearbyGarageResult>('/api/v1/places/nearby', {
    query: {
      lat: params.latitude,
      lng: params.longitude,
      radius: params.radius ?? DEFAULT_SEARCH_RADIUS_METERS,
    },
    ...(params.signal ? { signal: params.signal } : {}),
  });
  return {
    ...res,
    garages: res.garages ?? [],
    mechanics: res.mechanics ?? [],
    mock: res.mock ?? false,
  };
}
