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
