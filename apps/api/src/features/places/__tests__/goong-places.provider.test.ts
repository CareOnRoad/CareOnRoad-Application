import { describe, expect, it, vi } from "vitest";

import type { LogEvent } from "@/lib/server-logger";

import {
  GOONG_AUTOCOMPLETE_LIMIT,
  GOONG_AUTOCOMPLETE_RADIUS_METERS,
  GOONG_DEFAULT_SEARCH_KEYWORDS,
  GOONG_PLACE_DETAIL_TOP_N,
  GOONG_PROVIDER_MIN_INTERVAL_MS,
  GOONG_RATE_LIMIT_MAX_RETRIES,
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
    minIntervalMs: number;
    rateLimitMaxRetries: number;
    searchDeadlineMs: number;
    sleepFn: (ms: number) => Promise<void>;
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
    // Test không được chờ thật -> throttle/retry được kiểm tra bằng `sleepFn`.
    minIntervalMs: 0,
    sleepFn: async () => undefined,
    searchDeadlineMs: 60_000,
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

  it("never spends more provider requests than the documented budget on one search", async () => {
    // 3 Autocomplete + tối đa `GOONG_PLACE_DETAIL_TOP_N` Place Detail.
    const calls: string[] = [];
    const provider = buildProvider({
      keywords: ["tiem sua xe may", "sua xe may", "garage xe may"],
      fetchFn: fakeFetch((url) => calls.push(url))
    });

    await provider.searchNearby(input);

    expect(calls.length).toBeLessThanOrEqual(
      3 + GOONG_PLACE_DETAIL_TOP_N
    );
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
      // Không retry: đang kiểm tra PHÂN LOẠI lỗi, không phải cơ chế retry.
      rateLimitMaxRetries: 0,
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
      keywords: ["sua xe"],
      fetchFn: (async () => new Response("{}", { status: 403 })) as typeof fetch,
      logger
    });

    await expect(provider.searchNearby(input)).rejects.toMatchObject({
      reason: "provider_auth"
    });

    // 1 từ khoá -> 1 log lỗi provider.
    expect(logger.error).toHaveBeenCalledTimes(1);
    const record = logger.error.mock.calls[0]![0] as Record<string, unknown>;
    expect(record.api_http_status).toBe("403");
    expect(record.error_code).toBe("provider_auth");
    expect(JSON.stringify(record)).not.toContain("server-secret");
  });

  it("distinguishes a rate limited request from an exhausted monthly quota", async () => {
    // HTTP 429 của Goong có 2 nghĩa: `OVER_RATE_LIMIT` (giới hạn TẦN SUẤT,
    // tạm thời) và quota tháng đã hết. Gộp chung khiến rider thấy thông
    // điệp SAI ("đã hết hạn mức") cho một lỗi tạm thời.
    const rateLimited = buildProvider({
      rateLimitMaxRetries: 0,
      keywords: ["sua xe"],
      fetchFn: (async () =>
        new Response(
          JSON.stringify({
            error: { code: "OVER_RATE_LIMIT", message: "too fast" }
          }),
          { status: 429 }
        )) as typeof fetch
    });
    await expect(rateLimited.searchNearby(input)).rejects.toMatchObject({
      reason: "provider_rate_limited"
    });

    const quotaExhausted = buildProvider({
      rateLimitMaxRetries: 0,
      keywords: ["sua xe"],
      fetchFn: (async () =>
        new Response(
          JSON.stringify({
            error: { code: "QUOTA_EXCEEDED", message: "no quota" }
          }),
          { status: 429 }
        )) as typeof fetch
    });
    await expect(quotaExhausted.searchNearby(input)).rejects.toMatchObject({
      reason: "provider_quota"
    });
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

  // ---------------------------------------------------------------------
  // Rate limit (HTTP 429) — nguyên nhân gốc khiến danh sách tiệm trống ở
  // production trước khi sửa. Đo thật với Goong ngày 2026-12-02: burst 12
  // request liên tiếp -> 1 lần 429 `OVER_RATE_LIMIT`.
  // ---------------------------------------------------------------------

  it("waits between provider requests so Goong does not rate limit the burst", async () => {
    // Provider bắn 3 Autocomplete + N Place Detail. Nếu không throttle, chính
    // provider tự tạo ra 429 -> rider thấy danh sách trống.
    const slept: number[] = [];
    const provider = buildProvider({
      minIntervalMs: GOONG_PROVIDER_MIN_INTERVAL_MS,
      sleepFn: async (ms) => {
        slept.push(ms);
      },
      keywords: ["sua xe", "tiem sua xe"],
      fetchFn: fakeFetch()
    });

    await provider.searchNearby(input);

    // Số request provider = 2 Autocomplete + N Place Detail. Mọi lần chờ
    // phải nằm trong khoảng throttle, và phải có ít nhất 1 lần chờ (vì
    // request thứ 2 trở đi đều phải giãn cách request trước).
    expect(slept.length).toBeGreaterThan(0);
    for (const ms of slept) {
      expect(ms).toBeGreaterThanOrEqual(0);
      expect(ms).toBeLessThanOrEqual(GOONG_PROVIDER_MIN_INTERVAL_MS);
    }
  });

  it("retries a rate limited request instead of failing the whole search", async () => {
    // 429 là trạng thái TẠM THỜI. Không retry thì một burst nhỏ làm hỏng
    // cả lượt tìm kiếm và rider thấy danh sách trống.
    let attempts = 0;
    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const provider = buildProvider({
      rateLimitMaxRetries: GOONG_RATE_LIMIT_MAX_RETRIES,
      keywords: ["sua xe"],
      logger,
      fetchFn: (async (url: RequestInfo | URL) => {
        const urlString = String(url);
        if (urlString.includes("/v2/place/autocomplete")) {
          attempts += 1;
          if (attempts === 1) {
            return new Response(
              JSON.stringify({
                error: { code: "OVER_RATE_LIMIT", message: "too fast" }
              }),
              { status: 429 }
            );
          }
          return new Response(JSON.stringify(autocompletePayload), {
            status: 200
          });
        }
        return fakeFetch()(url);
      }) as typeof fetch
    });

    const result = await provider.searchNearby(input);

    expect(attempts).toBe(2);
    expect(result.places.length).toBeGreaterThan(0);
    expect(logger.warn).toHaveBeenCalled();
  });

  it("gives up on a rate limited request after the retry budget is spent", async () => {
    let attempts = 0;
    const provider = buildProvider({
      rateLimitMaxRetries: 1,
      keywords: ["sua xe"],
      fetchFn: (async (url: RequestInfo | URL) => {
        if (String(url).includes("/v2/place/autocomplete")) {
          attempts += 1;
          return new Response("{}", { status: 429 });
        }
        return fakeFetch()(url);
      }) as typeof fetch
    });

    await expect(provider.searchNearby(input)).rejects.toBeInstanceOf(
      PlacesProviderError
    );
    // 1 lần đầu + 1 lần retry = 2 lần gọi provider cho lần tìm kiếm đầu.
    expect(attempts).toBe(2);
  });

  it("keeps the results of the keywords that succeeded when one keyword fails", async () => {
    // Một từ khoá bị từ chối KHÔNG được làm mất kết quả của các từ khoá
    // còn lại — nếu không, rider thấy danh sách trống một cách vô nghĩa.
    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    let keywordCalls = 0;
    const provider = buildProvider({
      keywords: ["sua xe", "tiem sua xe"],
      logger,
      fetchFn: (async (url: RequestInfo | URL) => {
        const urlString = String(url);
        if (urlString.includes("/v2/place/autocomplete")) {
          keywordCalls += 1;
          if (keywordCalls === 1) {
            return new Response("{}", { status: 429 });
          }
          return new Response(JSON.stringify(autocompletePayload), {
            status: 200
          });
        }
        return fakeFetch()(url);
      }) as typeof fetch
    });

    const result = await provider.searchNearby(input);

    expect(result.places.length).toBeGreaterThan(0);
    expect(logger.warn).toHaveBeenCalled();
  });

  it("fails the search when every keyword fails", async () => {
    const provider = buildProvider({
      keywords: ["sua xe", "tiem sua xe"],
      fetchFn: (async () => new Response("{}", { status: 403 })) as typeof fetch
    });

    await expect(provider.searchNearby(input)).rejects.toBeInstanceOf(
      PlacesProviderError
    );
  });

  it("sorts the places by distance so the nearest garage comes first", async () => {
    // Thứ tự trả về phải là gần -> xa để sheet hiển thị đúng.
    const provider = buildProvider({
      keywords: ["sua xe"],
      fetchFn: (async (url: RequestInfo | URL) => {
        const urlString = String(url);
        if (urlString.includes("/v2/place/autocomplete")) {
          return new Response(
            JSON.stringify({
              predictions: [
                {
                  place_id: "far",
                  description: "Garage xa",
                  structured_formatting: { main_text: "Garage xa" },
                  distance_meters: 2500
                },
                {
                  place_id: "near",
                  description: "Garage gan",
                  structured_formatting: { main_text: "Garage gan" },
                  distance_meters: 300
                }
              ]
            }),
            { status: 200 }
          );
        }
        const placeId = new URL(urlString).searchParams.get("place_id") ?? "";
        return new Response(
          JSON.stringify({
            result: {
              place_id: placeId,
              name: placeId === "near" ? "Garage gan" : "Garage xa",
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

    expect(result.places.map((place) => place.id)).toEqual(["near", "far"]);
    expect(result.places[0]!.distanceMeters).toBe(300);
  });

  it("uses the Vietnamese repair keywords that actually match real garages", async () => {
    // Đo thật ngày 2026-12-02: bộ từ khoá cũ ("tiệm sửa xe máy" / "sửa xe máy"
    // / "garage xe máy") chỉ trả về 1-2 tiệm trong 3 km ở các tâm TP.HCM.
    // Bộ mới khớp được cả "Sửa xe Tài", "Sửa xe Thần", "TIỆM SỬA XE PHƯƠNG".
    expect(GOONG_DEFAULT_SEARCH_KEYWORDS).toContain("sửa xe");
    expect(GOONG_DEFAULT_SEARCH_KEYWORDS).toContain("tiệm sửa xe");
    expect(GOONG_DEFAULT_SEARCH_KEYWORDS).not.toContain("garage xe máy");
  });

  // ---------------------------------------------------------------------
  // Place Detail lỗi — 1 tiệm hỏng KHÔNG được làm hỏng cả lượt tìm kiếm.
  // ---------------------------------------------------------------------

  it("keeps the garages whose Place Detail succeeded when one detail call fails", async () => {
    // Một lượt tìm kiếm gọi tới 8 Place Detail. Nếu 1 request lỗi mà làm
    // hỏng cả lượt, rider thấy danh sách TRỐNG dù 7 tiệm đã lấy được.
    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    let detailCalls = 0;
    const provider = buildProvider({
      keywords: ["sua xe"],
      logger,
      fetchFn: (async (url: RequestInfo | URL) => {
        const urlString = String(url);
        if (urlString.includes("/v2/place/autocomplete")) {
          return new Response(
            JSON.stringify({
              predictions: [
                {
                  place_id: "ok-1",
                  description: "Garage ok",
                  structured_formatting: { main_text: "Garage ok" },
                  distance_meters: 200
                },
                {
                  place_id: "broken",
                  description: "Garage hong",
                  structured_formatting: { main_text: "Garage hong" },
                  distance_meters: 100
                }
              ]
            }),
            { status: 200 }
          );
        }
        detailCalls += 1;
        if (detailCalls === 1) {
          return new Response("{}", { status: 500 });
        }
        return new Response(
          JSON.stringify({
            result: {
              place_id: "ok-1",
              name: "Garage ok",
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

    expect(result.places.map((place) => place.id)).toEqual(["ok-1"]);
    expect(logger.warn).toHaveBeenCalled();
  });

  // ---------------------------------------------------------------------
  // Deadline — provider không được chạy quá timeout của mobile client.
  // ---------------------------------------------------------------------

  it("stops early and returns what it already collected when the deadline passes", async () => {
    // Mobile client timeout 15 giây. Nếu provider cứ chạy hết 11 request khi
    // Goong chậm, client timeout và rider thấy danh sách TRỐNG. Provider phải
    // dừng sớm và trả về phần đã lấy được.
    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    let detailCalls = 0;
    const provider = buildProvider({
      keywords: ["sua xe"],
      logger,
      // Deadline cực ngắn -> vòng lặp Place Detail phải dừng sớm.
      searchDeadlineMs: 1,
      sleepFn: async (ms) => {
        await new Promise((resolve) => setTimeout(resolve, ms));
      },
      fetchFn: (async (url: RequestInfo | URL) => {
        const urlString = String(url);
        if (urlString.includes("/v2/place/autocomplete")) {
          return new Response(
            JSON.stringify({
              predictions: Array.from({ length: 8 }, (_, index) => ({
                place_id: `place-${index}`,
                description: `Garage ${index}`,
                structured_formatting: { main_text: `Garage ${index}` },
                distance_meters: (index + 1) * 100
              }))
            }),
            { status: 200 }
          );
        }
        detailCalls += 1;
        return new Response(
          JSON.stringify({
            result: {
              place_id: `place-${detailCalls}`,
              name: `Garage ${detailCalls}`,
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

    // Không phải lỗi: vẫn trả về kết quả (có thể rỗng) thay vì ném lỗi.
    expect(Array.isArray(result.places)).toBe(true);
    // Provider không được bắn hết 8 Place Detail khi deadline đã hết.
    expect(detailCalls).toBeLessThan(8);
    expect(logger.warn).toHaveBeenCalled();
  });

  it("never asks for more place details than the documented top N", async () => {
    const calls: string[] = [];
    const provider = buildProvider({
      keywords: ["sua xe"],
      fetchFn: (async (url: RequestInfo | URL) => {
        const urlString = String(url);
        calls.push(urlString);
        if (urlString.includes("/v2/place/autocomplete")) {
          return new Response(
            JSON.stringify({
              predictions: Array.from({ length: 20 }, (_, index) => ({
                place_id: `place-${index}`,
                description: `Garage ${index}`,
                structured_formatting: { main_text: `Garage ${index}` },
                distance_meters: (index + 1) * 10
              }))
            }),
            { status: 200 }
          );
        }
        const placeId = new URL(urlString).searchParams.get("place_id") ?? "";
        return new Response(
          JSON.stringify({
            result: {
              place_id: placeId,
              name: `Garage ${placeId}`,
              formatted_address: "Dia chi",
              geometry: { location: { lat: 10.8251, lng: 106.6311 } }
            },
            status: "OK"
          }),
          { status: 200 }
        );
      }) as typeof fetch
    });

    await provider.searchNearby(input);

    const detailCalls = calls.filter((url) => url.includes("/v2/place/detail"));
    expect(detailCalls).toHaveLength(GOONG_PLACE_DETAIL_TOP_N);
  });
});
