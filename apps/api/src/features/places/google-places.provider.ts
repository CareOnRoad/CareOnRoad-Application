import type { LogEvent } from "@/lib/server-logger";
import { serverLogger } from "@/lib/server-logger";

import {
  DisabledPlacesProvider,
  PlacesProviderError,
  type PlacesProvider
} from "./places.provider";
import { googleNearbySearchResponseSchema } from "./places.schemas";
import type {
  PlacesProviderInput,
  PlacesProviderPlace,
  PlacesProviderResult
} from "./places.types";

/**
 * Google Places API (New) adapter for nearby repair garages.
 *
 * Cost control:
 *  - The field mask is pinned to the Enterprise trigger fields the UI
 *    actually renders (`rating`, `userRatingCount`, `currentOpeningHours`,
 *    `nationalPhoneNumber`). A request is billed at the highest SKU among the
 *    requested fields, so `reviews`/`reviewSummary` are deliberately NOT
 *    requested — they would escalate to the Atmosphere tier.
 *  - The provider-side daily quota (see `research.md`) is the hard cost
 *    ceiling. This adapter never raises the request count on its own; the
 *    service layer's cache and single-flight are what keep the real volume
 *    low.
 */
export const GOOGLE_PLACES_FIELD_MASK = [
  "places.id",
  "places.displayName",
  "places.formattedAddress",
  "places.location",
  "places.types",
  "places.primaryType",
  "places.primaryTypeDisplayName",
  "places.businessStatus",
  "places.googleMapsUri",
  "places.rating",
  "places.userRatingCount",
  "places.currentOpeningHours",
  "places.nationalPhoneNumber"
].join(",");

/**
 * `car_repair` is the only Table A place type that covers repair shops.
 * `motorcycle_repair` does not exist in the Places taxonomy, so sending it
 * would be rejected with INVALID_ARGUMENT.
 */
export const GOOGLE_PLACES_REPAIR_TYPE = "car_repair";

export const GOOGLE_PLACES_MAX_RESULTS = 20;

export type GooglePlacesProviderOptions = {
  apiKey: string;
  baseUrl: string;
  timeoutMs: number;
  fetchFn?: typeof fetch;
  /**
   * Structured logger for provider failures.
   *
   * Why this matters: a misconfigured key and an exhausted quota both surface
   * as an empty garage list. Without a log line carrying the provider's own
   * HTTP status the operator cannot tell them apart, and the Google error
   * body is deliberately NOT logged (it can name the project and, for some
   * errors, echo request details).
   */
  logger?: {
    info(payload: LogEvent): void;
    warn(payload: LogEvent): void;
    error(payload: LogEvent): void;
  };
};

export class GooglePlacesProvider implements PlacesProvider {
  readonly source = "google_places" as const;
  private readonly fetchFn: typeof fetch;
  private readonly logger: NonNullable<GooglePlacesProviderOptions["logger"]>;

  constructor(private readonly options: GooglePlacesProviderOptions) {
    this.fetchFn = options.fetchFn ?? fetch;
    this.logger = options.logger ?? serverLogger;
  }

  async searchNearby(
    input: PlacesProviderInput
  ): Promise<PlacesProviderResult> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.options.timeoutMs);
    try {
      const response = await this.fetchFn(
        `${this.options.baseUrl.replace(/\/$/, "")}/v1/places:searchNearby`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Goog-Api-Key": this.options.apiKey,
            "X-Goog-FieldMask": GOOGLE_PLACES_FIELD_MASK
          },
          body: JSON.stringify({
            languageCode: "vi",
            regionCode: "VN",
            includedTypes: [GOOGLE_PLACES_REPAIR_TYPE],
            maxResultCount: GOOGLE_PLACES_MAX_RESULTS,
            locationRestriction: {
              circle: {
                center: {
                  latitude: input.latitude,
                  longitude: input.longitude
                },
                radius: input.radiusMeters
              }
            }
          }),
          signal: controller.signal
        }
      );

      if (!response.ok) {
        const reason =
          response.status === 401 || response.status === 403
            ? "provider_auth"
            : response.status === 429
              ? "provider_quota"
              : "provider_error";
        this.logger.error({
          event: "places.provider.failed",
          error_code: reason,
          api_http_status: String(response.status),
          provider_name: "google_places"
        });
        throw new PlacesProviderError(reason);
      }

      const raw: unknown = await response.json().catch(() => undefined);
      const parsed = googleNearbySearchResponseSchema.safeParse(raw);
      if (!parsed.success) {
        this.logger.error({
          event: "places.provider.failed",
          error_code: "provider_invalid_response",
          api_http_status: String(response.status),
          provider_name: "google_places"
        });
        throw new PlacesProviderError("provider_invalid_response");
      }

      const places = (parsed.data.places ?? [])
        .map((place) => normalizePlace(place))
        .filter((place): place is PlacesProviderPlace => place !== null);

      return { places };
    } catch (error) {
      if (error instanceof PlacesProviderError) {
        throw error;
      }
      if (
        controller.signal.aborted ||
        (error instanceof DOMException && error.name === "AbortError")
      ) {
        this.logger.error({
          event: "places.provider.failed",
          error_code: "provider_timeout",
          provider_name: "google_places"
        });
        throw new PlacesProviderError("provider_timeout");
      }
      this.logger.error({
        event: "places.provider.failed",
        error_code: "provider_unavailable",
        provider_name: "google_places"
      });
      throw new PlacesProviderError("provider_unavailable");
    } finally {
      clearTimeout(timeout);
    }
  }
}

type GooglePlace = NonNullable<
  NonNullable<ReturnType<typeof googleNearbySearchResponseSchema.parse>["places"]>[number]
>;

function normalizePlace(place: GooglePlace): PlacesProviderPlace | null {
  const name = place.displayName?.text?.trim();
  if (!name) {
    return null;
  }
  // Capability-based: field Google không cung cấp thì VẮNG MẶT, không phải
  // `null`. `null` sẽ bị client hiểu là "0 sao" / "đã đóng cửa".
  const normalized: PlacesProviderPlace = {
    id: place.id,
    name,
    latitude: place.location.latitude,
    longitude: place.location.longitude
  };

  const address = place.formattedAddress?.trim();
  if (address) {
    normalized.address = address;
  }
  if (typeof place.rating === "number") {
    normalized.rating = place.rating;
  }
  if (typeof place.userRatingCount === "number") {
    normalized.ratingCount = place.userRatingCount;
  }
  const isOpen = resolveIsOpen(place);
  if (typeof isOpen === "boolean") {
    normalized.isOpen = isOpen;
  }
  const phoneNumber = normalizePhoneNumber(place.nationalPhoneNumber);
  if (phoneNumber) {
    normalized.phoneNumber = phoneNumber;
  }
  const mapsUri = place.googleMapsUri?.trim();
  if (mapsUri) {
    normalized.mapsUri = mapsUri;
  }
  const primaryType = place.primaryType?.trim();
  if (primaryType) {
    normalized.primaryType = primaryType;
  }
  return normalized;
}

/**
 * The open/closed state is only reported when the provider states it
 * explicitly. When the provider omits it, the state stays `null` and the UI
 * renders a dash instead of guessing.
 */
function resolveIsOpen(place: GooglePlace): boolean | undefined {
  if (place.businessStatus && place.businessStatus !== "OPERATIONAL") {
    return false;
  }
  const openNow = place.currentOpeningHours?.openNow;
  return typeof openNow === "boolean" ? openNow : undefined;
}

/**
 * Keep only the digits and an optional leading `+` so the value can be used
 * in a `tel:` deep link.
 */
function normalizePhoneNumber(raw: string | undefined): string | undefined {
  const trimmed = raw?.trim();
  if (!trimmed) {
    return undefined;
  }
  const hasPlus = trimmed.startsWith("+");
  const digits = trimmed.replace(/\D/g, "");
  if (!digits) {
    return undefined;
  }
  return hasPlus ? `+${digits}` : digits;
}

export function createPlacesProviderFromEnv(
  environment: NodeJS.ProcessEnv = process.env
): PlacesProvider {
  const enabled = environment.GOOGLE_PLACES_ENABLED?.trim().toLowerCase();
  const apiKey = environment.GOOGLE_PLACES_API_KEY?.trim();
  if (enabled === "false" || !apiKey) {
    return new DisabledPlacesProvider();
  }
  return new GooglePlacesProvider({
    apiKey,
    baseUrl:
      environment.GOOGLE_PLACES_BASE_URL?.trim() ||
      "https://places.googleapis.com",
    timeoutMs: boundedInteger(environment.PLACES_TIMEOUT_MS, 3000, 500, 10_000)
  });
}

function boundedInteger(
  value: string | undefined,
  fallback: number,
  min: number,
  max: number
): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= min && parsed <= max
    ? parsed
    : fallback;
}
