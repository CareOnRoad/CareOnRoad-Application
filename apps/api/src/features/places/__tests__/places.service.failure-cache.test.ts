import { describe, expect, it } from "vitest";

import type { VerifiedSupabaseIdentity } from "@/features/auth/auth.types";
import type { MechanicProfile } from "@/server/repositories/contracts/mechanic.repository";
import type { ApplicationUser, UserRoleRecord } from "@/server/repositories/contracts/user.repository";
import { InMemoryUnitOfWork } from "@/server/repositories/testing/in-memory-unit-of-work";

import { ExpiringSingleFlightCache } from "../places.cache";
import { PlacesProviderError, type PlacesProvider } from "../places.provider";
import {
  isCacheablePlacesSnapshot,
  PlacesService,
  RiderRateLimiter
} from "../places.service";

const riderId = "11111111-1111-4111-8111-111111111111";
const center = { latitude: 10.8231, longitude: 106.6297 };

function identity(subject = riderId): VerifiedSupabaseIdentity {
  return { subject, issuer: "test", audience: ["authenticated"] };
}

function unitOfWork(): InMemoryUnitOfWork {
  const users: ApplicationUser[] = [
    {
      id: riderId,
      displayName: "Rider",
      status: "active",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      updatedAt: new Date("2026-01-01T00:00:00.000Z")
    }
  ];
  const userRoles: UserRoleRecord[] = [{ userId: riderId, role: "rider" }];
  const mechanicProfiles: MechanicProfile[] = [];
  return new InMemoryUnitOfWork({ users, userRoles, mechanicProfiles });
}

function buildService(provider: PlacesProvider) {
  const cache = new ExpiringSingleFlightCache<{
    status:
      | "available"
      | "disabled"
      | "quota_exceeded"
      | "rate_limited"
      | "timeout"
      | "unavailable"
      | "invalid_response";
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
  }>({ ttlMs: 600_000, maxEntries: 100, isCacheable: isCacheablePlacesSnapshot });
  const rateLimiter = new RiderRateLimiter({ limit: 60 });
  const service = new PlacesService(
    unitOfWork(),
    provider,
    cache,
    rateLimiter,
    { cacheTtlSeconds: 600 }
  );
  return { service, cache };
}

/**
 * Regression: a provider FAILURE must not be cached.
 *
 * The failure snapshot used to be written into the same 10-minute cache as a
 * successful result. Consequence: one misconfigured API key (or one timeout)
 * kept returning "no garages" for 10 minutes, so fixing the key appeared to
 * have no effect until the TTL expired. A failure is not a result - it must be
 * re-attempted on the next request.
 */
describe("PlacesService failure caching", () => {
  it("retries the provider after a failure instead of serving the cached failure", async () => {
    let calls = 0;
    const provider: PlacesProvider = {
      source: "goong",
      async searchNearby() {
        calls += 1;
        if (calls === 1) {
          throw new PlacesProviderError("provider_auth");
        }
        return {
          places: [
            {
              id: "place-1",
              name: "Gara Minh Phat",
              latitude: center.latitude + 0.001,
              longitude: center.longitude
            }
          ]
        };
      }
    };
    const { service } = buildService(provider);

    const first = await service.getNearbyGarages(identity(), {
      latitude: center.latitude,
      longitude: center.longitude,
      radius: 3000
    });
    expect(first.provider_status).toBe("unavailable");
    expect(first.garages).toEqual([]);

    const second = await service.getNearbyGarages(identity(), {
      latitude: center.latitude,
      longitude: center.longitude,
      radius: 3000
    });
    expect(calls).toBe(2);
    expect(second.provider_status).toBe("available");
    expect(second.garages).toHaveLength(1);
  });

  it("still caches a successful result for the configured window", async () => {
    let calls = 0;
    const provider: PlacesProvider = {
      source: "goong",
      async searchNearby() {
        calls += 1;
        return { places: [] };
      }
    };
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

    expect(calls).toBe(1);
    expect(first.cached).toBe(false);
    expect(second.cached).toBe(true);
  });

  it("does not cache a failure as a deduplicated in-flight entry either", async () => {
    let calls = 0;
    const provider: PlacesProvider = {
      source: "goong",
      async searchNearby() {
        calls += 1;
        throw new PlacesProviderError("provider_quota");
      }
    };
    const { service } = buildService(provider);

    await service.getNearbyGarages(identity(), {
      latitude: center.latitude,
      longitude: center.longitude,
      radius: 3000
    });
    await service.getNearbyGarages(identity(), {
      latitude: center.latitude,
      longitude: center.longitude,
      radius: 3000
    });

    expect(calls).toBe(2);
  });
});
