/**
 * Shared contracts for the nearby repair-garage read model.
 *
 * The response shape is provider-neutral on purpose: the mobile app must not
 * depend on the Google Places payload shape, and the backend must be able to
 * change providers without touching the client contract.
 */

export type PlacesProviderStatus =
  | "available"
  | "disabled"
  | "quota_exceeded"
  | "rate_limited"
  | "timeout"
  | "unavailable"
  | "invalid_response";

export type PlacesProviderFailureReason =
  | "provider_disabled"
  | "provider_quota"
  | "provider_rate_limited"
  | "provider_auth"
  | "provider_error"
  | "provider_unavailable"
  | "provider_timeout"
  | "provider_invalid_response";

export type PlacesProviderInput = {
  latitude: number;
  longitude: number;
  radiusMeters: number;
};

/**
 * A provider place, already normalized to a provider-neutral shape.
 *
 * Optional fields are `null` (not `0` and not `""`) when the provider did not
 * supply them. The backend never fabricates a rating, an address, a phone
 * number, or an open/closed state.
 */
export type PlacesProviderPlace = {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  address: string | null;
  rating: number | null;
  ratingCount: number | null;
  isOpen: boolean | null;
  phoneNumber: string | null;
  googleMapsUri: string | null;
  primaryType: string | null;
};

export type PlacesProviderResult = {
  places: PlacesProviderPlace[];
};

export type NearbyGarage = {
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
};

export type CareOnRoadMechanicMarker = {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  distance_meters: number;
  rating_avg: number | null;
  rating_count: number;
  is_available: boolean;
  profile_status: string;
};

export type NearbyGarageResult = {
  center: { latitude: number; longitude: number };
  radius_meters: number;
  garages: NearbyGarage[];
  mechanics: CareOnRoadMechanicMarker[];
  provider_status: PlacesProviderStatus;
  provider_message: string | null;
  cached: boolean;
  generated_at: string;
};

/**
 * Rider-safe Vietnamese message for each non-`available` provider state.
 *
 * The mobile app renders this verbatim, so it must never contain provider
 * internals, raw error text, or credentials.
 */
export const PROVIDER_MESSAGES: Record<
  Exclude<PlacesProviderStatus, "available">,
  string
> = {
  disabled:
    "Tính năng tìm tiệm sửa xe đang được cấu hình. Vui lòng thử lại sau.",
  quota_exceeded:
    "Đã vượt giới hạn tìm kiếm hôm nay. Vui lòng thử lại sau.",
  rate_limited: "Có quá nhiều yêu cầu tìm kiếm. Vui lòng thử lại sau.",
  timeout: "Tìm kiếm mất quá nhiều thời gian. Vui lòng thử lại.",
  unavailable:
    "Không thể tìm tiệm sửa xe lúc này. Vui lòng thử lại sau.",
  invalid_response:
    "Kết quả tìm kiếm không hợp lệ. Vui lòng thử lại sau."
};
