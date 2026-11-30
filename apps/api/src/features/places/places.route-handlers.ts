import { NextResponse } from "next/server";

import { databaseJsonError, jsonError, type ApiErrorCode } from "@/lib/api-error";
import { authenticateSupabaseRequest } from "@/server/auth/request-actor";
import { DatabaseError } from "@/server/db/database-errors";
import { getPostgresClient } from "@/server/db/postgres-client";
import { PostgresUnitOfWork } from "@/server/repositories/postgres/postgres-unit-of-work";

import type { VerifiedSupabaseIdentity } from "../auth/auth.types";
import { createPlacesProviderFromEnv } from "./google-places.provider";
import { ExpiringSingleFlightCache } from "./places.cache";
import {
  isCacheablePlacesSnapshot,
  PlacesError,
  PlacesService,
  RiderRateLimiter
} from "./places.service";
import { parseNearbyGaragesQuery, PlacesInputError } from "./places.schemas";
import type { NearbyGarageResult } from "./places.types";

export type PlacesRouteDependencies = {
  authenticate(request: Request): Promise<VerifiedSupabaseIdentity>;
  service: {
    getNearbyGarages(
      identity: VerifiedSupabaseIdentity,
      input: { latitude: number; longitude: number; radius?: number }
    ): Promise<NearbyGarageResult>;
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

const defaultCache = new ExpiringSingleFlightCache<{
  status: NearbyGarageResult["provider_status"];
  places: {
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
  }[];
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

export function createDefaultPlacesRouteHandlers() {
  const unitOfWork = new PostgresUnitOfWork(getPostgresClient());
  const service = new PlacesService(
    unitOfWork,
    createPlacesProviderFromEnv(),
    defaultCache,
    defaultRateLimiter,
    { cacheTtlSeconds, maxRadiusMeters }
  );
  return createPlacesRouteHandlers({
    authenticate: authenticateSupabaseRequest,
    service
  });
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
