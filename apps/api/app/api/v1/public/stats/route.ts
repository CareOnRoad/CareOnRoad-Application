import { createDefaultWebStatsRouteHandlers } from "@/features/web-stats/web-stats.route-handlers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * `GET /api/v1/public/stats` — the public landing-page statistics.
 *
 * No session: the payload is the aggregate visit total and the Google Play
 * rating only. The response is cacheable for a minute so a landing page
 * render never waits on the database.
 */
export async function GET() {
  return createDefaultWebStatsRouteHandlers().publicStats();
}
