import type { LogEvent } from "@/lib/server-logger";
import { serverLogger } from "@/lib/server-logger";

import {
  DisabledPlacesProvider,
  PlacesProviderError,
  type PlacesProvider
} from "./places.provider";
import { MockPlacesProvider } from "./goong-places.mock.provider";
import {
  goongAutocompleteResponseSchema,
  goongPlaceDetailResponseSchema
} from "./places.schemas";
import type {
  PlacesProviderInput,
  PlacesProviderPlace,
  PlacesProviderResult
} from "./places.types";

/**
 * Goong Maps adapter for nearby repair garages.
 *
 * Goong has NO `car_repair` type filter, so recall has to come from keywords.
 * The adapter therefore:
 *   1. queries Autocomplete with up to three Vietnamese keywords,
 *   2. merges and dedupes the predictions by `place_id`,
 *   3. calls Place Detail for the closest N places to get a precise
 *      `formatted_address` and exact geometry,
 *   4. sorts by distance and caps the result.
 *
 * Cost control (SC-003): one uncached search spends at most
 * 3 + 5 = 8 provider requests. The 10-minute cache and the single-flight
 * cache in the service are what keep the real monthly volume far below
 * Goong's 30.000-request Free Tier allowance.
 */
export const GOONG_AUTOCOMPLETE_LIMIT = 5;
export const GOONG_PLACE_DETAIL_TOP_N = 5;
export const GOONG_MAX_KEYWORDS = 3;

/**
 * ✅ ĐÃ XÁC MINH với API thật (2026-12-01). Đo cùng một tâm tìm kiếm
 * (Quận 1, TP.HCM) với 3 giá trị `radius`, đọc `distance_meters` của kết
 * quả xa nhất:
 *
 *   radius=3     -> 3412, 3715, 926, 2000, 1377  (mét)
 *   radius=5000  -> 3412, 3489, 6179, 8519, 10409 (mét)
 *   radius=10000 -> 3412, 3489, 6179, 8519, 10409 (mét)
 *
 * Kết luận 1 — đơn vị là **MÉT**, không phải km. `radius=3` không phải
 * 3 km mà là 3 mét (provider vẫn trả kết quả cách 3.4 km).
 *
 * Kết luận 2 — `radius` KHÔNG lọc kết quả khi có `origin`: `radius=5000`
 * và `radius=10000` trả về CÙNG một tập kết quả. Nó là tham số chuyển
 * sau cho API, không phải bộ lọc. Khoảng cách thật sự do `placeDetailTopN`
 * và bộ lọc khoảng cách của service quyết định.
 *
 * ⇒ Giá trị cũ `3` SAI. Dùng `5000` (mét) cho khớp với cảm giác "tiệm
 * trong 5 km" mà người dùng mong đợi.
 */
export const GOONG_AUTOCOMPLETE_RADIUS_METERS = 5000;

/**
 * Từ khoá tìm kiếm tiếng Việt.
 *
 * Goong không có bộ lọc theo loại POI, nên recall phải đến từ từ khoá. Ba
 * từ khoá này là bộ phủ thực tế cho "tiệm sửa xe máy" tại Việt Nam.
 */
export const GOONG_DEFAULT_SEARCH_KEYWORDS = [
  "tiệm sửa xe máy",
  "sửa xe máy",
  "garage xe máy"
] as const;

export type GoongPlacesProviderOptions = {
  apiKey: string;
  baseUrl: string;
  timeoutMs: number;
  fetchFn?: typeof fetch;
  keywords?: readonly string[];
  autocompleteLimit?: number;
  placeDetailTopN?: number;
  /** Bán kính Autocomplete. Mặc định `GOONG_AUTOCOMPLETE_RADIUS_METERS`. */
  autocompleteRadius?: number;
  /**
   * Structured logger for provider failures.
   *
   * Why this matters: a misconfigured key and an exhausted quota both surface
   * as an empty garage list. Without a log line carrying the provider's own
   * HTTP status the operator cannot tell them apart, and the Goong error body
   * is deliberately NOT logged (it can name the project).
   */
  logger?: {
    info(payload: LogEvent): void;
    warn(payload: LogEvent): void;
    error(payload: LogEvent): void;
  };
};

type GoongPrediction = {
  place_id?: string;
  description?: string;
  structured_formatting?: {
    main_text?: string;
    secondary_text?: string;
  };
  compound?: {
    commune?: string;
    district?: string;
    province?: string;
  };
  types?: string[];
  distance_meters?: number | null;
};

export class GoongPlacesProvider implements PlacesProvider {
  readonly source = "goong" as const;
  private readonly fetchFn: typeof fetch;
  private readonly logger: NonNullable<GoongPlacesProviderOptions["logger"]>;
  private readonly keywords: readonly string[];
  private readonly autocompleteLimit: number;
  private readonly placeDetailTopN: number;
  private readonly autocompleteRadius: number;

  constructor(private readonly options: GoongPlacesProviderOptions) {
    this.fetchFn = options.fetchFn ?? fetch;
    this.logger = options.logger ?? serverLogger;
    this.keywords = (options.keywords ?? GOONG_DEFAULT_SEARCH_KEYWORDS).slice(
      0,
      GOONG_MAX_KEYWORDS
    );
    this.autocompleteLimit =
      options.autocompleteLimit ?? GOONG_AUTOCOMPLETE_LIMIT;
    this.placeDetailTopN = options.placeDetailTopN ?? GOONG_PLACE_DETAIL_TOP_N;
    this.autocompleteRadius =
      options.autocompleteRadius ?? GOONG_AUTOCOMPLETE_RADIUS_METERS;
  }

  async searchNearby(
    input: PlacesProviderInput
  ): Promise<PlacesProviderResult> {
    const predictions = await this.collectPredictions(input);
    const merged = mergePredictions(predictions);
    const closest = merged
      .filter(
        (prediction): prediction is GoongPrediction & { place_id: string } =>
          typeof prediction.place_id === "string" && prediction.place_id.length > 0
      )
      .slice()
      .sort((left, right) => {
        const leftDistance = left.distance_meters ?? Number.POSITIVE_INFINITY;
        const rightDistance = right.distance_meters ?? Number.POSITIVE_INFINITY;
        return leftDistance - rightDistance;
      })
      .slice(0, this.placeDetailTopN);

    const places: PlacesProviderPlace[] = [];
    for (const prediction of closest) {
      const detail = await this.fetchPlaceDetail(prediction.place_id);
      const place = toProviderPlace(prediction, detail);
      if (place) {
        places.push(place);
      }
    }
    return { places };
  }

  /**
   * Gọi Autocomplete cho từng từ khoá.
   *
   * Một lỗi provider ở bất kỳ từ khoá nào cũng làm hỏng cả lượt tìm kiếm,
   * và lỗi đó được ném lên (không bị nuốt). Lý do: người dùng cần biết
   * "tìm kiếm hỏng vì hạn mức / key sai" khác với "không có tiệm nào quanh
   * đây" — hai trạng thái đó phải khác nhau trong UI, và chỉ provider mới
   * biết được nguyên nhân.
   */
  private async collectPredictions(
    input: PlacesProviderInput
  ): Promise<GoongPrediction[]> {
    const collected: GoongPrediction[] = [];
    for (const keyword of this.keywords) {
      const predictions = await this.fetchAutocomplete(keyword, input);
      collected.push(...predictions);
    }
    return collected;
  }

  private async fetchAutocomplete(
    keyword: string,
    input: PlacesProviderInput
  ): Promise<GoongPrediction[]> {
    const url = new URL("/v2/place/autocomplete", this.baseUrl());
    url.searchParams.set("input", keyword);
    url.searchParams.set("location", coordinatePair(input));
    // `origin` là tham số DUY NHẤT làm provider trả `distance_meters`.
    url.searchParams.set("origin", coordinatePair(input));
    url.searchParams.set("radius", String(this.autocompleteRadius));
    url.searchParams.set("limit", String(this.autocompleteLimit));
    url.searchParams.set("api_key", this.options.apiKey);

    const payload = await this.requestJson(url);
    const parsed = goongAutocompleteResponseSchema.safeParse(payload);
    if (!parsed.success) {
      this.logger.error({
        event: "places.provider.failed",
        error_code: "provider_invalid_response",
        api_http_status: "200",
        provider_name: "goong"
      });
      throw new PlacesProviderError("provider_invalid_response");
    }
    return parsed.data.predictions ?? [];
  }

  private async fetchPlaceDetail(
    placeId: string
  ): Promise<GoongPlaceDetail | null> {
    const url = new URL("/v2/place/detail", this.baseUrl());
    // `place_id` của Goong chứa ký tự đặc biệt (`/`, `+`, `=`) -> phải encode.
    url.searchParams.set("place_id", placeId);
    url.searchParams.set("api_key", this.options.apiKey);

    const payload = await this.requestJson(url);
    const parsed = goongPlaceDetailResponseSchema.safeParse(payload);
    if (!parsed.success) {
      this.logger.error({
        event: "places.provider.failed",
        error_code: "provider_invalid_response",
        api_http_status: "200",
        provider_name: "goong"
      });
      throw new PlacesProviderError("provider_invalid_response");
    }
    return parsed.data.result ?? null;
  }

  /**
   * Gọi provider và parse JSON, chuyển mọi lỗi thành taxonomy có kiểm soát.
   */
  private async requestJson(url: URL): Promise<unknown> {
    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(),
      this.options.timeoutMs
    );
    try {
      const response = await this.fetchFn(url.toString(), {
        method: "GET",
        headers: { Accept: "application/json" },
        signal: controller.signal
      });

      if (!response.ok) {
        const reason =
          response.status === 401 || response.status === 403
            ? "provider_auth"
            : response.status === 429
              ? "provider_quota"
              : "provider_error";
        this.logger.error({
          event: "places.provider.failed",
          error_code: reason,
          api_http_status: String(response.status),
          provider_name: "goong"
        });
        throw new PlacesProviderError(reason);
      }

      return await response.json().catch(() => undefined);
    } catch (error) {
      if (error instanceof PlacesProviderError) {
        throw error;
      }
      if (
        controller.signal.aborted ||
        (error instanceof DOMException && error.name === "AbortError")
      ) {
        this.logger.error({
          event: "places.provider.failed",
          error_code: "provider_timeout",
          provider_name: "goong"
        });
        throw new PlacesProviderError("provider_timeout");
      }
      this.logger.error({
        event: "places.provider.failed",
        error_code: "provider_unavailable",
        provider_name: "goong"
      });
      throw new PlacesProviderError("provider_unavailable");
    } finally {
      clearTimeout(timeout);
    }
  }

  private baseUrl(): string {
    return this.options.baseUrl.replace(/\/$/, "");
  }
}

type GoongPlaceDetail = {
  place_id?: string;
  name?: string;
  formatted_address?: string;
  geometry?: {
    location?: {
      lat?: number;
      lng?: number;
    };
  };
};

function coordinatePair(input: PlacesProviderInput): string {
  return `${input.latitude},${input.longitude}`;
}

/**
 * Gộp các prediction từ nhiều từ khoá, dedupe theo `place_id`.
 *
 * `distance_meters` của cùng một place_id có thể khác nhau giữa các lần
 * gọi; giữ giá trị nhỏ nhất vì nó là khoảng cách gần nhất tới tâm tìm kiếm.
 */
function mergePredictions(
  predictions: readonly GoongPrediction[]
): GoongPrediction[] {
  const byId = new Map<string, GoongPrediction>();
  for (const prediction of predictions) {
    const placeId = prediction.place_id?.trim();
    if (!placeId) {
      continue;
    }
    const existing = byId.get(placeId);
    if (!existing) {
      byId.set(placeId, prediction);
      continue;
    }
    const existingDistance = existing.distance_meters ?? Number.POSITIVE_INFINITY;
    const nextDistance = prediction.distance_meters ?? Number.POSITIVE_INFINITY;
    if (nextDistance < existingDistance) {
      byId.set(placeId, {
        ...existing,
        distance_meters: prediction.distance_meters ?? existing.distance_meters
      });
    }
  }
  return [...byId.values()];
}

/**
 * Chuẩn hoá một prediction + (tuỳ chọn) place detail thành place trung tính.
 *
 * Capability-based: field nào provider KHÔNG cung cấp thì field đó vắng mặt.
 */
function toProviderPlace(
  prediction: GoongPrediction,
  detail: GoongPlaceDetail | null
): PlacesProviderPlace | null {
  const name = (
    detail?.name ??
    prediction.structured_formatting?.main_text ??
    prediction.description
  )?.trim();
  if (!name) {
    return null;
  }

  const latitude = detail?.geometry?.location?.lat;
  const longitude = detail?.geometry?.location?.lng;
  if (typeof latitude !== "number" || typeof longitude !== "number") {
    return null;
  }

  const place: PlacesProviderPlace = {
    id: prediction.place_id!,
    name,
    latitude,
    longitude
  };

  const address = detail?.formatted_address?.trim();
  if (address) {
    place.address = address;
  }

  const distanceMeters = prediction.distance_meters;
  if (typeof distanceMeters === "number" && Number.isFinite(distanceMeters)) {
    place.distanceMeters = Math.round(distanceMeters);
  }

  const primaryType = prediction.types?.[0]?.trim();
  if (primaryType) {
    place.primaryType = primaryType;
  }

  return place;
}

/**
 * Chọn provider theo môi trường.
 *
 * Thứ tự ưu tiên:
 *   1. `GOONG_MOCK_ENABLED=true`  -> mock provider (dữ liệu mẫu định vị quanh
 *      rider, `mock: true` trong response). Cho phép kiểm chứng UI trước khi
 *      có key, không đốt quota.
 *   2. `GOONG_PLACES_ENABLED=false` -> provider disabled (rider thấy trạng
 *      thái "đang được cấu hình").
 *   3. có `GOONG_API_KEY`         -> provider Goong thật.
 */
export function createGoongPlacesProviderFromEnv(
  environment: NodeJS.ProcessEnv = process.env
): PlacesProvider {
  const mockEnabled = environment.GOONG_MOCK_ENABLED?.trim().toLowerCase();
  if (mockEnabled === "true") {
    return new MockPlacesProvider();
  }

  const enabled = environment.GOONG_PLACES_ENABLED?.trim().toLowerCase();
  const apiKey = environment.GOONG_API_KEY?.trim();
  if (enabled === "false" || !apiKey) {
    return new DisabledPlacesProvider();
  }

  return new GoongPlacesProvider({
    apiKey,
    baseUrl: environment.GOONG_BASE_URL?.trim() || "https://rsapi.goong.io",
    timeoutMs: boundedInteger(environment.PLACES_TIMEOUT_MS, 3000, 500, 10_000),
    keywords: parseKeywords(environment.GOONG_SEARCH_KEYWORDS),
    autocompleteRadius: boundedInteger(
      environment.GOONG_AUTOCOMPLETE_RADIUS_METERS,
      GOONG_AUTOCOMPLETE_RADIUS_METERS,
      100,
      50_000
    )
  });
}

/**
 * Đọc danh sách từ khoá từ biến môi trường (phân tách bằng dấu phẩy).
 */
function parseKeywords(raw: string | undefined): string[] | undefined {
  const trimmed = raw?.trim();
  if (!trimmed) {
    return undefined;
  }
  const keywords = trimmed
    .split(",")
    .map((keyword) => keyword.trim())
    .filter((keyword) => keyword.length > 0)
    .slice(0, GOONG_MAX_KEYWORDS);
  return keywords.length > 0 ? keywords : undefined;
}

function boundedInteger(
  value: string | undefined,
  fallback: number,
  min: number,
  max: number
): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= min && parsed <= max
    ? parsed
    : fallback;
}
