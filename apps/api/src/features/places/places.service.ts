import { distanceMeters } from "@/features/dispatch/dispatch-ranking";
import type { VerifiedSupabaseIdentity } from "@/features/auth/auth.types";
import type { ApiErrorCode } from "@/lib/api-error";
import type { GeoPoint } from "@/server/repositories/contracts/mechanic.repository";
import type { UnitOfWork } from "@/server/repositories/contracts/unit-of-work";

import { loadActiveActor } from "../assignments/assignment.service";
import type { CachedPlacesValue } from "./places.cache";
import { ExpiringSingleFlightCache, placesCacheKey } from "./places.cache";
import { normalizePlacesProviderError, type PlacesProvider } from "./places.provider";
import { DEFAULT_RADIUS_METERS, snapRadius } from "./places.schemas";
import {
  PROVIDER_MESSAGES,
  type CareOnRoadMechanicMarker,
  type NearbyGarage,
  type NearbyGarageOptionalField,
  type NearbyGarageResult,
  type PlacesProviderFailureReason,
  type PlacesProviderPlace,
  type PlacesProviderStatus
} from "./places.types";

const MAX_MECHANIC_MARKERS = 50;
const PROVIDER_STATUS_BY_REASON: Record<
  PlacesProviderFailureReason,
  PlacesProviderStatus
> = {
  provider_disabled: "disabled",
  provider_quota: "quota_exceeded",
  provider_rate_limited: "rate_limited",
  provider_auth: "unavailable",
  provider_error: "unavailable",
  provider_unavailable: "unavailable",
  provider_timeout: "timeout",
  provider_invalid_response: "invalid_response"
};

export class PlacesError extends Error {
  constructor(
    public readonly errorCode: Extract<
      ApiErrorCode,
      "INVALID_INPUT" | "UNAUTHORIZED" | "FORBIDDEN" | "RATE_LIMITED"
    >,
    message: string,
    public readonly status: number,
    public readonly retryAfterSeconds?: number
  ) {
    super(message);
    this.name = "PlacesError";
  }
}

/**
 * Minimal per-actor limiter.
 *
 * The existing chatbot limiter is session/IP scoped, which does not fit a
 * per-rider read operation. A tiny sliding window is enough: the goal is to
 * stop one rider from burning the provider's daily quota, not to police bots.
 */
export class RiderRateLimiter {
  private readonly buckets = new Map<string, { count: number; resetAt: number }>();
  private readonly now: () => number;

  constructor(
    private readonly options: {
      limit: number;
      windowMs?: number;
      now?: () => number;
    }
  ) {
    this.now = options.now ?? Date.now;
  }

  check(actorId: string): { allowed: boolean; retryAfterSeconds?: number } {
    const nowMs = this.now();
    const windowMs = this.options.windowMs ?? 60_000;
    const existing = this.buckets.get(actorId);
    const bucket =
      existing && existing.resetAt > nowMs
        ? existing
        : { count: 0, resetAt: nowMs + windowMs };
    bucket.count += 1;
    this.buckets.set(actorId, bucket);
    if (bucket.count > this.options.limit) {
      return {
        allowed: false,
        retryAfterSeconds: Math.max(Math.ceil((bucket.resetAt - nowMs) / 1000), 1)
      };
    }
    return { allowed: true };
  }

  reset(): void {
    this.buckets.clear();
  }
}

export type PlacesServiceOptions = {
  now?: () => Date;
  cacheTtlSeconds?: number;
  maxRadiusMeters?: number;
};

/**
 * Cacheability policy for a provider snapshot.
 *
 * Only a SUCCESSFUL provider response may be cached. A failure (auth, quota,
 * timeout, unreachable provider, malformed payload) is not a result: caching
 * it would keep returning "no garages" for the whole TTL window, so fixing
 * the underlying problem (a wrong key, an API that was just enabled) would
 * appear to have no effect until the cache expired.
 */
export function isCacheablePlacesSnapshot(
  snapshot: { status: PlacesProviderStatus }
): boolean {
  return snapshot.status === "available";
}

export class PlacesService {
  constructor(
    private readonly unitOfWork: UnitOfWork,
    private readonly provider: PlacesProvider,
    private readonly cache: ExpiringSingleFlightCache<ProviderSnapshot>,
    private readonly rateLimiter: RiderRateLimiter,
    private readonly options: PlacesServiceOptions = {}
  ) {}

  async getNearbyGarages(
    identity: VerifiedSupabaseIdentity,
    input: { latitude: number; longitude: number; radius?: number }
  ): Promise<NearbyGarageResult> {
    const actor = await this.unitOfWork.execute((repositories) =>
      loadActiveActor(repositories, identity.subject)
    );
    if (!actor.roles.includes("rider")) {
      throw new PlacesError(
        "FORBIDDEN",
        "Ban chi duoc dung tinh nang ban do.",
        403
      );
    }

    const limit = this.rateLimiter.check(actor.id);
    if (!limit.allowed) {
      throw new PlacesError(
        "RATE_LIMITED",
        "Ban gui qua nhieu yeu cau tim kiem. Vui long thu lai sau.",
        429,
        limit.retryAfterSeconds
      );
    }

    const center: GeoPoint = {
      latitude: input.latitude,
      longitude: input.longitude
    };
    const maxRadius = this.options.maxRadiusMeters ?? 10_000;
    const requestedRadius = Math.min(
      Math.max(input.radius ?? DEFAULT_RADIUS_METERS, 1000),
      maxRadius
    );
    const radiusBucket = snapRadius(requestedRadius);

    const key = placesCacheKey({
      latitude: center.latitude,
      longitude: center.longitude,
      radiusMeters: radiusBucket,
      radiusBucket
    });

    const wasCached = this.cache.peek(key) !== undefined;

    const cached = await this.cache.getOrLoad(key, async () => {
      try {
        const result = await this.provider.searchNearby({
          latitude: center.latitude,
          longitude: center.longitude,
          radiusMeters: radiusBucket
        });
        return {
          status: "available" as const,
          places: result.places
        } satisfies ProviderSnapshot;
      } catch (error) {
        const normalized = normalizePlacesProviderError(error);
        return {
          status: PROVIDER_STATUS_BY_REASON[normalized.reason],
          places: []
        } satisfies ProviderSnapshot;
      }
    });
    const mechanics = await this.loadMechanicMarkers(center, radiusBucket);
    const generatedAt = this.options.now?.() ?? new Date();

    return {
      center,
      radius_meters: radiusBucket,
      garages: this.toGarages(cached.value.places, center, radiusBucket),
      mechanics,
      provider_status: cached.value.status,
      provider_message:
        cached.value.status === "available"
          ? null
          : PROVIDER_MESSAGES[cached.value.status],
      cached: wasCached,
      mock: this.provider.source === "mock",
      generated_at: generatedAt.toISOString()
    };
  }

  /**
   * Chuẩn hoá provider place thành garage theo capability contract.
   *
   * Field provider KHÔNG cung cấp thì KHÔNG có trong object (không phải
   * `null`, không phải `0`). `fields` liệt kê đúng những gì có mặt.
   *
   * Bán kính được áp ở ĐÂY, không phải ở provider: Goong's Autocomplete
   * `radius` KHÔNG lọc kết quả khi có `origin` (đã đo với API thật ngày
   * 2026-12-01: `radius=5000` và `radius=10000` trả về cùng một tập kết
   * quả). Nếu không lọc ở tầng service thì rider có thể thấy tiệm 30 km
   * dù đã yêu cầu bán kính 3 km — vi phạm contract OpenAPI ("garages within
   * the requested radius").
   */
  private toGarages(
    places: readonly PlacesProviderPlace[],
    center: GeoPoint,
    radiusMeters: number
  ): NearbyGarage[] {
    const seen = new Set<string>();
    const garages: NearbyGarage[] = [];
    for (const place of places) {
      if (seen.has(place.id)) {
        continue;
      }
      seen.add(place.id);

      const fields: NearbyGarageOptionalField[] = [];

      // Khoảng cách THẲNG quyết định "có nằm trong bán kính không": nó là
      // tiêu chí nhất quán với mọi provider, kể cả provider không báo khoảng
      // cách. Khoảng cách provider có thể là đường bộ (dài hơn đường thẳng).
      const straightLineDistance = distanceMeters(center, {
        latitude: place.latitude,
        longitude: place.longitude
      });
      if (straightLineDistance > radiusMeters) {
        continue;
      }

      const garage: NearbyGarage = {
        id: place.id,
        name: place.name,
        latitude: place.latitude,
        longitude: place.longitude,
        distance_meters:
          typeof place.distanceMeters === "number" &&
          Number.isFinite(place.distanceMeters)
            ? Math.round(place.distanceMeters)
            : straightLineDistance,
        fields
      };

      fields.push("distance_meters");

      if (typeof place.address === "string" && place.address.trim()) {
        garage.address = place.address;
        fields.push("address");
      }
      if (typeof place.rating === "number" && Number.isFinite(place.rating)) {
        garage.rating = place.rating;
        fields.push("rating");
      }
      if (
        typeof place.ratingCount === "number" &&
        Number.isFinite(place.ratingCount)
      ) {
        garage.rating_count = place.ratingCount;
        fields.push("rating_count");
      }
      if (typeof place.isOpen === "boolean") {
        garage.is_open = place.isOpen;
        fields.push("is_open");
      }
      if (typeof place.phoneNumber === "string" && place.phoneNumber.trim()) {
        garage.phone_number = place.phoneNumber;
        fields.push("phone_number");
      }
      if (typeof place.mapsUri === "string" && place.mapsUri.trim()) {
        garage.maps_uri = place.mapsUri;
        fields.push("maps_uri");
      }
      if (typeof place.primaryType === "string" && place.primaryType.trim()) {
        garage.primary_type = place.primaryType;
        fields.push("primary_type");
      }

      garages.push(garage);
    }
    return garages.sort(
      (left, right) => left.distance_meters - right.distance_meters
    );
  }

  private async loadMechanicMarkers(
    center: GeoPoint,
    radiusMeters: number
  ): Promise<CareOnRoadMechanicMarker[]> {
    const markers = await this.unitOfWork.execute(async (repositories) => {
      const list = await repositories.mechanics.listLocationMarkers({
        center,
        radiusMeters,
        limit: MAX_MECHANIC_MARKERS
      });
      const resolved = await Promise.all(
        list.map(async (marker) => ({
          marker,
          displayName:
            marker.displayName?.trim() ||
            (await repositories.users.findById(marker.userId))?.displayName?.trim() ||
            null
        }))
      );
      return resolved;
    });
    return markers.map(({ marker, displayName }) => ({
      id: marker.userId,
      name: displayName || "Tho CareOnRoad",
      latitude: marker.latestLocation.latitude,
      longitude: marker.latestLocation.longitude,
      distance_meters: marker.distanceMeters,
      rating_avg: marker.ratingCount > 0 ? marker.ratingAvg : null,
      rating_count: marker.ratingCount,
      is_available: marker.isAvailable,
      profile_status: marker.profileStatus
    }));
  }
}

type ProviderSnapshot = {
  status: PlacesProviderStatus;
  places: PlacesProviderPlace[];
};

export type { CachedPlacesValue };
