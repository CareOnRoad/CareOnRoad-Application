import type { LogEvent } from "@/lib/server-logger";
import { serverLogger } from "@/lib/server-logger";

import { decodeEncodedPolyline } from "./polyline";
import { PlacesProviderError } from "./places.provider";
import { goongDirectionsResponseSchema } from "./places.schemas";
import type {
  PlaceDirectionsProviderResult,
  PlaceDirectionsVehicle
} from "./places.types";

/**
 * Toạ độ một điểm.
 */
type GeoPoint = { latitude: number; longitude: number };

/**
 * Goong Maps Directions adapter.
 *
 * Why the vehicle fallback exists:
 *   Goong's `vehicle` parameter does not document `motorcycle` on every
 *   deployment. When the provider rejects the motorcycle profile, the
 *   adapter retries with `car` and marks the result as a fallback, so the
 *   rider is told "this is a car estimate" instead of silently getting a
 *   route computed for a different vehicle.
 *
 * Why the fallback is NOT retried for other errors:
 *   A 401/403 (bad key), a 429 (quota) or a 5xx (provider down) will fail
 *   again with `car`. Retrying would double the request cost for no gain and
 *   would blur the real cause in the logs.
 */
export type GoongDirectionsProviderOptions = {
  apiKey: string;
  baseUrl: string;
  timeoutMs: number;
  fetchFn?: typeof fetch;
  logger?: {
    info(payload: LogEvent): void;
    warn(payload: LogEvent): void;
    error(payload: LogEvent): void;
  };
};

/**
 * HTTP status that means "provider did not like this request shape".
 *
 * A 400 with the two-wheeler profile is the signal to retry with `car`.
 */
const VEHICLE_REJECTED_STATUS = 400;

/**
 * Ánh xạ profile phương tiện của contract sang token mà Goong thực sự chấp nhận.
 *
 * ⚠️ ĐÃ XÁC MINH với API thật (2026-12-01). Goong trả HTTP 400 với body
 * `unknown variant \`motorcycle\`, expected one of \`car\`, \`bike\`, \`truck\`,
 * \`taxi\`, \`hd\`` cho mọi token ngoài danh sách đó.
 *
 * Hệ quả nếu gửi `motorcycle`:
 *   1. Provider từ chối (400) -> adapter phải thử lại với `car`.
 *   2. Mỗi lượt chỉ đường tốn **2** REST request thay vì 1 -> quota bị đốt
 *      gấp đôi, và tuyến trả về là ước tính của xe ô tô chứ không phải xe máy.
 *
 * Contract phía client (`PlaceDirectionsVehicle`) giữ nguyên `motorcycle`:
 * đó là ngôn ngữ nghiệp vụ của sản phẩm. Chỉ token gửi lên provider đổi.
 */
const PROVIDER_VEHICLE_TOKEN: Record<PlaceDirectionsVehicle, string> = {
  motorcycle: "bike",
  car: "car"
};

export class GoongDirectionsProvider {
  readonly source = "goong" as const;
  private readonly fetchFn: typeof fetch;
  private readonly logger: NonNullable<GoongDirectionsProviderOptions["logger"]>;

  constructor(private readonly options: GoongDirectionsProviderOptions) {
    this.fetchFn = options.fetchFn ?? fetch;
    this.logger = options.logger ?? serverLogger;
  }

  async getDirections(input: {
    origin: GeoPoint;
    destination: GeoPoint;
    vehicle?: PlaceDirectionsVehicle;
  }): Promise<PlaceDirectionsProviderResult> {
    const vehicle = input.vehicle ?? "motorcycle";

    try {
      return await this.requestRoute(input.origin, input.destination, vehicle, false);
    } catch (error) {
      const isVehicleRejection =
        error instanceof PlacesProviderError &&
        error.reason === "provider_error" &&
        error.httpStatus === VEHICLE_REJECTED_STATUS &&
        vehicle === "motorcycle";
      if (!isVehicleRejection) {
        throw error;
      }

      this.logger.warn({
        event: "places.directions.vehicle_fallback",
        error_code: "vehicle_profile_rejected",
        api_http_status: String(VEHICLE_REJECTED_STATUS),
        provider_name: "goong"
      });
      // `vehicle` trong kết quả vẫn là profile ĐÃ YÊU CẦU ("motorcycle"),
      // kèm cờ `vehicle_fallback`. Client cần biết cả hai: hành trình được
      // tính cho xe máy, nhưng con đường là ước tính của xe ô tô.
      return this.requestRoute(input.origin, input.destination, "car", true);
    }
  }

  private async requestRoute(
    origin: GeoPoint,
    destination: GeoPoint,
    routeVehicle: PlaceDirectionsVehicle,
    vehicleFallback: boolean
  ): Promise<PlaceDirectionsProviderResult> {
    const requestedVehicle: PlaceDirectionsVehicle = vehicleFallback
      ? "motorcycle"
      : routeVehicle;
    const url = new URL("/v2/direction", this.options.baseUrl.replace(/\/$/, ""));
    url.searchParams.set("origin", coordinatePair(origin));
    url.searchParams.set("destination", coordinatePair(destination));
    url.searchParams.set("vehicle", PROVIDER_VEHICLE_TOKEN[routeVehicle]);
    url.searchParams.set("api_key", this.options.apiKey);

    const payload = await this.requestJson(url);
    const parsed = goongDirectionsResponseSchema.safeParse(payload);
    if (!parsed.success) {
      this.logger.error({
        event: "places.provider.failed",
        error_code: "provider_invalid_response",
        api_http_status: "200",
        provider_name: "goong"
      });
      throw new PlacesProviderError("provider_invalid_response");
    }

    const route = parsed.data.routes?.[0];
    const leg = route?.legs?.[0];
    const distanceMeters = leg?.distance?.value;
    const durationSeconds = leg?.duration?.value;
    const encoded = route?.overview_polyline?.points;

    return {
      distanceMeters:
        typeof distanceMeters === "number" ? Math.round(distanceMeters) : undefined,
      durationSeconds:
        typeof durationSeconds === "number" ? Math.round(durationSeconds) : undefined,
      geometry: {
        type: "LineString",
        coordinates: decodeEncodedPolyline(encoded)
      },
      vehicle: requestedVehicle,
      vehicleFallback
    };
  }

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
        throw new PlacesProviderError(reason, response.status);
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
}

function coordinatePair(point: GeoPoint): string {
  return `${point.latitude},${point.longitude}`;
}

/**
 * Chọn provider chỉ đường theo môi trường.
 *
 * Provider thật dùng `GOONG_API_KEY` — cùng một key với provider tìm tiệm,
 * vì Goong gộp chúng trong một gói. `GOONG_DIRECTIONS_ENABLED=false` tắt
 * riêng feature chỉ đường mà vẫn giữ được tìm tiệm.
 */
export function createGoongDirectionsProviderFromEnv(
  environment: NodeJS.ProcessEnv = process.env
): GoongDirectionsProvider | DisabledDirectionsProvider {
  const enabled = environment.GOONG_DIRECTIONS_ENABLED?.trim().toLowerCase();
  const apiKey = environment.GOONG_API_KEY?.trim();
  if (enabled === "false" || !apiKey) {
    return new DisabledDirectionsProvider();
  }
  return new GoongDirectionsProvider({
    apiKey,
    baseUrl: environment.GOONG_BASE_URL?.trim() || "https://rsapi.goong.io",
    timeoutMs: boundedInteger(
      environment.GOONG_DIRECTIONS_TIMEOUT_MS ?? environment.PLACES_TIMEOUT_MS,
      3000,
      500,
      10_000
    )
  });
}

/**
 * Provider chỉ đường khi chưa cấu hình key.
 *
 * Không gọi mạng: service ánh xạ thành `provider_status = "disabled"`.
 */
export class DisabledDirectionsProvider {
  readonly source = "none" as const;

  async getDirections(): Promise<never> {
    throw new PlacesProviderError("provider_disabled");
  }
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
