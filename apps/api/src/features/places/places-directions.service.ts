import type { VerifiedSupabaseIdentity } from "@/features/auth/auth.types";
import type { UnitOfWork } from "@/server/repositories/contracts/unit-of-work";

import { loadActiveActor } from "../assignments/assignment.service";
import type { CachedPlacesValue } from "./places.cache";
import { ExpiringSingleFlightCache } from "./places.cache";
import { normalizePlacesProviderError } from "./places.provider";
import { PlacesError } from "./places.service";
import {
  PROVIDER_MESSAGES,
  type PlaceDirectionsGeometry,
  type PlaceDirectionsProviderResult,
  type PlaceDirectionsResult,
  type PlaceDirectionsVehicle,
  type PlacesProviderFailureReason,
  type PlacesProviderStatus
} from "./places.types";

/**
 * Provider chỉ đường (contract tối thiểu cho service).
 */
export type PlacesDirectionsProvider = {
  getDirections(input: {
    origin: { latitude: number; longitude: number };
    destination: { latitude: number; longitude: number };
    vehicle?: PlaceDirectionsVehicle;
  }): Promise<PlaceDirectionsProviderResult>;
};

export type PlacesDirectionsServiceOptions = {
  now?: () => Date;
  cacheTtlSeconds?: number;
};

const PROVIDER_STATUS_BY_REASON: Record<
  PlacesProviderFailureReason,
  PlacesProviderStatus
> = {
  provider_disabled: "disabled",
  provider_quota: "quota_exceeded",
  provider_rate_limited: "rate_limited",
  provider_auth: "unavailable",
  provider_error: "unavailable",
  provider_unavailable: "unavailable",
  provider_timeout: "timeout",
  provider_invalid_response: "invalid_response"
};

const EMPTY_GEOMETRY: PlaceDirectionsGeometry = {
  type: "LineString",
  coordinates: []
};

export type DirectionsSnapshot = {
  status: PlacesProviderStatus;
  result?: PlaceDirectionsProviderResult;
};

/**
 * Service chỉ đường.
 *
 * Read-only: không tạo service request, assignment, quote hay payment; không
 * lưu gì xuống database.
 *
 * Cache dùng chung pattern với `PlacesService`: chỉ cache kết quả THÀNH
 * CÔNG. Lỗi provider không được cache — nếu cache, một lần timeout sẽ khiến
 * mọi request sau đó tiếp tục trả lỗi cho tới hết TTL, khiến việc sửa
 * chung (key sai, provider hồi phục) không có tác dụng.
 */
export class PlacesDirectionsService {
  constructor(
    private readonly unitOfWork: UnitOfWork,
    private readonly provider: PlacesDirectionsProvider,
    private readonly cache: ExpiringSingleFlightCache<DirectionsSnapshot>,
    private readonly rateLimiter: {
      check(actorId: string): { allowed: boolean; retryAfterSeconds?: number };
    },
    private readonly options: PlacesDirectionsServiceOptions = {}
  ) {}

  async getDirections(
    identity: VerifiedSupabaseIdentity,
    input: {
      origin: { latitude: number; longitude: number };
      destination: { latitude: number; longitude: number };
      vehicle?: PlaceDirectionsVehicle;
    }
  ): Promise<PlaceDirectionsResult> {
    const actor = await this.unitOfWork.execute((repositories) =>
      loadActiveActor(repositories, identity.subject)
    );
    if (!actor.roles.includes("rider")) {
      throw new PlacesError(
        "FORBIDDEN",
        "Ban chi duoc dung tinh nang ban do.",
        403
      );
    }

    const limit = this.rateLimiter.check(actor.id);
    if (!limit.allowed) {
      throw new PlacesError(
        "RATE_LIMITED",
        "Ban gui qua nhieu yeu cau tim duong. Vui long thu lai sau.",
        429,
        limit.retryAfterSeconds
      );
    }

    const vehicle = input.vehicle ?? "motorcycle";
    const key = directionsCacheKey(input.origin, input.destination, vehicle);

    const wasCached = this.cache.peek(key) !== undefined;
    const cached = await this.cache.getOrLoad(key, async () => {
      try {
        const result = await this.provider.getDirections({
          origin: input.origin,
          destination: input.destination,
          vehicle
        });
        return {
          status: "available" as const,
          result
        } satisfies DirectionsSnapshot;
      } catch (error) {
        const normalized = normalizePlacesProviderError(error);
        return {
          status: PROVIDER_STATUS_BY_REASON[normalized.reason]
        } satisfies DirectionsSnapshot;
      }
    });

    const generatedAt = this.options.now?.() ?? new Date();
    const result = cached.value.result;

    return {
      origin: input.origin,
      destination: input.destination,
      vehicle,
      vehicle_fallback: result?.vehicleFallback ?? false,
      distance_meters: result?.distanceMeters ?? null,
      duration_seconds: result?.durationSeconds ?? null,
      geometry: result?.geometry ?? EMPTY_GEOMETRY,
      provider_status: cached.value.status,
      provider_message:
        cached.value.status === "available"
          ? null
          : PROVIDER_MESSAGES[cached.value.status],
      cached: wasCached,
      generated_at: generatedAt.toISOString()
    };
  }
}

/**
 * Cache key của một cặp toạ độ + profile phương tiện.
 *
 * Toạ độ được lượng tử hoá 4 chữ số thập phân (~11m) để hai rider gần nhau
 * dùng chung một entry — cùng logic với cache của tìm tiệm, nhưng lượng tử
 * chặt hơn vì đường đi thay đổi rất nhạy với điểm đầu/cuối.
 */
export function directionsCacheKey(
  origin: { latitude: number; longitude: number },
  destination: { latitude: number; longitude: number },
  vehicle: PlaceDirectionsVehicle
): string {
  return [
    origin.latitude.toFixed(4),
    origin.longitude.toFixed(4),
    destination.latitude.toFixed(4),
    destination.longitude.toFixed(4),
    vehicle
  ].join(":");
}

/**
 * Lỗi nghiệp vụ của feature chỉ đường.
 *
 * Dùng chung class `PlacesError` với feature tìm tiệm để route handler chỉ
 * cần một nhánh xử lý lỗi, nhưng thông điệp vẫn riêng cho từng feature.
 */
export { PlacesError };

export type { CachedPlacesValue };
