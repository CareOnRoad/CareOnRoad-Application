import { createDefaultWebStatsRouteHandlers } from "@/features/web-stats/web-stats.route-handlers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * `POST /api/v1/public/traffic` — the visit counter.
 *
 * The browser sends the path it rendered and an opaque visitor id. The
 * backend maps the path to a fixed bucket and hashes the visitor id, so the
 * counter cannot be inflated by an arbitrary URL and the stored data cannot
 * identify a person.
 *
 * The response is `202` even when the ping is refused: a broken counter
 * must never break the page that reports it.
 */
export async function POST(request: Request) {
  return createDefaultWebStatsRouteHandlers().recordVisit(request);
}
