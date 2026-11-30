import { describe, expect, it } from "vitest";

import type { VerifiedSupabaseIdentity } from "@/features/auth/auth.types";
import type { MechanicProfile } from "@/server/repositories/contracts/mechanic.repository";
import type { ApplicationUser, UserRoleRecord } from "@/server/repositories/contracts/user.repository";
import { InMemoryUnitOfWork } from "@/server/repositories/testing/in-memory-unit-of-work";

import { ExpiringSingleFlightCache } from "../places.cache";
import { DisabledPlacesProvider, type PlacesProvider } from "../places.provider";
import { PlacesService, RiderRateLimiter } from "../places.service";
import type { PlacesProviderInput } from "../places.types";

const riderId = "11111111-1111-4111-8111-111111111111";
const otherRiderId = "22222222-2222-4222-8222-222222222222";
const mechanicId = "33333333-3333-4333-8333-333333333333";
const suspendedMechanicId = "55555555-5555-4555-8555-555555555555";

const center = { latitude: 10.8231, longitude: 106.6297 };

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
      displayName: "An Nguyen",
      status: "active",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      updatedAt: new Date("2026-01-01T00:00:00.000Z")
    },
    {
      id: suspendedMechanicId,
      displayName: "Bi Suspended",
      status: "active",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      updatedAt: new Date("2026-01-01T00:00:00.000Z")
    }
  ];
  const userRoles: UserRoleRecord[] = [
    { userId: riderId, role: "rider" },
    { userId: otherRiderId, role: "rider" },
    { userId: mechanicId, role: "mechanic" },
    { userId: suspendedMechanicId, role: "mechanic" }
  ];
  const mechanicProfiles: MechanicProfile[] = [
    {
      userId: mechanicId,
      profileStatus: "active",
      isAvailable: true,
      serviceRadiusKm: 10,
      latestLocation: { latitude: 10.8251, longitude: 106.6311 },
      locationUpdatedAt: new Date("2026-11-28T03:00:00.000Z"),
      availabilityUpdatedAt: new Date("2026-11-28T03:00:00.000Z"),
      ratingAvg: 4.8,
      ratingCount: 37,
      serviceTypes: ["mobile_repair"],
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      updatedAt: new Date("2026-01-01T00:00:00.000Z")
    },
    {
      userId: "44444444-4444-4444-8444-444444444444",
      profileStatus: "active",
      isAvailable: true,
      serviceRadiusKm: 10,
      availabilityUpdatedAt: new Date("2026-11-28T03:00:00.000Z"),
      ratingAvg: 0,
      ratingCount: 0,
      serviceTypes: ["mobile_repair"],
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      updatedAt: new Date("2026-01-01T00:00:00.000Z")
    },
    {
      userId: suspendedMechanicId,
      profileStatus: "suspended",
      isAvailable: false,
      serviceRadiusKm: 10,
      latestLocation: { latitude: 10.8252, longitude: 106.6312 },
      locationUpdatedAt: new Date("2026-11-28T03:00:00.000Z"),
      availabilityUpdatedAt: new Date("2026-11-28T03:00:00.000Z"),
      ratingAvg: 3.1,
      ratingCount: 9,
      serviceTypes: ["mobile_repair"],
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      updatedAt: new Date("2026-01-01T00:00:00.000Z")
    }
  ];
  return new InMemoryUnitOfWork({ users, userRoles, mechanicProfiles });
}

function fakeProvider(places: number = 1): PlacesProvider & {
  calls: PlacesProviderInput[];
} {
  const calls: PlacesProviderInput[] = [];
  return {
    source: "google_places",
    calls,
    async searchNearby(input) {
      calls.push(input);
      return {
        places: Array.from({ length: places }, (_value, index) => ({
          id: `place-${index}`,
          name: `Garage ${index}`,
          latitude: center.latitude + index * 0.001,
          longitude: center.longitude,
          address: null,
          rating: null,
          ratingCount: null,
          isOpen: null,
          phoneNumber: null,
          googleMapsUri: null,
          primaryType: "car_repair"
        }))
      };
    }
  };
}

function buildService(
  provider: PlacesProvider,
  options: { cacheTtlSeconds?: number; rateLimit?: number } = {}
) {
  const cache = new ExpiringSingleFlightCache<{
    status: "available" | "disabled" | "quota_exceeded" | "rate_limited" | "timeout" | "unavailable" | "invalid_response";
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
    ttlMs: (options.cacheTtlSeconds ?? 600) * 1000,
    maxEntries: 100
  });
  const rateLimiter = new RiderRateLimiter({ limit: options.rateLimit ?? 60 });
  const service = new PlacesService(
    unitOfWork(),
    provider,
    cache,
    rateLimiter,
    { cacheTtlSeconds: options.cacheTtlSeconds ?? 600 }
  );
  return { service, cache, rateLimiter };
}

describe("PlacesService", () => {
  it("returns the provider places with a computed distance and the in-house mechanics", async () => {
    const provider = fakeProvider(2);
    const { service } = buildService(provider);

    const result = await service.getNearbyGarages(identity(), {
      latitude: center.latitude,
      longitude: center.longitude,
      radius: 3000
    });

    expect(result.provider_status).toBe("available");
    expect(result.provider_message).toBeNull();
    expect(result.garages).toHaveLength(2);
    expect(result.garages[0]!.distance_meters).toBeGreaterThanOrEqual(0);
    expect(result.mechanics).toHaveLength(1);
    expect(result.mechanics[0]).toMatchObject({
      id: mechanicId,
      name: "An Nguyen",
      rating_avg: 4.8,
      rating_count: 37,
      is_available: true
    });
  });

  it("serves a repeated identical search from the cache without a second provider call", async () => {
    const provider = fakeProvider(1);
    const { service } = buildService(provider);

    const first = await service.getNearbyGarages(identity(), {
      latitude: center.latitude,
      longitude: center.longitude,
      radius: 3000
    });
    const second = await service.getNearbyGarages(identity(), {
      latitude: center.latitude,
      longitude: center.longitude,
      radius: 3000
    });

    expect(provider.calls).toHaveLength(1);
    expect(first.cached).toBe(false);
    expect(second.cached).toBe(true);
  });

  it("deduplicates concurrent identical searches into a single provider call", async () => {
    let calls = 0;
    let resolveProvider: ((value: { places: [] }) => void) | undefined;
    const provider: PlacesProvider = {
      source: "google_places",
      async searchNearby() {
        calls += 1;
        return await new Promise((resolve) => {
          resolveProvider = resolve as (value: { places: [] }) => void;
        });
      }
    };
    const { service } = buildService(provider);

    const pendingA = service.getNearbyGarages(identity(), {
      latitude: center.latitude,
      longitude: center.longitude
    });
    const pendingB = service.getNearbyGarages(identity(), {
      latitude: center.latitude,
      longitude: center.longitude
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    resolveProvider?.({ places: [] });

    const [a, b] = await Promise.all([pendingA, pendingB]);
    expect(calls).toBe(1);
    expect(a.garages).toEqual(b.garages);
  });

  it("rate limits one rider without affecting another rider", async () => {
    const provider = fakeProvider(1);
    const { service } = buildService(provider, { rateLimit: 2 });

    await service.getNearbyGarages(identity(), { latitude: center.latitude, longitude: center.longitude });
    await service.getNearbyGarages(identity(), { latitude: center.latitude, longitude: center.longitude });
    await expect(
      service.getNearbyGarages(identity(), {
        latitude: center.latitude,
        longitude: center.longitude
      })
    ).rejects.toMatchObject({ errorCode: "RATE_LIMITED", status: 429 });

    await expect(
      service.getNearbyGarages(identity(otherRiderId), {
        latitude: center.latitude,
        longitude: center.longitude
      })
    ).resolves.toMatchObject({ provider_status: "available" });
  });

  it("rejects a non-rider actor", async () => {
    const provider = fakeProvider(1);
    const { service } = buildService(provider);
    await expect(
      service.getNearbyGarages(identity(mechanicId), {
        latitude: center.latitude,
        longitude: center.longitude
      })
    ).rejects.toMatchObject({ errorCode: "FORBIDDEN", status: 403 });
  });

  it("still returns the in-house mechanics when the provider is disabled", async () => {
    const { service } = buildService(new DisabledPlacesProvider());
    const result = await service.getNearbyGarages(identity(), {
      latitude: center.latitude,
      longitude: center.longitude
    });

    expect(result.provider_status).toBe("disabled");
    expect(result.provider_message).toBeTruthy();
    expect(result.garages).toEqual([]);
    expect(result.mechanics).toHaveLength(1);
  });

  it("never exposes a mechanic whose profile is not active", async () => {
    const provider = fakeProvider(1);
    const { service } = buildService(provider);

    const result = await service.getNearbyGarages(identity(), {
      latitude: center.latitude,
      longitude: center.longitude
    });

    expect(result.mechanics.map((mechanic) => mechanic.id)).toEqual([mechanicId]);
    expect(result.mechanics.map((mechanic) => mechanic.id)).not.toContain(
      suspendedMechanicId
    );
  });
});
