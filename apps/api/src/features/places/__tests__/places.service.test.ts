import { describe, expect, it } from "vitest";

import type { VerifiedSupabaseIdentity } from "@/features/auth/auth.types";
import type { MechanicProfile } from "@/server/repositories/contracts/mechanic.repository";
import type { ApplicationUser, UserRoleRecord } from "@/server/repositories/contracts/user.repository";
import { InMemoryUnitOfWork } from "@/server/repositories/testing/in-memory-unit-of-work";

import { ExpiringSingleFlightCache } from "../places.cache";
import { MockPlacesProvider } from "../goong-places.mock.provider";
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
    source: "goong",
    calls,
    async searchNearby(input) {
      calls.push(input);
      return {
        places: Array.from({ length: places }, (_value, index) => ({
          id: `place-${index}`,
          name: `Garage ${index}`,
          latitude: center.latitude + index * 0.001,
          longitude: center.longitude,
          address: undefined,
          rating: undefined,
          ratingCount: undefined,
          isOpen: undefined,
          phoneNumber: undefined,
          mapsUri: undefined,
          primaryType: undefined,
          distanceMeters: undefined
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
      address?: string;
      rating?: number;
      ratingCount?: number;
      isOpen?: boolean;
      phoneNumber?: string;
      mapsUri?: string;
      primaryType?: string;
      distanceMeters?: number;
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

  it("drops the garages that fall OUTSIDE the requested radius", async () => {
    // Goong's Autocomplete `radius` does NOT filter the results (verified
    // against the live API on 2026-12-01), so the service is the ONLY place
    // that can honour the requested radius. The OpenAPI contract says
    // "repair shops and garages within the requested radius".
    const provider: PlacesProvider = {
      source: "goong",
      async searchNearby() {
        return {
          places: [
            // ~111 m from the center -> inside a 1000 m radius.
            {
              id: "near",
              name: "Garage Near",
              latitude: center.latitude + 0.001,
              longitude: center.longitude
            },
            // ~33 km from the center -> outside any supported radius.
            {
              id: "far",
              name: "Garage Far",
              latitude: center.latitude + 0.3,
              longitude: center.longitude
            }
          ]
        };
      }
    };
    const { service } = buildService(provider);

    const result = await service.getNearbyGarages(identity(), {
      latitude: center.latitude,
      longitude: center.longitude,
      radius: 1000
    });

    expect(result.garages.map((garage) => garage.id)).toEqual(["near"]);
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

  // ---------------------------------------------------------------------
  // Capability-based contract.
  //
  // Goong Place Detail v2 không tài liệu `phone` / `rating` / `opening_hours`.
  // Nếu contract hard-code `null`, client sẽ không phân biệt được "chưa biết"
  // với "0 sao" / "đã đóng cửa". Field không có -> VẮNG MẶT khỏi object, và
  // `fields` liệt kê đúng những gì thực sự có.
  // ---------------------------------------------------------------------
  it("omits the optional fields the provider did not supply", async () => {
    const provider = fakeProvider(1);
    const { service } = buildService(provider);

    const result = await service.getNearbyGarages(identity(), {
      latitude: center.latitude,
      longitude: center.longitude
    });

    const garage = result.garages[0]!;
    expect("address" in garage).toBe(false);
    expect("rating" in garage).toBe(false);
    expect("rating_count" in garage).toBe(false);
    expect("is_open" in garage).toBe(false);
    expect("phone_number" in garage).toBe(false);
    expect("maps_uri" in garage).toBe(false);
    expect("primary_type" in garage).toBe(false);
    expect(garage.fields).not.toContain("address");
    expect(garage.fields).not.toContain("rating");
    expect(garage.fields).toContain("distance_meters");
  });

  it("lists exactly the optional fields the garage actually carries", async () => {
    const provider: PlacesProvider = {
      source: "goong",
      async searchNearby() {
        return {
          places: [
            {
              id: "place-full",
              name: "Tiem sua xe Minh Phat",
              latitude: center.latitude,
              longitude: center.longitude,
              address: "123 Nguyen Van Cu",
              rating: 4.6,
              ratingCount: 128,
              isOpen: true,
              phoneNumber: "+84901234567",
              mapsUri: "google.navigation:q=10.8231,106.6297&mode=d",
              primaryType: "establishment"
            }
          ]
        };
      }
    };
    const { service } = buildService(provider);

    const result = await service.getNearbyGarages(identity(), {
      latitude: center.latitude,
      longitude: center.longitude
    });

    const garage = result.garages[0]!;
    expect(garage.fields).toEqual(
      expect.arrayContaining([
        "address",
        "rating",
        "rating_count",
        "is_open",
        "phone_number",
        "maps_uri",
        "primary_type",
        "distance_meters"
      ])
    );
    expect(garage.rating).toBe(4.6);
    expect(garage.rating_count).toBe(128);
    expect(garage.is_open).toBe(true);
    expect(garage.phone_number).toBe("+84901234567");
    expect(garage.maps_uri).toBe("google.navigation:q=10.8231,106.6297&mode=d");
  });

  it("never turns a missing rating into a zero and a missing open state into false", async () => {
    const provider: PlacesProvider = {
      source: "goong",
      async searchNearby() {
        return {
          places: [
            {
              id: "place-sparse",
              name: "Tiem sua xe",
              latitude: center.latitude,
              longitude: center.longitude
            }
          ]
        };
      }
    };
    const { service } = buildService(provider);

    const result = await service.getNearbyGarages(identity(), {
      latitude: center.latitude,
      longitude: center.longitude
    });

    const garage = result.garages[0]!;
    // `rating` và `is_open` phải VẮNG MẶT, không phải 0 / false.
    expect("rating" in garage).toBe(false);
    expect("is_open" in garage).toBe(false);
    expect(garage.fields).not.toContain("rating");
    expect(garage.fields).not.toContain("is_open");
  });

  it("uses the provider distance when it reports one", async () => {
    const provider: PlacesProvider = {
      source: "goong",
      async searchNearby() {
        return {
          places: [
            {
              id: "place-far",
              name: "Tiem sua xe xa",
              latitude: center.latitude + 0.02,
              longitude: center.longitude,
              distanceMeters: 4321
            }
          ]
        };
      }
    };
    const { service } = buildService(provider);

    const result = await service.getNearbyGarages(identity(), {
      latitude: center.latitude,
      longitude: center.longitude
    });

    expect(result.garages[0]!.distance_meters).toBe(4321);
  });

  it("falls back to a locally computed distance when the provider reports none", async () => {
    const provider = fakeProvider(1);
    const { service } = buildService(provider);

    const result = await service.getNearbyGarages(identity(), {
      latitude: center.latitude,
      longitude: center.longitude
    });

    expect(result.garages[0]!.distance_meters).toBeGreaterThanOrEqual(0);
    expect(Number.isFinite(result.garages[0]!.distance_meters)).toBe(true);
  });

  it("marks a mock provider response with the mock flag", async () => {
    const { service } = buildService(new MockPlacesProvider());
    const result = await service.getNearbyGarages(identity(), {
      latitude: center.latitude,
      longitude: center.longitude
    });

    expect(result.mock).toBe(true);
    expect(result.provider_status).toBe("available");
    expect(result.garages.length).toBeGreaterThan(0);
  });

  it("does not mark a live provider response with the mock flag", async () => {
    const provider = fakeProvider(1);
    const { service } = buildService(provider);
    const result = await service.getNearbyGarages(identity(), {
      latitude: center.latitude,
      longitude: center.longitude
    });

    expect(result.mock).toBe(false);
  });
});
