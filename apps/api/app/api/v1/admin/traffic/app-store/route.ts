import { createDefaultWebStatsRouteHandlers } from "@/features/web-stats/web-stats.route-handlers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * `POST /api/v1/admin/traffic/app-store` — publish the Google Play rating.
 *
 * Like every admin mutation, it requires an `X-Idempotency-Key` and a
 * reason; the reason is written to the audit log and to the append-only
 * version history.
 */
export async function POST(request: Request) {
  const idempotencyKey = request.headers.get("x-idempotency-key")?.trim() ?? "";
  return createDefaultWebStatsRouteHandlers().publishAppStoreStats(
    request,
    idempotencyKey
  );
}
