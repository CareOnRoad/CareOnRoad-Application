import type {
  PlacesProviderFailureReason,
  PlacesProviderInput,
  PlacesProviderResult
} from "./places.types";

/**
 * Provider-neutral interface for the nearby-garage search.
 *
 * The service only knows this contract, so the concrete provider can change
 * without touching the orchestration, the cache, or the route layer.
 */
export interface PlacesProvider {
  readonly source: "goong" | "google_places" | "mock" | "none";
  searchNearby(input: PlacesProviderInput): Promise<PlacesProviderResult>;
}

export class PlacesProviderError extends Error {
  constructor(
    public readonly reason: PlacesProviderFailureReason,
    /**
     * HTTP status của provider (nếu có).
     *
     * Cần cho việc phân biệt "provider từ chối request shape" (400) với
     * "provider hỏng" (5xx): 400 là tín hiệu để thử lại với profile khác,
     * còn 5xx thì không.
     */
    public readonly httpStatus?: number
  ) {
    super(`Places provider unavailable: ${reason}`);
    this.name = "PlacesProviderError";
  }
}

/**
 * Provider used when the backend has no Places API key configured.
 *
 * It never performs a network call — the service maps this to the
 * `disabled` provider status, which the mobile app renders as a designed
 * "being configured" state.
 */
export class DisabledPlacesProvider implements PlacesProvider {
  readonly source = "none" as const;

  async searchNearby(): Promise<never> {
    throw new PlacesProviderError("provider_disabled");
  }
}

export function normalizePlacesProviderError(error: unknown): PlacesProviderError {
  if (error instanceof PlacesProviderError) {
    return error;
  }
  return new PlacesProviderError("provider_error");
}
