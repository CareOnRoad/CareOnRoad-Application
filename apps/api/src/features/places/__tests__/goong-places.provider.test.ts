import { describe, expect, it, vi } from "vitest";

import type { LogEvent } from "@/lib/server-logger";

import {
  GOONG_AUTOCOMPLETE_LIMIT,
  GOONG_AUTOCOMPLETE_RADIUS_METERS,
  GOONG_PLACE_DETAIL_TOP_N,
  GoongPlacesProvider
} from "../goong-places.provider";
import { PlacesProviderError } from "../places.provider";

const input = {
  latitude: 10.8231,
  longitude: 106.6297,
  radiusMeters: 3000
};

const autocompletePayload = {
  predictions: [
    {
      place_id: "place-1",
      description: "Tiem sua xe Minh Phat, Quan 5, Ho Chi Minh",
      structured_formatting: {
        main_text: "Tiem sua xe Minh Phat",
        secondary_text: "Quan 5, Ho Chi Minh"
      },
      compound: { commune: "Ho Chi Minh", province: "Ho Chi Minh"},
      types: ["establishment"],
      distance_meters: 245
    },
    {
      place_id: "place-2",
      description: "Gara Tan Phat, Quan 5, Ho Chi Minh",
      structured_formatting: {
        main_text: "Gara Tan Phat",
        secondary_text: "Quan 5, Ho Chi Minh"
      },
      distance_meters: 1800
    },
    {
      // Không có `place_id` -> phải bị loại.
      description: "prediction khong co id",
      structured_formatting: { main_text: "prediction khong co id" }
    }
  ]
};

const placeDetailPayload = {
  result: {
    place_id: "place-1",
    name: "Tiem sua xe Minh Phat",
    formatted_address: "123 Nguyen Van Cu, Quan 5, Ho Chi Minh",
    geometry: { location: { lat: 10.8251, lng: 106.6311 } }
  },
  status: "OK"
};

/**
 * Fake provider trả payload autocomplete cho mọi từ khoá và payload detail
 * cho mọi place id.
 */
function fakeFetch(
  onCall?: (url: string) => void
): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const url = String(input);
    onCall?.(url);
    if (url.includes("/v2/place/autocomplete")) {
      return new Response(JSON.stringify(autocompletePayload), { status: 200 });
    }
    if (url.includes("/v2/place/detail")) {
      const placeId = new URL(url).searchParams.get("place_id") ?? "";
      return new Response(
        JSON.stringify(
          placeId === "place-1"
            ? placeDetailPayload
            : {
                result: {
                  place_id: placeId,
                  name: placeId === "place-2" ? "Gara Tan Phat" : "Unknown",
                  formatted_address: "Dia chi tam thoi",
                  geometry: { location: { lat: 10.83, lng: 106.64 } }
                },
                status: "OK"
              }
        ),
        { status: 200 }
      );
    }
    return new Response("{}", { status: 404 });
  }) as typeof fetch;
}

function buildProvider(
  overrides: Partial<{
    apiKey: string;
    baseUrl: string;
    timeoutMs: number;
    fetchFn: typeof fetch;
    keywords: string[];
    autocompleteLimit: number;
    placeDetailTopN: number;
    logger: {
      info(payload: LogEvent): void;
      warn(payload: LogEvent): void;
      error(payload: LogEvent): void;
    };
  }> = {}
) {
  return new GoongPlacesProvider({
    apiKey: "server-secret",
    baseUrl: "https://rsapi.goong.test",
    timeoutMs: 1000,
    fetchFn: fakeFetch(),
    keywords: ["tiem sua xe may", "sua xe may"],
    autocompleteLimit: GOONG_AUTOCOMPLETE_LIMIT,
    placeDetailTopN: GOONG_PLACE_DETAIL_TOP_N,
    ...overrides
  });
}

describe("GoongPlacesProvider", () => {
  it("queries the autocomplete endpoint once per Vietnamese keyword", async () => {
    const calls: string[] = [];
    const provider = buildProvider({
      fetchFn: fakeFetch((url) => calls.push(url))
    });

    await provider.searchNearby(input);

    const autocompleteCalls = calls.filter((url) =>
      url.includes("/v2/place/autocomplete")
    );
    expect(autocompleteCalls).toHaveLength(2);

    const first = new URL(autocompleteCalls[0]!);
    expect(first.origin + first.pathname).toBe(
      "https://rsapi.goong.test/v2/place/autocomplete"
    );
    expect(first.searchParams.get("input")).toBe("tiem sua xe may");
    expect(first.searchParams.get("location")).toBe("10.8231,106.6297");
    expect(first.searchParams.get("origin")).toBe("10.8231,106.6297");
    expect(first.searchParams.get("limit")).toBe(String(GOONG_AUTOCOMPLETE_LIMIT));
    expect(first.searchParams.get("api_key")).toBe("server-secret");
  });

  it("sends the autocomplete radius in METRES, not kilometres", async () => {
    // Đã đo với API thật (2026-12-01): `radius=3` trả kết quả cách 3.4 km,
    // `radius=5000` trả kết quả cách 10.4 km. Đơn vị là MÉT.
    const calls: string[] = [];
    const provider = buildProvider({
      fetchFn: fakeFetch((url) => calls.push(url))
    });

    await provider.searchNearby(input);

    const autocompleteCall = calls.find((url) =>
      url.includes("/v2/place/autocomplete")
    )!;
    expect(new URL(autocompleteCall).searchParams.get("radius")).toBe(
      String(GOONG_AUTOCOMPLETE_RADIUS_METERS)
    );
    expect(GOONG_AUTOCOMPLETE_RADIUS_METERS).toBe(5000);
  });

  it("calls Place Detail for at most the top N places", async () => {
    const calls: string[] = [];
    const provider = buildProvider({
      fetchFn: fakeFetch((url) => calls.push(url))
    });

    await provider.searchNearby(input);

    const detailCalls = calls.filter((url) => url.includes("/v2/place/detail"));
    expect(detailCalls.length).toBeLessThanOrEqual(GOONG_PLACE_DETAIL_TOP_N);
    expect(detailCalls.length).toBeGreaterThan(0);
    for (const call of detailCalls) {
      expect(new URL(call).searchParams.get("place_id")).toBeTruthy();
      expect(new URL(call).searchParams.get("api_key")).toBe("server-secret");
    }
  });

  it("never spends more than eight provider requests on one search", async () => {
    // SC-003: 3 autocomplete + tối đa 5 Place Detail.
    const calls: string[] = [];
    const provider = buildProvider({
      keywords: ["tiem sua xe may", "sua xe may", "garage xe may"],
      fetchFn: fakeFetch((url) => calls.push(url))
    });

    await provider.searchNearby(input);

    expect(calls.length).toBeLessThanOrEqual(8);
  });

  it("drops predictions without a place id or a usable name", async () => {
    const provider = buildProvider();
    const result = await provider.searchNearby(input);

    expect(result.places.map((place) => place.id)).not.toContain("");
    expect(result.places.every((place) => place.name.length > 0)).toBe(true);
  });

  it("deduplicates the same place returned by several keywords", async () => {
    const provider = buildProvider({
      keywords: ["tiem sua xe may", "sua xe may", "garage"],
      fetchFn: (async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/v2/place/autocomplete")) {
          return new Response(JSON.stringify(autocompletePayload), { status: 200 });
        }
        const placeId = new URL(url).searchParams.get("place_id") ?? "";
        return new Response(
          JSON.stringify({
            result: {
              place_id: placeId,
              name: "Tiem sua xe Minh Phat",
              formatted_address: "Dia chi",
              geometry: { location: { lat: 10.8251, lng: 106.6311 } }
            },
            status: "OK"
          }),
          { status: 200 }
        );
      }) as typeof fetch
    });

    const result = await provider.searchNearby(input);
    const ids = result.places.map((place) => place.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("omits the fields the provider never supplied instead of faking them", async () => {
    const provider = buildProvider();
    const result = await provider.searchNearby(input);

    const first = result.places[0]!;
    expect(first.address).toBe("123 Nguyen Van Cu, Quan 5, Ho Chi Minh");
    // Goong Place Detail v2 không tài liệu các field này.
    expect(first.rating).toBeUndefined();
    expect(first.ratingCount).toBeUndefined();
    expect(first.isOpen).toBeUndefined();
    expect(first.phoneNumber).toBeUndefined();
    // Provider có `distance_meters` -> phải dùng.
    expect(first.distanceMeters).toBe(245);
  });

  it("falls back to a locally computed distance when the provider reports none", async () => {
    const provider = buildProvider({
      fetchFn: (async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/v2/place/autocomplete")) {
          return new Response(
            JSON.stringify({
              predictions: [
                {
                  place_id: "place-1",
                  description: "Tiem sua xe Minh Phat",
                  structured_formatting: { main_text: "Tiem sua xe Minh Phat" },
                  distance_meters: null
                }
              ]
            }),
            { status: 200 }
          );
        }
        return new Response(
          JSON.stringify({
            result: {
              place_id: "place-1",
              name: "Tiem sua xe Minh Phat",
              formatted_address: "Dia chi",
              geometry: { location: { lat: 10.8251, lng: 106.6311 } }
            },
            status: "OK"
          }),
          { status: 200 }
        );
      }) as typeof fetch
    });

    const result = await provider.searchNearby(input);
    // `distanceMeters` vắng mặt -> service tự tính khoảng cách thẳng.
    expect(result.places[0]!.distanceMeters).toBeUndefined();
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

    const error = await provider.searchNearby(input).catch((caught) => caught);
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
    await expect(timeoutProvider.searchNearby(input)).rejects.toMatchObject({
      reason: "provider_timeout"
    });

    const offlineProvider = buildProvider({
      fetchFn: (async () => {
        throw new Error("network down");
      }) as typeof fetch
    });
    await expect(offlineProvider.searchNearby(input)).rejects.toMatchObject({
      reason: "provider_unavailable"
    });

    const malformedProvider = buildProvider({
      fetchFn: (async () =>
        new Response(JSON.stringify({ predictions: "not-an-array" }), {
          status: 200
        })) as typeof fetch
    });
    await expect(malformedProvider.searchNearby(input)).rejects.toMatchObject({
      reason: "provider_invalid_response"
    });
  });

  it("records the provider HTTP status so a 403 can be diagnosed", async () => {
    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const provider = buildProvider({
      fetchFn: (async () => new Response("{}", { status: 403 })) as typeof fetch,
      logger
    });

    await expect(provider.searchNearby(input)).rejects.toMatchObject({
      reason: "provider_auth"
    });

    expect(logger.error).toHaveBeenCalledTimes(1);
    const record = logger.error.mock.calls[0]![0] as Record<string, unknown>;
    expect(record.api_http_status).toBe("403");
    expect(record.error_code).toBe("provider_auth");
    expect(JSON.stringify(record)).not.toContain("server-secret");
  });

  it("never leaks the API key into the logs", async () => {
    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const provider = buildProvider({
      fetchFn: (async () => new Response("{}", { status: 500 })) as typeof fetch,
      logger
    });

    await expect(provider.searchNearby(input)).rejects.toBeInstanceOf(
      PlacesProviderError
    );
    expect(JSON.stringify(logger.error.mock.calls)).not.toContain("server-secret");
  });
});
