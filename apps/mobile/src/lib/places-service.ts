/**
 * Client wrapper cho endpoint tìm tiệm sửa xe gần nhất.
 *
 * Backend contract: `GET /api/v1/places/nearby?lat=&lng=&radius=`
 * (xem `specs/023-mobile-map-garage-nearby/contracts/nearby-garages.openapi.yaml`).
 *
 * Endpoint là read-only: không tạo service request, assignment, quote hay
 * payment, và không lưu toạ độ rider vào database.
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

export interface NearbyGarage {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  address: string | null;
  distance_meters: number;
  rating: number | null;
  rating_count: number | null;
  is_open: boolean | null;
  phone_number: string | null;
  google_maps_uri: string | null;
  primary_type: string | null;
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
  };
}
