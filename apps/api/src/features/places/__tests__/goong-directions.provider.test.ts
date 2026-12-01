import { describe, expect, it, vi } from "vitest";

import type { LogEvent } from "@/lib/server-logger";

import { GoongDirectionsProvider } from "../goong-directions.provider";
import { PlacesProviderError } from "../places.provider";

const origin = { latitude: 10.8231, longitude: 106.6297 };
const destination = { latitude: 10.8251, longitude: 106.6311 };

/**
 * Polyline của Google cho 2 điểm (10.5, 106.5) -> (10.5, 106.5).
 */
const POLYLINE = "_xa_A_x_iS";

const routesPayload = {
  routes: [
    {
      legs: [
        {
          distance: { text: "2,8 km", value: 2830 },
          duration: { text: "7 phút", value: 420 }
        }
      ],
      overview_polyline: { points: POLYLINE }
    }
  ]
};

function buildProvider(
  overrides: Partial<{
    apiKey: string;
    baseUrl: string;
    timeoutMs: number;
    fetchFn: typeof fetch;
    logger: {
      info(payload: LogEvent): void;
      warn(payload: LogEvent): void;
      error(payload: LogEvent): void;
    };
  }> = {}
) {
  return new GoongDirectionsProvider({
    apiKey: "server-secret",
    baseUrl: "https://rsapi.goong.test",
    timeoutMs: 1000,
    fetchFn: (async () =>
      new Response(JSON.stringify(routesPayload), { status: 200 })) as typeof fetch,
    ...overrides
  });
}

describe("GoongDirectionsProvider", () => {
  it("calls the Goong direction endpoint with the motorcycle profile", async () => {
    const calls: string[] = [];
    const provider = buildProvider({
      fetchFn: (async (input: RequestInfo | URL) => {
        calls.push(String(input));
        return new Response(JSON.stringify(routesPayload), { status: 200 });
      }) as typeof fetch
    });

    const result = await provider.getDirections({ origin, destination });

    expect(calls).toHaveLength(1);
    const url = new URL(calls[0]!);
    expect(url.origin + url.pathname).toBe("https://rsapi.goong.test/v2/direction");
    expect(url.searchParams.get("origin")).toBe("10.8231,106.6297");
    expect(url.searchParams.get("destination")).toBe("10.8251,106.6311");
    // Goong names the two-wheeler profile `bike`, NOT `motorcycle`.
    // Verified against the live API: `vehicle=motorcycle` returns HTTP 400
    // "unknown variant `motorcycle`, expected one of `car`, `bike`, `truck`,
    // `taxi`, `hd`".
    expect(url.searchParams.get("vehicle")).toBe("bike");
    expect(url.searchParams.get("api_key")).toBe("server-secret");

    expect(result.distanceMeters).toBe(2830);
    expect(result.durationSeconds).toBe(420);
    // The API-facing profile stays "motorcycle"; only the provider token
    // differs. The client contract must not change.
    expect(result.vehicle).toBe("motorcycle");
    expect(result.vehicleFallback).toBe(false);
  });

  it("returns the decoded geometry in GeoJSON order", async () => {
    const provider = buildProvider();
    const result = await provider.getDirections({ origin, destination });

    expect(result.geometry.type).toBe("LineString");
    expect(result.geometry.coordinates).toHaveLength(1);
    expect(result.geometry.coordinates[0]![0]).toBeCloseTo(106.5, 5);
    expect(result.geometry.coordinates[0]![1]).toBeCloseTo(10.5, 5);
  });

  it("retries with the car profile when the provider rejects the bike profile", async () => {
    const calls: string[] = [];
    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const provider = buildProvider({
      logger,
      fetchFn: (async (input: RequestInfo | URL) => {
        const url = String(input);
        calls.push(url);
        if (url.includes("vehicle=bike")) {
          return new Response(
            JSON.stringify({ error: { message: "invalid vehicle" } }),
            { status: 400 }
          );
        }
        return new Response(JSON.stringify(routesPayload), { status: 200 });
      }) as typeof fetch
    });

    const result = await provider.getDirections({ origin, destination });

    expect(calls).toHaveLength(2);
    expect(new URL(calls[0]!).searchParams.get("vehicle")).toBe("bike");
    expect(new URL(calls[1]!).searchParams.get("vehicle")).toBe("car");
    expect(result.vehicle).toBe("motorcycle");
    expect(result.vehicleFallback).toBe(true);
    expect(result.distanceMeters).toBe(2830);
    expect(logger.warn).toHaveBeenCalled();
    const record = logger.warn.mock.calls[0]![0] as Record<string, unknown>;
    expect(record.event).toBe("places.directions.vehicle_fallback");
    expect(JSON.stringify(record)).not.toContain("server-secret");
  });

  it("asks for the car profile directly when the rider requests a car route", async () => {
    const calls: string[] = [];
    const provider = buildProvider({
      fetchFn: (async (input: RequestInfo | URL) => {
        calls.push(String(input));
        return new Response(JSON.stringify(routesPayload), { status: 200 });
      }) as typeof fetch
    });

    const result = await provider.getDirections({
      origin,
      destination,
      vehicle: "car"
    });

    expect(calls).toHaveLength(1);
    expect(new URL(calls[0]!).searchParams.get("vehicle")).toBe("car");
    expect(result.vehicle).toBe("car");
    expect(result.vehicleFallback).toBe(false);
  });

  it("does not retry with the car profile for a quota or auth failure", async () => {
    const calls: string[] = [];
    const provider = buildProvider({
      fetchFn: (async (input: RequestInfo | URL) => {
        calls.push(String(input));
        return new Response("{}", { status: 403 });
      }) as typeof fetch
    });

    await expect(provider.getDirections({ origin, destination })).rejects.toMatchObject({
      reason: "provider_auth"
    });
    expect(calls).toHaveLength(1);
  });

  it.each([
    [401, "provider_auth"],
    [403, "provider_auth"],
    [429, "provider_quota"],
    [500, "provider_error"]
  ] as const)("maps HTTP %s to %s without exposing the body", async (status, reason) => {
    const provider = buildProvider({
      fetchFn: (async () =>
        new Response("raw-sensitive-provider-body", { status })) as typeof fetch
    });

    const error = await provider
      .getDirections({ origin, destination })
      .catch((caught) => caught);
    expect(error).toBeInstanceOf(PlacesProviderError);
    expect(error).toMatchObject({ reason });
    expect(String(error)).not.toContain("raw-sensitive-provider-body");
    expect(String(error)).not.toContain("server-secret");
  });

  it("classifies timeout, network failure and malformed payloads", async () => {
    const timeoutProvider = buildProvider({
      timeoutMs: 10,
      fetchFn: (async (_url, init) =>
        await new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError"))
          );
        })) as typeof fetch
    });
    await expect(
      timeoutProvider.getDirections({ origin, destination })
    ).rejects.toMatchObject({ reason: "provider_timeout" });

    const offlineProvider = buildProvider({
      fetchFn: (async () => {
        throw new Error("network down");
      }) as typeof fetch
    });
    await expect(
      offlineProvider.getDirections({ origin, destination })
    ).rejects.toMatchObject({ reason: "provider_unavailable" });

    const malformedProvider = buildProvider({
      fetchFn: (async () =>
        new Response(JSON.stringify({ routes: "not-an-array" }), {
          status: 200
        })) as typeof fetch
    });
    await expect(
      malformedProvider.getDirections({ origin, destination })
    ).rejects.toMatchObject({ reason: "provider_invalid_response" });
  });

  it("never leaks the API key into the logs", async () => {
    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const provider = buildProvider({
      logger,
      fetchFn: (async () => new Response("{}", { status: 500 })) as typeof fetch
    });

    await expect(
      provider.getDirections({ origin, destination })
    ).rejects.toBeInstanceOf(PlacesProviderError);
    expect(JSON.stringify(logger.error.mock.calls)).not.toContain("server-secret");
  });

  it("returns an empty geometry when the provider reports no route", async () => {
    const provider = buildProvider({
      fetchFn: (async () =>
        new Response(JSON.stringify({ routes: [] }), { status: 200 })) as typeof fetch
    });

    const result = await provider.getDirections({ origin, destination });
    expect(result.geometry.coordinates).toEqual([]);
    expect(result.distanceMeters).toBeUndefined();
  });
});
