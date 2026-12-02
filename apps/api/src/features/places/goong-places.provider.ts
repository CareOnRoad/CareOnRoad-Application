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
  PlacesProviderFailureReason,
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
export const GOONG_AUTOCOMPLETE_LIMIT = 10;
/**
 * Số tiệm gọi Place Detail lấy tọa độ chính xác + địa chỉ.
 *
 * ✅ ĐO với API thật (2026-12-02) tại 4 tâm tìm kiếm: lấy Place Detail cho
 * 12 tiệm gần nhất rồi đếm số tiệm còn nằm trong 3 km theo tọa độ CHÍNH XÁC
 * (Haversine):
 *
 *   Tăng Nhơn Phú -> top4: 4,  top6: 6,  top8: 8,  top10: 10, top12: 12
 *   Gò Vấp       -> top4: 4,  top6: 6,  top8: 6,  top10: 6,  top12: 6
 *   Quận 9       -> top4: 4,  top6: 6,  top8: 8,  top10: 10, top12: 12
 *   Bình Thạnh   -> top4: 4,  top6: 6,  top8: 8,  top10: 9,  top12: 9
 *
 * ⇒ `8` là điểm cân bằng: thêm được tiệm ở các khu vực đông, mà vẫn giữ
 * chi phí 1 lượt tìm kiếm ở mức 3 + 8 = 11 request provider (Free Tier Goong
 * cho phép ~1.000 lượt tìm kiếm/tháng).
 */
export const GOONG_PLACE_DETAIL_TOP_N = 8;
export const GOONG_MAX_KEYWORDS = 3;

/**
 * Khoảng nghỉ tối thiểu giữa hai request provider (ms).
 *
 * ✅ ĐÃ ĐO với API thật (2026-12-02): bắn liên tiếp 12 request Autocomplete
 * không có nghỉ -> 1 request trả HTTP 429 `OVER_RATE_LIMIT`. Bắn lại với
 * nghỉ 200 / 250 / 400 / 700 ms -> 0 lỗi 429 trên 10-15 request liên tiếp.
 *
 * Trước đây provider bắn 3 Autocomplete + tối đa 5 Place Detail **liên tiếp
 * không nghỉ**, nên chính nó tự tạo ra 429. Backend map 429 thành
 * `provider_quota` -> `quota_exceeded`, và rider thấy danh sách TRỐNG với
 * thông báo "Đã vượt giới hạn tìm kiếm hôm nay" — trong khi thực tế quota
 * tháng còn dồn dư. Đó chính là lỗi mà production đang gặp.
 */
export const GOONG_PROVIDER_MIN_INTERVAL_MS = 250;

/**
 * Số lần thử lại khi provider trả 429 `OVER_RATE_LIMIT`.
 *
 * Rate limit là trạng thái TẠM THỜI, khác hẳn hết quota tháng. Thử lại với
 * backoff giúp một lần burst không làm hỏng cả lượt tìm kiếm.
 */
export const GOONG_RATE_LIMIT_MAX_RETRIES = 2;

/** Khoảng nghỉ giữa các lần thử lại (ms). */
export const GOONG_RATE_LIMIT_RETRY_DELAYS_MS = [500, 1500] as const;

/**
 * Deadline cho CẢ lượt tìm kiếm (ms).
 *
 * Vì sao cần: một lượt tìm kiếm gọi 3 Autocomplete + tối đa 8 Place Detail =
 * 11 request provider. Nếu provider chậm (mỗi request ~3-5 giây vì Goong
 * lúc đầu ngày chậm), tổng thời gian có thể vượt 20 giây — vượt timeout
 * 15 giây của mobile client. Client khi đó báo "không thể kết nối" và danh
 * sách TRỐNG, dù backend thực ra vẫn đang chạy.
 *
 * ⇒ Provider dừng sớm khi hết deadline và trả về những gì ĐÃ lấy được.
 * "Thấy 4 tiệm" tốt hơn "0 tiệm vì hết giờ".
 */
export const GOONG_SEARCH_DEADLINE_MS = 12_000;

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
 * Goong không có bộ lọc theo loại POI, nên recall phải đến từ từ khoá.
 *
 * ✅ ĐÃ ĐO với API thật (2026-12-02) tại 4 tâm tìm kiếm khác nhau ở TP.HCM
 * (Tăng Nhơn Phú, Gò Vấp, Quận 9, Bình Thạnh), đếm số tiệm DUY NHẤT trong
 * bán kính 3 km:
 *
 *   "tiệm sửa xe máy" / "sửa xe máy" / "garage xe máy" (bộ CŨ)
 *     -> 1 - 2 tiệm trong 3 km   (Gò Vấp: 1, Bình Thạnh: 1)
 *
 *   "sửa xe" / "tiệm sửa xe" / "sửa xe máy" (bộ MỚI)
 *     -> 4 - 9 tiệm trong 3 km   (Gò Vấp: 4, Bình Thạnh: 6)
 *
 * Lý do: Goong match theo TOKEN trong tên POI. "tiệm sửa xe máy" là cụm dài,
 * nên chỉ khớp với tên tiệm viết đúng cụm đó ("Tiệm sửa xe máy ..."), còn
 * "sửa xe" là cụm ngắn nên khớp được cả "Sửa xe Tài", "Sửa xe Thần",
 * "TIỆM SỬA XE PHƯƠNG" — đây đúng là tên tiệm thật ở Việt Nam.
 *
 * "garage xe máy" bị loại khỏi bộ mặc định vì nó là từ khoá tiếng Anh: trong
 * dữ liệu Việt Nam nó trả về tiệm ở Hà Nội / Bình Dương cách xa hàng chục
 * km, làm loãng kết quả và tốn quota Place Detail mà không dùng được.
 */
export const GOONG_DEFAULT_SEARCH_KEYWORDS = [
  "sửa xe",
  "tiệm sửa xe",
  "sửa xe máy"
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
   * Khoảng nghỉ tối thiểu giữa hai request provider (ms).
   *
   * Mặc định `GOONG_PROVIDER_MIN_INTERVAL_MS`. Xem hằng số để hiểu vì sao
   * cần: provider tự bắn burst sẽ tự nhận HTTP 429 từ Goong.
   */
  minIntervalMs?: number;
  /**
   * Số lần thử lại khi provider trả 429 `OVER_RATE_LIMIT`.
   *
   * Mặc định `GOONG_RATE_LIMIT_MAX_RETRIES`.
   */
  rateLimitMaxRetries?: number;
  /**
   * Deadline cho cả lượt tìm kiếm.
   *
   * Mặc định `GOONG_SEARCH_DEADLINE_MS`. Provider dừng sớm khi hết deadline
   * và trả về những gì đã lấy được — tốt hơn là để mobile timeout (15 giây)
   * và báo lỗi mạng.
   */
  searchDeadlineMs?: number;
  /** Hàm sleep để test được mà không phải chờ thật. */
  sleepFn?: (ms: number) => Promise<void>;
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
  private readonly minIntervalMs: number;
  private readonly rateLimitMaxRetries: number;
  private readonly searchDeadlineMs: number;
  private readonly sleepFn: (ms: number) => Promise<void>;
  /**
   * Mốc thời gian request provider cuối cùng được gửi đi.
   *
   * Dùng để giãn cách các request (throttle) — Goong trả 429 khi bị burst.
   */
  private lastRequestAtMs = 0;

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
    this.minIntervalMs = options.minIntervalMs ?? GOONG_PROVIDER_MIN_INTERVAL_MS;
    this.rateLimitMaxRetries =
      options.rateLimitMaxRetries ?? GOONG_RATE_LIMIT_MAX_RETRIES;
    this.searchDeadlineMs =
      options.searchDeadlineMs ?? GOONG_SEARCH_DEADLINE_MS;
    this.sleepFn = options.sleepFn ?? defaultSleep;
  }

  async searchNearby(
    input: PlacesProviderInput
  ): Promise<PlacesProviderResult> {
    const deadlineAtMs = Date.now() + this.searchDeadlineMs;
    const predictions = await this.collectPredictions(input, deadlineAtMs);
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
      // Hết deadline -> dừng sớm và trả về những gì ĐÃ lấy được.
      //
      // Vì sao: mobile client timeout 15 giây. Provider thường bị chậm vào
      // đầu ngày (Goong lúc đó ~3-5 giây/request). Nếu cứ chạy hết 11
      // request, tổng thời gian vượt timeout client và rider thấy "không
      // kết nối được" + danh sách TRỐNG. Dừng sớm giữ được "4 tiệm" thay
      // vì "0 tiệm".
      if (Date.now() >= deadlineAtMs) {
        this.logger.warn({
          event: "places.provider.deadline.reached",
          error_code: "provider_timeout",
          provider_name: "goong",
          collected_places: places.length
        });
        break;
      }
      // Place Detail lỗi KHÔNG được làm hỏng cả lượt tìm kiếm.
      //
      // Vì sao: một lượt tìm kiếm gọi tới 8 Place Detail liên tiếp. Nếu chỉ
      // 1 request lỗi (timeout / 429) mà làm hỏng cả lượt, rider thấy danh
      // sách TRỐNG dù 7 tiệm còn lại đã lấy được thành công. Vì vậy lỗi ở
      // tầng detail được nuốt (có log) và vòng lặp đi tiếp.
      let detail: GoongPlaceDetail | null = null;
      try {
        detail = await this.fetchPlaceDetail(
          prediction.place_id,
          deadlineAtMs
        );
      } catch (error) {
        const reason =
          error instanceof PlacesProviderError
            ? error.reason
            : "provider_error";
        this.logger.warn({
          event: "places.provider.detail.failed",
          error_code: reason,
          provider_name: "goong"
        });
        continue;
      }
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
   * Một lỗi provider ở bất kỳ từ khoá nào KHÔNG làm hỏng cả lượt tìm kiếm:
   * các từ khoá còn lại vẫn có thể trả kết quả. Chỉ khi TẤT CẢ từ khoá đều
   * lỗi thì lỗi mới được ném lên.
   *
   * Vì sao đổi: trước đây một request 429 của Goong làm hỏng cả lượt tìm
   * kiếm, và rider thấy danh sách TRỐNG — trong khi thực tế chỉ 1 từ khoá bị
   * từ chối. Giờ lỗi cục bộ được nuốt (có log), lỗi chung của provider thì
   * vẫn nổi lên.
   */
  private async collectPredictions(
    input: PlacesProviderInput,
    deadlineAtMs: number
  ): Promise<GoongPrediction[]> {
    const collected: GoongPrediction[] = [];
    let failures = 0;
    let firstError: unknown;
    for (const keyword of this.keywords) {
      if (Date.now() >= deadlineAtMs) {
        this.logger.warn({
          event: "places.provider.deadline.reached",
          error_code: "provider_timeout",
          provider_name: "goong",
          collected_places: collected.length
        });
        break;
      }
      try {
        const predictions = await this.fetchAutocomplete(
          keyword,
          input,
          deadlineAtMs
        );
        collected.push(...predictions);
      } catch (error) {
        failures += 1;
        firstError ??= error;
        const reason =
          error instanceof PlacesProviderError ? error.reason : "provider_error";
        this.logger.warn({
          event: "places.provider.keyword.failed",
          error_code: reason,
          provider_name: "goong"
        });
      }
    }
    if (failures === this.keywords.length && this.keywords.length > 0) {
      // Mọi từ khoá đều lỗi -> ném lại nguyên nhân GỐC (auth / quota /
      // timeout) để UI phân biệt được "key sai" với "hết quota" với "timeout".
      if (firstError instanceof PlacesProviderError) {
        throw firstError;
      }
      throw new PlacesProviderError("provider_error");
    }
    return collected;
  }

  private async fetchAutocomplete(
    keyword: string,
    input: PlacesProviderInput,
    deadlineAtMs: number
  ): Promise<GoongPrediction[]> {
    const url = new URL("/v2/place/autocomplete", this.baseUrl());
    url.searchParams.set("input", keyword);
    url.searchParams.set("location", coordinatePair(input));
    // `origin` là tham số DUY NHẤT làm provider trả `distance_meters`.
    url.searchParams.set("origin", coordinatePair(input));
    url.searchParams.set("radius", String(this.autocompleteRadius));
    url.searchParams.set("limit", String(this.autocompleteLimit));
    url.searchParams.set("api_key", this.options.apiKey);

    const payload = await this.requestJson(url, deadlineAtMs);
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
    placeId: string,
    deadlineAtMs: number
  ): Promise<GoongPlaceDetail | null> {
    const url = new URL("/v2/place/detail", this.baseUrl());
    // `place_id` của Goong chứa ký tự đặc biệt (`/`, `+`, `=`) -> phải encode.
    url.searchParams.set("place_id", placeId);
    url.searchParams.set("api_key", this.options.apiKey);

    const payload = await this.requestJson(url, deadlineAtMs);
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
   *
   * Có 2 lớp bảo vệ với Goong:
   *  1. THROTTLE — giãn cách mọi request provider tối thiểu
   *     `minIntervalMs`. Đo thật: burst 12 request liên tiếp -> 429.
   *  2. RETRY 429 — 429 `OVER_RATE_LIMIT` là trạng thái tạm thời, nên thử
   *     lại với backoff thay vì ném lỗi ngay.
   */
  private async requestJson(
    url: URL,
    deadlineAtMs: number
  ): Promise<unknown> {
    let attempt = 0;
    for (;;) {
      await this.throttle();
      try {
        return await this.requestJsonOnce(url);
      } catch (error) {
        const isRateLimited =
          error instanceof PlacesProviderError &&
          (error.reason === "provider_rate_limited" ||
            error.reason === "provider_quota") &&
          attempt < this.rateLimitMaxRetries;
        if (!isRateLimited) {
          throw error;
        }
        // Không thử lại nếu đã hết deadline: chờ thêm chỉ làm lượt tìm kiếm
        // chậm hơn mà không thêm được kết quả nào.
        if (Date.now() >= deadlineAtMs) {
          throw error;
        }
        const delay =
          GOONG_RATE_LIMIT_RETRY_DELAYS_MS[attempt] ??
          GOONG_RATE_LIMIT_RETRY_DELAYS_MS[
            GOONG_RATE_LIMIT_RETRY_DELAYS_MS.length - 1
          ]!;
        attempt += 1;
        this.logger.warn({
          event: "places.provider.retry",
          error_code: error.reason,
          provider_name: "goong",
          retry_attempt: attempt,
          retry_delay_ms: delay
        });
        await this.sleepFn(delay);
      }
    }
  }

  /**
   * Chờ cho tới khi đủ khoảng nghỉ tối thiểu kể từ request provider cuối.
   */
  private async throttle(): Promise<void> {
    if (this.minIntervalMs <= 0) {
      this.lastRequestAtMs = Date.now();
      return;
    }
    const now = Date.now();
    const elapsed = now - this.lastRequestAtMs;
    const waitMs = this.lastRequestAtMs === 0 ? 0 : this.minIntervalMs - elapsed;
    if (waitMs > 0) {
      await this.sleepFn(waitMs);
    }
    // Mốc thời gian được cập nhật SAU khi chờ, không cộng trước `waitMs` vào
    // mốc. Nếu cộng trước, request kế tiếp sẽ tính ra khoảng chờ lớn gấp
    // đôi (vì `elapsed` âm) và throttle vô tình nhân đôi khoảng nghỉ.
    this.lastRequestAtMs = Date.now();
  }

  private async requestJsonOnce(url: URL): Promise<unknown> {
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
        const reason = await this.classifyFailure(response);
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

  /**
   * Phân loại lỗi HTTP của provider.
   *
   * Điểm quan trọng: HTTP 429 của Goong có 2 nghĩa KHÁC NHAU:
   *   - `OVER_RATE_LIMIT` -> bị giới hạn TẦN SUẤT (tạm thời). Đây là lỗi
   *     mà chính backend gây ra khi bắn burst. Rider nên thử lại sau vài
   *     giây, và quota tháng vẫn còn dồn dư.
   *   - quota tháng đã hết -> rider không thể làm gì, chỉ chờ hết tháng.
   *
   * Gộp cả hai về `provider_quota` khiến rider thấy "Đã vượt giới hạn tìm
   * kiếm hôm nay" — thông điệp SAI, và che mất nguyên nhân thật. Đó chính là
   * lý do danh sách trống trên production trông như lỗi cấu hình key.
   *
   * Body của Goong KHÔNG được log (nó có thể chứa tên project), nên ta chỉ
   * đọc `error.code` để phân loại rồi vứt đi.
   */
  private async classifyFailure(response: Response): Promise<PlacesProviderFailureReason> {
    if (response.status === 401 || response.status === 403) {
      return "provider_auth";
    }
    if (response.status === 429) {
      const isRateLimit = await this.isOverRateLimit(response);
      return isRateLimit ? "provider_rate_limited" : "provider_quota";
    }
    return "provider_error";
  }

  /**
   * Đọc `error.code` của body 429 để biết đây là giới hạn tần suất hay hết
   * quota. Body bị bỏ qua hoàn toàn nếu không đọc được.
   */
  private async isOverRateLimit(response: Response): Promise<boolean> {
    try {
      const body = (await response.json()) as {
        error?: { code?: unknown };
      };
      return body?.error?.code === "OVER_RATE_LIMIT";
    } catch {
      return false;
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
    ),
    minIntervalMs: boundedInteger(
      environment.GOONG_PROVIDER_MIN_INTERVAL_MS,
      GOONG_PROVIDER_MIN_INTERVAL_MS,
      0,
      10_000
    ),
    rateLimitMaxRetries: boundedInteger(
      environment.GOONG_RATE_LIMIT_MAX_RETRIES,
      GOONG_RATE_LIMIT_MAX_RETRIES,
      0,
      5
    ),
    searchDeadlineMs: boundedInteger(
      environment.GOONG_SEARCH_DEADLINE_MS,
      GOONG_SEARCH_DEADLINE_MS,
      1000,
      60_000
    )
  });
}

/**
 * Sleep mặc định.
 *
 * Tách ra để test có thể inject `sleepFn` và kiểm tra logic throttle/retry
 * mà không phải chờ thật.
 */
function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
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
