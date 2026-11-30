import { describe, expect, it } from "vitest";

import type { VerifiedSupabaseIdentity } from "@/features/auth/auth.types";

import { createPlacesRouteHandlers } from "../places.route-handlers";

const identity: VerifiedSupabaseIdentity = {
  subject: "11111111-1111-4111-8111-111111111111",
  issuer: "test",
  audience: ["authenticated"]
};

function nearbyUrl(query = "lat=10.8231&lng=106.6297&radius=3000"): string {
  return `http://localhost/api/v1/places/nearby?${query}`;
}

describe("nearby garages endpoint", () => {
  it("returns the contract shape for an authenticated rider", async () => {
    let captured: unknown;
    const handlers = createPlacesRouteHandlers({
      authenticate: async () => identity,
      service: {
        getNearbyGarages: async (actor, input) => {
          captured = { actor, input };
          return {
            center: { latitude: input.latitude, longitude: input.longitude },
            radius_meters: input.radius ?? 3000,
            garages: [],
            mechanics: [],
            provider_status: "available",
            provider_message: null,
            cached: false,
            generated_at: "2026-11-28T03:40:00.000Z"
          };
        }
      }
    });

    const response = await handlers.nearby(new Request(nearbyUrl()));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({
      radius_meters: 3000,
      provider_status: "available",
      provider_message: null,
      cached: false
    });
    expect(captured).toMatchObject({
      actor: identity,
      input: { latitude: 10.8231, longitude: 106.6297, radius: 3000 }
    });
  });

  it("rejects invalid coordinates with a controlled 400", async () => {
    const handlers = createPlacesRouteHandlers({
      authenticate: async () => identity,
      service: {
        getNearbyGarages: async () => {
          throw new Error("service must not be called");
        }
      }
    });

    const response = await handlers.nearby(new Request(nearbyUrl("lat=999&lng=106.6")));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error_code: "INVALID_INPUT" });
  });

  it("rejects an out-of-range radius with a controlled 400", async () => {
    const handlers = createPlacesRouteHandlers({
      authenticate: async () => identity,
      service: {
        getNearbyGarages: async () => {
          throw new Error("service must not be called");
        }
      }
    });

    const response = await handlers.nearby(
      new Request(nearbyUrl("lat=10.8231&lng=106.6297&radius=50000"))
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error_code: "INVALID_INPUT" });
  });

  it("propagates the forbidden error for a non-rider actor", async () => {
    const handlers = createPlacesRouteHandlers({
      authenticate: async () => identity,
      service: {
        getNearbyGarages: async () => {
          const error = new Error("forbidden");
          Object.assign(error, { status: 403, errorCode: "FORBIDDEN", message: "forbidden" });
          throw error;
        }
      }
    });

    const response = await handlers.nearby(new Request(nearbyUrl()));
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error_code: "FORBIDDEN" });
  });
});
