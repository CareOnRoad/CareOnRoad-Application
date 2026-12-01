import { describe, expect, it } from "vitest";

import type { VerifiedSupabaseIdentity } from "@/features/auth/auth.types";
import type { MechanicProfile } from "@/server/repositories/contracts/mechanic.repository";
import type { ApplicationUser, UserRoleRecord } from "@/server/repositories/contracts/user.repository";
import { InMemoryUnitOfWork } from "@/server/repositories/testing/in-memory-unit-of-work";

import { ExpiringSingleFlightCache } from "../places.cache";
import {
  type DirectionsSnapshot,
  PlacesDirectionsService
} from "../places-directions.service";
import { PlacesProviderError } from "../places.provider";
import { RiderRateLimiter } from "../places.service";
import type {
  PlaceDirectionsProviderResult,
  PlacesProviderFailureReason
} from "../places.types";

const riderId = "11111111-1111-4111-8111-111111111111";
const otherRiderId = "22222222-2222-4222-8222-222222222222";
const mechanicId = "33333333-3333-4333-8333-333333333333";

const origin = { latitude: 10.8231, longitude: 106.6297 };
const destination = { latitude: 10.8251, longitude: 106.6311 };

function identity(subject = riderId): VerifiedSupabaseIdentity {
  return {
    subject,
    issuer: "test",
    audience: ["authenticated"]
  };
}

function unitOfWork(): InMemoryUnitOfWork {
  const users: ApplicationUser[] = [
    {
      id: riderId,
      displayName: "Rider",
      status: "active",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      updatedAt: new Date("2026-01-01T00:00:00.000Z")
    },
    {
      id: otherRiderId,
      displayName: "Rider 2",
      status: "active",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      updatedAt: new Date("2026-01-01T00:00:00.000Z")
    },
    {
      id: mechanicId,
      displayName: "Tho",
      status: "active",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      updatedAt: new Date("2026-01-01T00:00:00.000Z")
    }
  ];
  const userRoles: UserRoleRecord[] = [
    { userId: riderId, role: "rider" },
    { userId: otherRiderId, role: "rider" },
    { userId: mechanicId, role: "mechanic" }
  ];
  const mechanicProfiles: MechanicProfile[] = [];
  return new InMemoryUnitOfWork({ users, userRoles, mechanicProfiles });
}

type FakeProvider = {
  getDirections: (input: {
    origin: { latitude: number; longitude: number };
    destination: { latitude: number; longitude: number };
    vehicle?: "motorcycle" | "car";
  }) => Promise<PlaceDirectionsProviderResult>;
  calls: number;
};

function fakeProvider(
  result: Partial<PlaceDirectionsProviderResult> = {}
): FakeProvider {
  const provider: FakeProvider = {
    calls: 0,
    async getDirections() {
      provider.calls += 1;
      return {
        distanceMeters: 2830,
        durationSeconds: 420,
        geometry: {
          type: "LineString",
          coordinates: [
            [106.6297, 10.8231],
            [106.6311, 10.8251]
          ]
        },
        vehicle: "motorcycle",
        vehicleFallback: false,
        ...result
      };
    }
  };
  return provider;
}

function failingProvider(reason: string): FakeProvider {
  const provider: FakeProvider = {
    calls: 0,
    async getDirections() {
      provider.calls += 1;
      throw new PlacesProviderError(
        reason as PlacesProviderFailureReason,
        504
      );
    }
  };
  return provider;
}

function buildService(
  provider: FakeProvider,
  options: { cacheTtlSeconds?: number; rateLimit?: number } = {}
) {
  const cache = new ExpiringSingleFlightCache<DirectionsSnapshot>({
    ttlMs: (options.cacheTtlSeconds ?? 600) * 1000,
    maxEntries: 100,
    // Lỗi provider KHÔNG được cache.
    isCacheable: (value) => value.status === "available"
  });
  const rateLimiter = {
    check: () => ({ allowed: true })
  };
  const service = new PlacesDirectionsService(
    unitOfWork(),
    provider as never,
    cache,
    rateLimiter as never,
    { cacheTtlSeconds: options.cacheTtlSeconds ?? 600 }
  );
  return { service, cache, rateLimiter };
}

describe("PlacesDirectionsService", () => {
  it("returns the decoded route with the distance and duration", async () => {
    const provider = fakeProvider();
    const { service } = buildService(provider);

    const result = await service.getDirections(identity(), {
      origin,
      destination
    });

    expect(result.provider_status).toBe("available");
    expect(result.provider_message).toBeNull();
    expect(result.distance_meters).toBe(2830);
    expect(result.duration_seconds).toBe(420);
    expect(result.geometry.type).toBe("LineString");
    expect(result.geometry.coordinates).toHaveLength(2);
    expect(result.vehicle).toBe("motorcycle");
    expect(result.vehicle_fallback).toBe(false);
    expect(result.cached).toBe(false);
  });

  it("serves a repeated identical request from the cache", async () => {
    const provider = fakeProvider();
    const { service } = buildService(provider);

    await service.getDirections(identity(), { origin, destination });
    const second = await service.getDirections(identity(), { origin, destination });

    expect(provider.calls).toBe(1);
    expect(second.cached).toBe(true);
  });

  it("deduplicates concurrent identical requests into a single provider call", async () => {
    let resolveProvider: ((value: PlaceDirectionsProviderResult) => void) | undefined;
    const provider: FakeProvider = {
      calls: 0,
      async getDirections() {
        provider.calls += 1;
        return await new Promise((resolve) => {
          resolveProvider = resolve as (value: PlaceDirectionsProviderResult) => void;
        });
      }
    };
    const { service } = buildService(provider);

    const pendingA = service.getDirections(identity(), { origin, destination });
    const pendingB = service.getDirections(identity(), { origin, destination });
    await new Promise((resolve) => setTimeout(resolve, 10));
    resolveProvider?.({
      distanceMeters: 100,
      durationSeconds: 60,
      geometry: { type: "LineString", coordinates: [] },
      vehicle: "motorcycle",
      vehicleFallback: false
    });

    const [a, b] = await Promise.all([pendingA, pendingB]);
    expect(provider.calls).toBe(1);
    expect(a.geometry).toEqual(b.geometry);
  });

  it("never caches a provider failure", async () => {
    const provider = failingProvider("provider_timeout");
    const { service } = buildService(provider);

    const first = await service.getDirections(identity(), { origin, destination });
    await service.getDirections(identity(), { origin, destination });

    expect(first.provider_status).toBe("timeout");
    expect(first.distance_meters).toBeNull();
    expect(first.geometry.coordinates).toEqual([]);
    expect(first.provider_message).toBeTruthy();
    expect(provider.calls).toBe(2);
  });

  it("rejects a non-rider actor", async () => {
    const provider = fakeProvider();
    const { service } = buildService(provider);

    await expect(
      service.getDirections(identity(mechanicId), { origin, destination })
    ).rejects.toMatchObject({ errorCode: "FORBIDDEN", status: 403 });
  });

  it("rate limits one rider without affecting another rider", async () => {
    const provider = fakeProvider();
    const cache = new ExpiringSingleFlightCache<DirectionsSnapshot>({
      ttlMs: 600_000,
      maxEntries: 10,
      // Lỗi provider KHÔNG được cache.
      isCacheable: (value) => value.status === "available"
    });
    const limiter = new RiderRateLimiter({ limit: 1 });
    const service = new PlacesDirectionsService(
      unitOfWork(),
      provider as never,
      cache,
      limiter,
      { cacheTtlSeconds: 600 }
    );

    await service.getDirections(identity(), { origin, destination });
    await expect(
      service.getDirections(identity(), { origin, destination })
    ).rejects.toMatchObject({ errorCode: "RATE_LIMITED", status: 429 });
    await expect(
      service.getDirections(identity(otherRiderId), { origin, destination })
    ).resolves.toMatchObject({ provider_status: "available" });
  });
});
