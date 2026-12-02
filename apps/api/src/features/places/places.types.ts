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
 * The shape is **capability-based**: an optional field the provider did not
 * supply is ABSENT (`undefined`), not `null` and not `0`. This matters because
 * Goong Place Detail v2 documents no phone number, no rating and no opening
 * hours. Encoding "we do not know" as `null` would make it indistinguishable
 * from "rated 0" and "closed", and would force another breaking contract change
 * on the next provider swap.
 */
export type PlacesProviderPlace = {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  /** Present only when the provider supplied an address. */
  address?: string;
  /** Present only when the provider supplied a rating (0..5). */
  rating?: number;
  /** Present only when the provider supplied a rating count. */
  ratingCount?: number;
  /** Present only when the provider supplied an open/closed state. */
  isOpen?: boolean;
  /** Present only when the provider supplied a phone number. */
  phoneNumber?: string;
  /** Device maps-app deep link. Present when the backend could build one. */
  mapsUri?: string;
  /** Provider-specific type token, when the provider exposes one. */
  primaryType?: string;
  /** Provider-reported distance from the search origin, when it computed one. */
  distanceMeters?: number;
};

export type PlacesProviderResult = {
  places: PlacesProviderPlace[];
};

/**
 * Optional properties of a garage that the active provider may or may not
 * supply. The wire response carries a `fields` array listing the ones that
 * are actually present, so a client can decide which affordances to render
 * without probing for `undefined`.
 */
export const NEARBY_GARAGE_OPTIONAL_FIELDS = [
  "address",
  "rating",
  "rating_count",
  "is_open",
  "phone_number",
  "maps_uri",
  "primary_type",
  "distance_meters"
] as const;

export type NearbyGarageOptionalField =
  (typeof NEARBY_GARAGE_OPTIONAL_FIELDS)[number];

/**
 * A repair garage, normalized to a provider-neutral shape.
 *
 * `id`, `name`, `latitude`, `longitude`, `distance_meters` and `fields` are
 * always present. Every other property is present only when the provider
 * actually supplied it.
 */
export type NearbyGarage = {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  distance_meters: number;
  address?: string;
  rating?: number;
  rating_count?: number;
  is_open?: boolean;
  phone_number?: string;
  maps_uri?: string;
  primary_type?: string;
  /** The optional properties this object actually carries. */
  fields: NearbyGarageOptionalField[];
};

/**
 * Profile phương tiện dùng để tính đường đi.
 *
 * `motorcycle` là mặc định vì sản phẩm phục vụ người đi xe máy.
 */
export type PlaceDirectionsVehicle = "motorcycle" | "car";

/**
 * Hình học GeoJSON của tuyến đường.
 *
 * `coordinates` là danh sách `[longitude, latitude]` — thứ tự GeoJSON, KHÁC
 * với thứ tự `latitude`/`longitude` dùng ở phần còn lại của API. Engine
 * bản đồ trên mobile vẽ trực tiếp từ kiểu này.
 */
export type PlaceDirectionsGeometry = {
  type: "LineString";
  coordinates: Array<[number, number]>;
};

/**
 * Kết quả thô từ provider chỉ đường.
 */
export type PlaceDirectionsProviderResult = {
  distanceMeters?: number;
  durationSeconds?: number;
  geometry: PlaceDirectionsGeometry;
  vehicle: PlaceDirectionsVehicle;
  vehicleFallback: boolean;
};

/**
 * Contract trả về cho client của route chỉ đường.
 */
export type PlaceDirectionsResult = {
  origin: { latitude: number; longitude: number };
  destination: { latitude: number; longitude: number };
  vehicle: PlaceDirectionsVehicle;
  vehicle_fallback: boolean;
  distance_meters: number | null;
  duration_seconds: number | null;
  geometry: PlaceDirectionsGeometry;
  provider_status: PlacesProviderStatus;
  provider_message: string | null;
  cached: boolean;
  generated_at: string;
};

export type CareOnRoadMechanicMarker = {  id: string;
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
  /** True when the response came from the backend mock provider. */
  mock: boolean;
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
  rate_limited:
    "Có quá nhiều yêu cầu tìm kiếm. Vui lòng thử lại sau ít phút.",
  timeout: "Tìm kiếm mất quá nhiều thời gian. Vui lòng thử lại.",
  unavailable:
    "Không thể tìm tiệm sửa xe lúc này. Vui lòng thử lại sau.",
  invalid_response:
    "Kết quả tìm kiếm không hợp lệ. Vui lòng thử lại sau."
};
