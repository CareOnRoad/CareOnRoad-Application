import { NextResponse } from "next/server";

import { databaseJsonError, jsonError, type ApiErrorCode } from "@/lib/api-error";
import { authenticateSupabaseRequest } from "@/server/auth/request-actor";
import { DatabaseError } from "@/server/db/database-errors";
import { getPostgresClient } from "@/server/db/postgres-client";
import { PostgresUnitOfWork } from "@/server/repositories/postgres/postgres-unit-of-work";

import type { VerifiedSupabaseIdentity } from "../auth/auth.types";
import { createGoongDirectionsProviderFromEnv } from "./goong-directions.provider";
import { createGoongPlacesProviderFromEnv } from "./goong-places.provider";
import { ExpiringSingleFlightCache } from "./places.cache";
import type { PlacesProvider } from "./places.provider";
import {
  type DirectionsSnapshot,
  PlacesDirectionsService
} from "./places-directions.service";
import {
  isCacheablePlacesSnapshot,
  PlacesError,
  PlacesService,
  RiderRateLimiter
} from "./places.service";
import {
  parseNearbyGaragesQuery,
  parsePlaceDirectionsQuery,
  PlacesInputError
} from "./places.schemas";
import type {
  NearbyGarageResult,
  PlaceDirectionsResult,
  PlacesProviderPlace
} from "./places.types";

export type PlacesRouteDependencies = {
  authenticate(request: Request): Promise<VerifiedSupabaseIdentity>;
  service: {
    getNearbyGarages(
      identity: VerifiedSupabaseIdentity,
      input: { latitude: number; longitude: number; radius?: number }
    ): Promise<NearbyGarageResult>;
    getDirections(
      identity: VerifiedSupabaseIdentity,
      input: {
        origin: { latitude: number; longitude: number };
        destination: { latitude: number; longitude: number };
        vehicle?: "motorcycle" | "car";
      }
    ): Promise<PlaceDirectionsResult>;
  };
};

export function createPlacesRouteHandlers(dependencies: PlacesRouteDependencies) {
  return {
    async nearby(request: Request) {
      try {
        const identity = await dependencies.authenticate(request);
        const query = parseNearbyGaragesQuery(
          Object.fromEntries(new URL(request.url).searchParams.entries())
        );
        const result = await dependencies.service.getNearbyGarages(identity, {
          latitude: query.lat,
          longitude: query.lng,
          radius: query.radius
        });
        return NextResponse.json(result);
      } catch (error) {
        return routeError(error);
      }
    },

    /**
     * Chỉ đường.
     *
     * Lỗi provider KHÔNG làm fail request: response trả HTTP 200 với
     * `provider_status` + `provider_message` và geometry rỗng. Chỉ lỗi
     * xác thực/validate mới trả non-2xx.
     */
    async directions(request: Request) {
      try {
        const identity = await dependencies.authenticate(request);
        const query = parsePlaceDirectionsQuery(
          Object.fromEntries(new URL(request.url).searchParams.entries())
        );
        const result = await dependencies.service.getDirections(identity, {
          origin: { latitude: query.from_lat, longitude: query.from_lng },
          destination: { latitude: query.to_lat, longitude: query.to_lng },
          vehicle: query.vehicle ?? "motorcycle"
        });
        return NextResponse.json(result);
      } catch (error) {
        return routeError(error);
      }
    }
  };
}

const cacheTtlSeconds = boundedInteger(
  process.env.PLACES_CACHE_TTL_SECONDS,
  600,
  30,
  3600
);
const rateLimitPerMinute = boundedInteger(
  process.env.PLACES_RATE_LIMIT_PER_MINUTE,
  60,
  1,
  600
);
const maxRadiusMeters = boundedInteger(
  process.env.PLACES_MAX_RADIUS_METERS,
  10_000,
  1000,
  50_000
);
const directionsCacheTtlSeconds = boundedInteger(
  process.env.GOONG_DIRECTIONS_CACHE_TTL_SECONDS,
  600,
  30,
  3600
);
const directionsRateLimitPerMinute = boundedInteger(
  process.env.GOONG_DIRECTIONS_RATE_LIMIT_PER_MINUTE,
  30,
  1,
  600
);

const defaultCache = new ExpiringSingleFlightCache<{
  status: NearbyGarageResult["provider_status"];
  places: PlacesProviderPlace[];
}>({
  ttlMs: cacheTtlSeconds * 1000,
  maxEntries: 500,
  // A provider failure must not be cached: otherwise a fixed API key would
  // still return "no garages" until the 10-minute TTL expired.
  isCacheable: isCacheablePlacesSnapshot
});
const defaultRateLimiter = new RiderRateLimiter({
  limit: rateLimitPerMinute
});

/**
 * Cache chỉ đường có hạn dài hơn cache tìm tiệm: một cặp toạ độ tương đối
 * ổn định trong khi rider di chuyển trong khu vực, nên cache hit thường xuyên
 * giúp giảm đáng kể số request provider.
 */
const defaultDirectionsCache = new ExpiringSingleFlightCache<DirectionsSnapshot>({
  ttlMs: directionsCacheTtlSeconds * 1000,
  maxEntries: 500,
  // Chỉ cache kết quả THÀNH CÔNG. Lỗi provider không phải là kết quả:
  // cache nó sẽ khiến mọi request sau tiếp tục lỗi tới hết TTL.
  isCacheable: (value) => value.status === "available"
});
const defaultDirectionsRateLimiter = new RiderRateLimiter({
  limit: directionsRateLimitPerMinute
});

export function createDefaultPlacesRouteHandlers() {
  const unitOfWork = new PostgresUnitOfWork(getPostgresClient());
  const service = new PlacesService(
    unitOfWork,
    getDefaultPlacesProvider(),
    defaultCache,
    defaultRateLimiter,
    { cacheTtlSeconds, maxRadiusMeters }
  );
  const directionsService = new PlacesDirectionsService(
    unitOfWork,
    createGoongDirectionsProviderFromEnv(),
    defaultDirectionsCache,
    defaultDirectionsRateLimiter,
    { cacheTtlSeconds: directionsCacheTtlSeconds }
  );
  return createPlacesRouteHandlers({
    authenticate: authenticateSupabaseRequest,
    service: {
      getNearbyGarages: (identity, input) =>
        service.getNearbyGarages(identity, input),
      getDirections: (identity, input) =>
        directionsService.getDirections(identity, input)
    }
  });
}

/**
 * Provider Goong dùng chung cho MỌI request (singleton).
 *
 * Vì sao phải singleton?
 *   - Provider giữ state throttle (mốc thời gian request cuối). Nếu mỗi
 *     request tạo provider mới, thì state đó không bao giờ dùng lại được và
 *     mỗi lượt tìm kiếm lại bắn một burst (3 Autocomplete + N Place Detail)
 *     không nghỉ -> Goong trả 429.
 *   - Ngoài ra nó giữ `apiKey` trong 1 chỗ thay vì parse lại env mỗi lần.
 *
 * Provider không giữ trạng thái nghiệp vụ nào (không cache, không session), nên
 * dùng chung là an toàn.
 */
let defaultPlacesProvider: PlacesProvider | undefined;

function getDefaultPlacesProvider(): PlacesProvider {
  defaultPlacesProvider ??= createGoongPlacesProviderFromEnv();
  return defaultPlacesProvider;
}

function routeError(error: unknown) {
  if (error instanceof DatabaseError) {
    return databaseJsonError(error);
  }
  if (error instanceof PlacesError) {
    const response = jsonError(
      error.status,
      error.errorCode as ApiErrorCode,
      error.message
    );
    if (error.retryAfterSeconds !== undefined) {
      response.headers.set("Retry-After", String(error.retryAfterSeconds));
    }
    return response;
  }
  if (error instanceof PlacesInputError) {
    return jsonError(400, "INVALID_INPUT", error.message);
  }
  if (
    error &&
    typeof error === "object" &&
    "status" in error &&
    "errorCode" in error &&
    "message" in error &&
    typeof error.status === "number" &&
    typeof error.errorCode === "string" &&
    typeof error.message === "string"
  ) {
    return jsonError(error.status, error.errorCode as ApiErrorCode, error.message);
  }
  return jsonError(500, "INTERNAL_ERROR", "An internal API error occurred.");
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
