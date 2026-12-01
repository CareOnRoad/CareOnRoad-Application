import { z } from "zod";

/**
 * Request validation + provider payload parsing for the nearby-garage read
 * model.
 */

/**
 * Radius buckets keep the cache key space bounded. A requested radius snaps to
 * the nearest bucket so a client can vary the radius without creating a new
 * cache entry for every distinct value.
 */
export const RADIUS_BUCKETS = [1000, 2000, 3000, 5000, 10000] as const;

export const DEFAULT_RADIUS_METERS = 3000;
export const MIN_RADIUS_METERS = 1000;
export const MAX_RADIUS_METERS = 10000;

export const nearbyGaragesQuerySchema = z.object({
  lat: z.coerce.number().finite().min(-90).max(90),
  lng: z.coerce.number().finite().min(-180).max(180),
  radius: z.coerce
    .number()
    .finite()
    .int()
    .min(MIN_RADIUS_METERS)
    .max(MAX_RADIUS_METERS)
    .optional()
});

export type NearbyGaragesQuery = z.infer<typeof nearbyGaragesQuerySchema>;

export class PlacesInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PlacesInputError";
  }
}

/**
 * Snap a requested radius to the nearest supported bucket.
 */
export function snapRadius(radius: number): number {
  let closest = RADIUS_BUCKETS[0] as number;
  let closestDelta = Math.abs(radius - closest);
  for (const bucket of RADIUS_BUCKETS) {
    const delta = Math.abs(radius - bucket);
    if (delta < closestDelta) {
      closest = bucket;
      closestDelta = delta;
    }
  }
  return closest;
}

/**
 * Parse raw query params. Throws `PlacesInputError` for anything invalid so the
 * route handler can answer with a controlled 400.
 */
export function parseNearbyGaragesQuery(
  raw: Record<string, string | string[] | undefined>
): NearbyGaragesQuery {
  const normalized: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === "string") {
      normalized[key] = value;
    } else if (Array.isArray(value) && typeof value[0] === "string") {
      normalized[key] = value[0];
    }
  }
  const parsed = nearbyGaragesQuerySchema.safeParse(normalized);
  if (!parsed.success) {
    throw new PlacesInputError(
      "Toa do lat/lng khong hop le hoac ban kinh nam ngoai pham vi cho phep."
    );
  }
  return parsed.data;
}

/**
 * Google Places API (New) `searchNearby` response schema.
 *
 * Only the fields the feature actually renders are declared. Everything is
 * optional except the identity and location, because the provider omits
 * optional fields silently.
 */
export const googleNearbySearchResponseSchema = z.object({
  places: z
    .array(
      z.object({
        id: z.string().min(1),
        displayName: z.object({ text: z.string().min(1) }).optional(),
        formattedAddress: z.string().optional(),
        location: z.object({
          latitude: z.number().finite(),
          longitude: z.number().finite()
        }),
        types: z.array(z.string()).optional(),
        primaryType: z.string().optional(),
        primaryTypeDisplayName: z.object({ text: z.string() }).optional(),
        businessStatus: z.string().optional(),
        googleMapsUri: z.string().optional(),
        rating: z.number().finite().min(0).max(5).optional(),
        userRatingCount: z.number().int().nonnegative().optional(),
        nationalPhoneNumber: z.string().optional(),
        currentOpeningHours: z
          .object({
            openNow: z.boolean().optional()
          })
          .passthrough()
          .optional()
      })
    )
    .optional()
});

export type GoogleNearbySearchResponse = z.infer<
  typeof googleNearbySearchResponseSchema
>;

// ---------------------------------------------------------------------------
// Goong Maps (v2)
// ---------------------------------------------------------------------------

/**
 * Goong Autocomplete v2 response.
 *
 * `.passthrough()` ở mọi cấp: Goong có thể bổ sung field chưa tài liệu, và
 * một field lạ KHÔNG được làm hỏng việc parse payload.
 */
export const goongAutocompleteResponseSchema = z
  .object({
    predictions: z
      .array(
        z
          .object({
            place_id: z.string().min(1).optional(),
            description: z.string().optional(),
            reference: z.string().optional(),
            structured_formatting: z
              .object({
                main_text: z.string().optional(),
                secondary_text: z.string().optional()
              })
              .passthrough()
              .optional(),
            compound: z
              .object({
                commune: z.string().optional(),
                district: z.string().optional(),
                province: z.string().optional()
              })
              .passthrough()
              .optional(),
            types: z.array(z.string()).optional(),
            /**
             * Chỉ có giá trị khi request có tham số `origin`. Không truyền
             * `origin` thì provider trả `null`.
             */
            distance_meters: z.number().finite().nonnegative().nullable().optional()
          })
          .passthrough()
      )
      .optional()
  })
  .passthrough();

export type GoongAutocompleteResponse = z.infer<
  typeof goongAutocompleteResponseSchema
>;

/**
 * Goong Place Detail v2 response.
 *
 * Tài liệu chỉ liệt kê `place_id`, `name`, `formatted_address` và
 * `geometry.location`. Không có `phone` / `rating` / `opening_hours` — nên
 * các field đó **không** nằm trong schema. Nếu Goong bổ sung chúng sau này,
 * chỉ cần thêm vào đây và vào capability list.
 */
export const goongPlaceDetailResponseSchema = z
  .object({
    result: z
      .object({
        place_id: z.string().min(1).optional(),
        name: z.string().optional(),
        formatted_address: z.string().optional(),
        geometry: z
          .object({
            location: z
              .object({
                lat: z.number().finite(),
                lng: z.number().finite()
              })
              .passthrough()
              .optional()
          })
          .passthrough()
          .optional()
      })
      .passthrough()
      .optional(),
    status: z.string().optional()
  })
  .passthrough();

export type GoongPlaceDetailResponse = z.infer<
  typeof goongPlaceDetailResponseSchema
>;

/**
 * Goong Directions v2 response.
 *
 * `overview_polyline` nằm BÊN TRONG `routes[0]` (khác Google, nơi polyline
 * là field riêng) và dùng đúng thuật toán encoded-polyline 5-bit chuẩn.
 */
export const goongDirectionsResponseSchema = z
  .object({
    routes: z
      .array(
        z
          .object({
            legs: z
              .array(
                z
                  .object({
                    distance: z
                      .object({
                        text: z.string().optional(),
                        value: z.number().finite().nonnegative().optional()
                      })
                      .passthrough()
                      .optional(),
                    duration: z
                      .object({
                        text: z.string().optional(),
                        value: z.number().finite().nonnegative().optional()
                      })
                      .passthrough()
                      .optional()
                  })
                  .passthrough()
              )
              .optional(),
            overview_polyline: z
              .object({
                points: z.string().optional()
              })
              .passthrough()
              .optional()
          })
          .passthrough()
      )
      .optional()
  })
  .passthrough();

export type GoongDirectionsResponse = z.infer<
  typeof goongDirectionsResponseSchema
>;

/**
 * Query của route chỉ đường.
 *
 * `vehicle` mặc định là `motorcycle` vì sản phẩm phục vụ người đi xe máy.
 */
export const placeDirectionsQuerySchema = z.object({
  from_lat: z.coerce.number().finite().min(-90).max(90),
  from_lng: z.coerce.number().finite().min(-180).max(180),
  to_lat: z.coerce.number().finite().min(-90).max(90),
  to_lng: z.coerce.number().finite().min(-180).max(180),
  vehicle: z.enum(["motorcycle", "car"]).optional()
});

export type PlaceDirectionsQuery = z.infer<typeof placeDirectionsQuerySchema>;

/**
 * Parse query của route chỉ đường. Thích `PlacesInputError` để route handler
 * trả về 400 có kiểm soát.
 */
export function parsePlaceDirectionsQuery(
  raw: Record<string, string | string[] | undefined>
): PlaceDirectionsQuery {
  const normalized: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === "string") {
      normalized[key] = value;
    } else if (Array.isArray(value) && typeof value[0] === "string") {
      normalized[key] = value[0];
    }
  }
  const parsed = placeDirectionsQuerySchema.safeParse(normalized);
  if (!parsed.success) {
    throw new PlacesInputError(
      "Toa do khong hop le cho yeu cau chi duong."
    );
  }
  return parsed.data;
}
