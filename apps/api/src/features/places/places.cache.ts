import type { PlacesProviderInput } from "./places.types";

/**
 * In-process cache for nearby-garage results.
 *
 * Purpose: keep the provider request count far below the provider-side daily
 * quota. Two riders searching the same ~111m cell inside the TTL share one
 * provider call, and concurrent identical requests share one in-flight
 * promise.
 *
 * This mirrors the existing `route-eta` cache pattern; it is intentionally
 * in-process because the cache is an optimization, not a source of truth.
 */
export type CachedPlacesValue<T> = {
  value: T;
  expiresAt: Date;
};

type CacheEntry<T> = { value: T; expiresAtMs: number };

export class ExpiringSingleFlightCache<T> {
  private readonly values = new Map<string, CacheEntry<T>>();
  private readonly inFlight = new Map<string, Promise<CachedPlacesValue<T>>>();
  private readonly now: () => number;

  constructor(
    private readonly options: {
      ttlMs: number;
      maxEntries: number;
      /**
       * Decides whether a loaded value may be stored.
       *
       * A failure must never be cached: it is not a result. If it were, one
       * misconfigured provider (or one timeout) would keep returning the same
       * failure for the whole TTL window, so recovering from the underlying
       * problem would appear to have no effect until the cache expired.
       *
       * Defaults to storing everything, which keeps the cache a plain
       * memoization helper for callers that only ever load successful values.
       */
      isCacheable?: (value: T) => boolean;
      now?: () => number;
    }
  ) {
    this.now = options.now ?? Date.now;
  }

  /**
   * Peek at a live cache entry without triggering a load.
   */
  peek(key: string): T | undefined {
    const nowMs = this.now();
    const existing = this.values.get(key);
    if (existing && existing.expiresAtMs > nowMs) {
      return existing.value;
    }
    return undefined;
  }

  async getOrLoad(
    key: string,
    loader: () => Promise<T>
  ): Promise<CachedPlacesValue<T>> {
    const nowMs = this.now();
    const existing = this.values.get(key);
    if (existing && existing.expiresAtMs > nowMs) {
      return { value: existing.value, expiresAt: new Date(existing.expiresAtMs) };
    }
    if (existing) {
      this.values.delete(key);
    }
    const pending = this.inFlight.get(key);
    if (pending) {
      return pending;
    }
    const promise = loader()
      .then((value) => {
        // A value that must not be cached still resolves the caller, but it
        // is never stored - so the next request re-attempts the load.
        if (this.options.isCacheable && !this.options.isCacheable(value)) {
          return { value, expiresAt: new Date(this.now()) };
        }
        const expiresAtMs = this.now() + this.options.ttlMs;
        this.prune(expiresAtMs - this.options.ttlMs);
        while (this.values.size >= this.options.maxEntries) {
          const oldest = this.values.keys().next().value as string | undefined;
          if (!oldest) break;
          this.values.delete(oldest);
        }
        this.values.set(key, { value, expiresAtMs });
        return { value, expiresAt: new Date(expiresAtMs) };
      })
      .finally(() => {
        this.inFlight.delete(key);
      });
    this.inFlight.set(key, promise);
    return promise;
  }

  private prune(nowMs: number): void {
    for (const [key, entry] of this.values) {
      if (entry.expiresAtMs <= nowMs) {
        this.values.delete(key);
      }
    }
  }
}

/**
 * Cache key for a search area.
 *
 * The coordinate is quantized to 3 decimal places (~111m cells) so two riders
 * standing next to each other share one cache entry. The radius is snapped to
 * a bucket so a client varying the radius does not explode the key space.
 */
export function placesCacheKey(
  input: PlacesProviderInput & { radiusBucket: number }
): string {
  return [
    input.latitude.toFixed(3),
    input.longitude.toFixed(3),
    input.radiusBucket
  ].join(":");
}
