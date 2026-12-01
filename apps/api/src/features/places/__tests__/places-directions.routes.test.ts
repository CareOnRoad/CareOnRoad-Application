import { describe, expect, it } from "vitest";

import type { VerifiedSupabaseIdentity } from "@/features/auth/auth.types";

import { createPlacesRouteHandlers } from "../places.route-handlers";
import type { PlaceDirectionsResult } from "../places.types";

const identity: VerifiedSupabaseIdentity = {
  subject: "11111111-1111-4111-8111-111111111111",
  issuer: "test",
  audience: ["authenticated"]
};

function directionsUrl(
  query = "from_lat=10.8231&from_lng=106.6297&to_lat=10.8251&to_lng=106.6311"
): string {
  return `http://localhost/api/v1/places/directions?${query}`;
}

function availableResult(): PlaceDirectionsResult {
  return {
    origin: { latitude: 10.8231, longitude: 106.6297 },
    destination: { latitude: 10.8251, longitude: 106.6311 },
    vehicle: "motorcycle",
    vehicle_fallback: false,
    distance_meters: 2830,
    duration_seconds: 420,
    geometry: {
      type: "LineString",
      coordinates: [
        [106.6297, 10.8231],
        [106.6311, 10.8251]
      ]
    },
    provider_status: "available",
    provider_message: null,
    cached: false,
    generated_at: "2026-12-01T03:40:00.000Z"
  };
}

describe("place directions endpoint", () => {
  it("returns the contract shape for an authenticated rider", async () => {
    let captured: unknown;
    const handlers = createPlacesRouteHandlers({
      authenticate: async () => identity,
      service: {
        getNearbyGarages: async () => {
          throw new Error("must not be called");
        },
        getDirections: async (actor, input) => {
          captured = { actor, input };
          return availableResult();
        }
      }
    });

    const response = await handlers.directions(new Request(directionsUrl()));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({
      vehicle: "motorcycle",
      vehicle_fallback: false,
      distance_meters: 2830,
      duration_seconds: 420,
      provider_status: "available",
      provider_message: null
    });
    expect(body.geometry.type).toBe("LineString");
    expect(body.geometry.coordinates[0]).toEqual([106.6297, 10.8231]);
    expect(captured).toMatchObject({
      actor: identity,
      input: {
        origin: { latitude: 10.8231, longitude: 106.6297 },
        destination: { latitude: 10.8251, longitude: 106.6311 },
        vehicle: "motorcycle"
      }
    });
  });

  it("passes the car vehicle profile through", async () => {
    let captured: unknown;
    const handlers = createPlacesRouteHandlers({
      authenticate: async () => identity,
      service: {
        getNearbyGarages: async () => {
          throw new Error("must not be called");
        },
        getDirections: async (_actor, input) => {
          captured = input;
          return { ...availableResult(), vehicle: "car" };
        }
      }
    });

    const response = await handlers.directions(
      new Request(directionsUrl(`${directionsUrl().split("?")[1]}&vehicle=car`))
    );
    expect(response.status).toBe(200);
    expect(captured).toMatchObject({ vehicle: "car" });
  });

  it("rejects a missing destination with a controlled 400", async () => {
    const handlers = createPlacesRouteHandlers({
      authenticate: async () => identity,
      service: {
        getNearbyGarages: async () => {
          throw new Error("must not be called");
        },
        getDirections: async () => {
          throw new Error("service must not be called");
        }
      }
    });

    const response = await handlers.directions(
      new Request(
        "http://localhost/api/v1/places/directions?from_lat=10.8231&from_lng=106.6297"
      )
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error_code: "INVALID_INPUT" });
  });

  it("rejects an out-of-range latitude with a controlled 400", async () => {
    const handlers = createPlacesRouteHandlers({
      authenticate: async () => identity,
      service: {
        getNearbyGarages: async () => {
          throw new Error("must not be called");
        },
        getDirections: async () => {
          throw new Error("service must not be called");
        }
      }
    });

    const response = await handlers.directions(
      new Request(
        "http://localhost/api/v1/places/directions?from_lat=999&from_lng=106.6297&to_lat=10.8251&to_lng=106.6311"
      )
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error_code: "INVALID_INPUT" });
  });

  it("answers 200 with an empty geometry when the provider fails", async () => {
    const handlers = createPlacesRouteHandlers({
      authenticate: async () => identity,
      service: {
        getNearbyGarages: async () => {
          throw new Error("must not be called");
        },
        getDirections: async () => ({
          ...availableResult(),
          distance_meters: null,
          duration_seconds: null,
          geometry: { type: "LineString", coordinates: [] },
          provider_status: "unavailable",
          provider_message: "Khong the tim duong luc nay. Vui long thu lai sau."
        })
      }
    });

    const response = await handlers.directions(new Request(directionsUrl()));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.provider_status).toBe("unavailable");
    expect(body.provider_message).toBeTruthy();
    expect(body.distance_meters).toBeNull();
    expect(body.geometry.coordinates).toEqual([]);
  });

  it("propagates the forbidden error for a non-rider actor", async () => {
    const handlers = createPlacesRouteHandlers({
      authenticate: async () => identity,
      service: {
        getNearbyGarages: async () => {
          throw new Error("must not be called");
        },
        getDirections: async () => {
          const error = new Error("forbidden");
          Object.assign(error, {
            status: 403,
            errorCode: "FORBIDDEN",
            message: "forbidden"
          });
          throw error;
        }
      }
    });

    const response = await handlers.directions(new Request(directionsUrl()));
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error_code: "FORBIDDEN" });
  });
});
