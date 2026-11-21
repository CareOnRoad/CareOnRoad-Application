import { createDefaultWebStatsRouteHandlers } from "@/features/web-stats/web-stats.route-handlers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * `GET /api/v1/admin/traffic` — the admin traffic breakdown.
 *
 * Admin session required. Returns the totals plus the per-day and per-path
 * detail the landing page does not expose.
 */
export async function GET(request: Request) {
  return createDefaultWebStatsRouteHandlers().adminTraffic(request);
}
