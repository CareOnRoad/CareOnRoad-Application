import { describe, expect, it, vi } from "vitest";

import {
  GOOGLE_PLACES_FIELD_MASK,
  GOOGLE_PLACES_REPAIR_TYPE,
  GooglePlacesProvider
} from "../google-places.provider";
import { PlacesProviderError } from "../places.provider";

const input = {
  latitude: 10.8231,
  longitude: 106.6297,
  radiusMeters: 3000
};

const providerPayload = {
  places: [
    {
      id: "place-1",
      displayName: { text: "Tiem sua xe Minh Phat" },
      formattedAddress: "123 Nguyen Van Cu, Quan 5",
      location: { latitude: 10.8251, longitude: 106.6311 },
      types: ["car_repair"],
      primaryType: "car_repair",
      businessStatus: "OPERATIONAL",
      googleMapsUri: "https://maps.google.com/?cid=1",
      rating: 4.6,
      userRatingCount: 128,
      nationalPhoneNumber: "+84 90 123 4567",
      currentOpeningHours: { openNow: true }
    },
    {
      id: "place-2",
      displayName: { text: "Gara Tan Phat" },
      location: { latitude: 10.83, longitude: 106.64 },
      businessStatus: "OPERATIONAL"
    }
  ]
};

describe("GooglePlacesProvider", () => {
  it("calls the Places New nearby search endpoint with a pinned field mask", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () =>
      new Response(JSON.stringify(providerPayload), {
        status: 200,
        headers: { "content-type": "application/json" }
      })
    );
    const provider = new GooglePlacesProvider({
      apiKey: "server-secret",
      baseUrl: "https://places.example.test",
      timeoutMs: 1000,
      fetchFn
    });

    const result = await provider.searchNearby(input);

    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, request] = fetchFn.mock.calls[0]!;
    expect(url).toBe("https://places.example.test/v1/places:searchNearby");
    expect(request?.method).toBe("POST");
    const headers = request?.headers as Record<string, string>;
    expect(headers["X-Goog-Api-Key"]).toBe("server-secret");
    expect(headers["X-Goog-FieldMask"]).toBe(GOOGLE_PLACES_FIELD_MASK);
    expect(headers["X-Goog-FieldMask"]).toContain("places.rating");
    expect(headers["X-Goog-FieldMask"]).toContain("places.nationalPhoneNumber");
    expect(headers["X-Goog-FieldMask"]).not.toContain("places.reviews");

    const body = JSON.parse(String(request?.body));
    expect(body.includedTypes).toEqual([GOOGLE_PLACES_REPAIR_TYPE]);
    expect(body.maxResultCount).toBeLessThanOrEqual(20);
    expect(body.locationRestriction.circle.radius).toBe(3000);
    expect(body.locationRestriction.circle.center).toEqual({
      latitude: 10.8231,
      longitude: 106.6297
    });

    expect(result.places).toHaveLength(2);
    expect(result.places[0]).toMatchObject({
      id: "place-1",
      name: "Tiem sua xe Minh Phat",
      rating: 4.6,
      ratingCount: 128,
      isOpen: true,
      phoneNumber: "+84901234567"
    });
  });

  it("never fabricates a rating, an address, a phone number or an open state", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () =>
      new Response(JSON.stringify(providerPayload), { status: 200 })
    );
    const provider = new GooglePlacesProvider({
      apiKey: "server-secret",
      baseUrl: "https://places.example.test",
      timeoutMs: 1000,
      fetchFn
    });

    const result = await provider.searchNearby(input);
    const sparse = result.places[1]!;
    // Capability contract: field provider không cung cấp thì VẮNG MẶT, không
    // phải `null` — vì `null` sẽ bị client hiểu là "0 sao" / "đã đóng cửa".
    expect(sparse.rating).toBeUndefined();
    expect(sparse.ratingCount).toBeUndefined();
    expect(sparse.address).toBeUndefined();
    expect(sparse.phoneNumber).toBeUndefined();
    expect(sparse.isOpen).toBeUndefined();
    expect(sparse.primaryType).toBeUndefined();
    expect(sparse.mapsUri).toBeUndefined();
  });

  it.each([
    [401, "provider_auth"],
    [403, "provider_auth"],
    [429, "provider_quota"],
    [500, "provider_error"]
  ] as const)("maps HTTP %s to %s without exposing the body", async (status, reason) => {
    const provider = new GooglePlacesProvider({
      apiKey: "server-secret",
      baseUrl: "https://places.example.test",
      timeoutMs: 1000,
      fetchFn: async () => new Response("raw-sensitive-provider-body", { status })
    });

    const error = await provider.searchNearby(input).catch((caught) => caught);
    expect(error).toBeInstanceOf(PlacesProviderError);
    expect(error).toMatchObject({ reason });
    expect(String(error)).not.toContain("raw-sensitive-provider-body");
    expect(String(error)).not.toContain("server-secret");
  });

  it("classifies timeout, network failure and malformed payloads", async () => {
    const timeoutProvider = new GooglePlacesProvider({
      apiKey: "server-secret",
      baseUrl: "https://places.example.test",
      timeoutMs: 10,
      fetchFn: async (_url, init) =>
        await new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError"))
          );
        })
    });
    await expect(timeoutProvider.searchNearby(input)).rejects.toMatchObject({
      reason: "provider_timeout"
    });

    const offlineProvider = new GooglePlacesProvider({
      apiKey: "server-secret",
      baseUrl: "https://places.example.test",
      timeoutMs: 1000,
      fetchFn: async () => {
        throw new Error("network down");
      }
    });
    await expect(offlineProvider.searchNearby(input)).rejects.toMatchObject({
      reason: "provider_unavailable"
    });

    const malformedProvider = new GooglePlacesProvider({
      apiKey: "server-secret",
      baseUrl: "https://places.example.test",
      timeoutMs: 1000,
      fetchFn: async () =>
        new Response(JSON.stringify({ places: [{ id: "x" }] }), { status: 200 })
    });
    await expect(malformedProvider.searchNearby(input)).rejects.toMatchObject({
      reason: "provider_invalid_response"
    });
  });

  // ---------------------------------------------------------------------
  // Regression: a misconfigured API key must be diagnosable WITHOUT calling
  // the provider again and WITHOUT leaking the key.
  //
  // Before this change a 403 became an opaque `provider_auth` reason, so the
  // operator had no way to tell "API not enabled on the project" (a long
  // Google message naming the project) from "the key is restricted and does
  // not allow Places API (New)" (a short generic PERMISSION_DENIED). That
  // ambiguity is exactly what made the empty list undebuggable.
  // ---------------------------------------------------------------------
  it("records the provider HTTP status so a 403 can be told apart from a quota error", async () => {
    const logger = {
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn()
    };
    const provider = new GooglePlacesProvider({
      apiKey: "server-secret",
      baseUrl: "https://places.example.test",
      timeoutMs: 1000,
      fetchFn: async () =>
        new Response(
          JSON.stringify({
            error: {
              code: 403,
              message: "The caller does not have permission",
              status: "PERMISSION_DENIED"
            }
          }),
          { status: 403 }
        ),
      logger
    });

    await expect(provider.searchNearby(input)).rejects.toMatchObject({
      reason: "provider_auth"
    });

    expect(logger.error).toHaveBeenCalledTimes(1);
    const record = logger.error.mock.calls[0]![0] as Record<string, unknown>;
    expect(record.api_http_status).toBe("403");
    expect(record.error_code).toBe("provider_auth");
    // The provider body may name the project, so it is NOT logged verbatim;
    // only the status and a coarse classification may leave the process.
    expect(JSON.stringify(record)).not.toContain("server-secret");
    expect(JSON.stringify(record)).not.toContain("The caller does not have permission");
  });

  it("logs a distinct error code for a quota rejection", async () => {
    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const provider = new GooglePlacesProvider({
      apiKey: "server-secret",
      baseUrl: "https://places.example.test",
      timeoutMs: 1000,
      fetchFn: async () => new Response("{}", { status: 429 }),
      logger
    });

    await expect(provider.searchNearby(input)).rejects.toMatchObject({
      reason: "provider_quota"
    });

    const record = logger.error.mock.calls[0]![0] as Record<string, unknown>;
    expect(record.api_http_status).toBe("429");
    expect(record.error_code).toBe("provider_quota");
  });

  it("logs a timeout distinctly from a network failure", async () => {
    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const timeoutProvider = new GooglePlacesProvider({
      apiKey: "server-secret",
      baseUrl: "https://places.example.test",
      timeoutMs: 10,
      fetchFn: async (_url, init) =>
        await new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError"))
          );
        }),
      logger
    });

    await expect(timeoutProvider.searchNearby(input)).rejects.toMatchObject({
      reason: "provider_timeout"
    });
    const timeoutRecord = logger.error.mock.calls[0]![0] as Record<string, unknown>;
    expect(timeoutRecord.error_code).toBe("provider_timeout");

    const offlineLogger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const offlineProvider = new GooglePlacesProvider({
      apiKey: "server-secret",
      baseUrl: "https://places.example.test",
      timeoutMs: 1000,
      fetchFn: async () => {
        throw new Error("network down");
      },
      logger: offlineLogger
    });

    await expect(offlineProvider.searchNearby(input)).rejects.toMatchObject({
      reason: "provider_unavailable"
    });
    const offlineRecord = offlineLogger.error.mock.calls[0]![0] as Record<string, unknown>;
    expect(offlineRecord.error_code).toBe("provider_unavailable");
  });
});
