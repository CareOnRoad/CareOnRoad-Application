/**
 * LIVE smoke test against the real Goong Maps REST API.
 *
 * WHY THIS IS A SEPARATE FILE, NOT PART OF THE NORMAL SUITE
 * -------------------------------------------------------
 * This file makes REAL outbound network requests that CONSUME Goong quota
 * (Free Tier: 30.000 REST requests/month). The normal `pnpm.cmd test` run
 * must never spend the operator's quota, so this file is EXCLUDED from
 * `vitest.config.ts` and only runs when explicitly requested:
 *
 *   pnpm.cmd --filter @careonroad/api exec vitest run \
 *     src/features/places/__tests__/goong-live-smoke.test.ts
 *
 * It is a plain `.test.ts` (not `.integration.test.ts`) so it is NOT picked
 * up by the DB-suite include/exclude rules either; the explicit path is the
 * only way in.
 *
 * QUOTA BUDGET (deliberately tiny)
 * --------------------------------
 * - Places: 1 Autocomplete request + 1 Place Detail request.
 * - Directions: 1 request.
 * Total: at most 3 provider requests per run.
 *
 * REDACTION
 * ---------
 * The API key is never printed. Failures print only the provider's HTTP
 * status and the controlled error taxonomy, never the raw provider body
 * (it can name the Goong project).
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import {
  GoongDirectionsProvider
} from "../goong-directions.provider";
import { GoongPlacesProvider } from "../goong-places.provider";

/**
 * Tâm tìm kiếm: Quận 1, TP.HCM — khu vực có nhiều tiệm sửa xe máy.
 */
const CENTER = { latitude: 10.7769, longitude: 106.7009 };

/**
 * Điểm đến: chợ Bến Thành — cách tâm ~1.5 km, đủ để có một tuyến đường
 * thật với polyline.
 */
const DESTINATION = { latitude: 10.7751, longitude: 106.7019 };

/**
 * Đọc `.env.local` của `apps/api` mà KHÔNG ghi đè biến đã có trong
 * `process.env`.
 *
 * `process.loadEnvFile` sẽ overwrite, nên ta tự parse để không đè giá trị
 * đã được set từ CLI.
 */
function loadLocalEnvironment(): Record<string, string> {
  const environment: Record<string, string> = {};
  for (const candidate of [
    resolve(process.cwd(), ".env.local"),
    resolve(process.cwd(), "../../.env.local")
  ]) {
    if (!existsSync(candidate)) {
      continue;
    }
    for (const match of readFileSync(candidate, "utf8").matchAll(
      /^([A-Z][A-Z0-9_]*)=(.*)$/gm
    )) {
      const name = match[1]!;
      if (environment[name] === undefined) {
        environment[name] = match[2]!.trim().replace(/^["']|["']$/g, "");
      }
    }
  }
  return environment;
}

/**
 * Thử lại khi gặp lỗi mạng tạm thời (timeout / provider unreachable).
 *
 * KHÔNG thử lại khi provider trả 401/403 (key sai) hoặc 429 (hết quota):
 * đó là lỗi cấu hình, không phải lỗi tạm thời, và thử lại chỉ đốt thêm
 * quota.
 */
async function retryTransient<T>(run: () => Promise<T>): Promise<T> {
  const transientReasons = new Set(["provider_timeout", "provider_unavailable"]);
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await run();
    } catch (error) {
      lastError = error;
      const reason =
        error && typeof error === "object" && "reason" in error
          ? String((error as { reason: unknown }).reason)
          : "";
      if (!transientReasons.has(reason)) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 1000 * (attempt + 1)));
    }
  }
  throw lastError;
}

const fileEnvironment = loadLocalEnvironment();
const environment: NodeJS.ProcessEnv = { ...fileEnvironment, ...process.env };

const apiKey = environment.GOONG_API_KEY?.trim() ?? "";
const baseUrl = environment.GOONG_BASE_URL?.trim() || "https://rsapi.goong.io";
const mockEnabled = environment.GOONG_MOCK_ENABLED?.trim().toLowerCase();
const placesEnabled = environment.GOONG_PLACES_ENABLED?.trim().toLowerCase();

describe("Goong live smoke (real network, consumes quota)", () => {
  it("has a real key configured and is NOT in mock mode", () => {
    // Red-capable: without this, every other test would silently pass on a
    // disabled provider (searchNearby throws provider_disabled).
    expect(apiKey.length).toBeGreaterThan(0);
    expect(mockEnabled).not.toBe("true");
    expect(placesEnabled).not.toBe("false");
  });

  it("returns nearby Vietnamese garages via Goong Places", async () => {
    const provider = new GoongPlacesProvider({
      apiKey,
      baseUrl,
      timeoutMs: 8000,
      // Một từ khoá duy nhất -> chỉ 1 request Autocomplete.
      //
      // "sửa xe" khớp được cả "Sửa xe Tài", "Sửa xe Thần",
      // "TIỆM SỬA XE PHƯƠNG" (đo thật 2026-12-02) — "tiệm sửa xe máy" chỉ
      // khớp tên tiệm viết đúng cụm dài đó nên recall kém hơn nhiều.
      keywords: ["sửa xe"],
      autocompleteLimit: 1,
      placeDetailTopN: 1
    });

    const result = await retryTransient(() =>
      provider.searchNearby({
        latitude: CENTER.latitude,
        longitude: CENTER.longitude,
        radiusMeters: 3000
      })
    );

    // Dữ liệu Việt Nam hợp lệ: tọa độ trong lãnh thổ VN.
    expect(result.places.length).toBeGreaterThan(0);
    const first = result.places[0]!;
    expect(first.name.length).toBeGreaterThan(0);
    expect(first.latitude).toBeGreaterThan(8);
    expect(first.latitude).toBeLessThan(24);
    expect(first.longitude).toBeGreaterThan(102);
    expect(first.longitude).toBeLessThan(110);
    console.log(
      `[goong-live] places OK: "${first.name}" @ ${first.latitude},${first.longitude} distance=${first.distanceMeters ?? "n/a"}`
    );
  }, 20_000);

  it("returns a real Vietnamese route via Goong Directions", async () => {
    const provider = new GoongDirectionsProvider({
      apiKey,
      baseUrl,
      timeoutMs: 8000
    });

    const result = await retryTransient(() =>
      provider.getDirections({
        origin: CENTER,
        destination: DESTINATION
      })
    );

    expect(result.distanceMeters).toBeGreaterThan(0);
    expect(result.durationSeconds).toBeGreaterThan(0);
    expect(result.geometry.coordinates.length).toBeGreaterThan(1);
    // GeoJSON order: [longitude, latitude].
    const first = result.geometry.coordinates[0]!;
    expect(first[0]).toBeGreaterThan(102);
    expect(first[0]).toBeLessThan(110);
    expect(first[1]).toBeGreaterThan(8);
    expect(first[1]).toBeLessThan(24);
    console.log(
      `[goong-live] directions OK: distance=${result.distanceMeters}m duration=${result.durationSeconds}s points=${result.geometry.coordinates.length} vehicle=${result.vehicle} fallback=${result.vehicleFallback}`
    );
  }, 20_000);
});
