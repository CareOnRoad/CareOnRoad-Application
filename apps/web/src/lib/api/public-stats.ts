import "server-only";

import { z } from "zod";

import { publicWebStatsSchema } from "@careonroad/api-contract/web-stats";

/**
 * The public landing-page statistics client.
 *
 * This module talks to the BACKEND (`/api/v1/public/stats`), not to Supabase.
 * The web app never reads the traffic tables directly — the backend owns the
 * aggregation, the path bucketing and the visitor hashing.
 *
 * The landing page must never fail because of the counter, so `fetchPublicWebStats`
 * returns `null` on any error and the UI renders "—" instead of a fake `0`.
 */

/** How long a stat read may take before the page gives up. */
const STATS_TIMEOUT_MS = 4_000;

export async function fetchPublicWebStats(): Promise<
  z.infer<typeof publicWebStatsSchema> | null
> {
  const baseUrl = process.env.API_BASE_URL;
  if (!baseUrl) {
    return null;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), STATS_TIMEOUT_MS);

  try {
    const response = await fetch(`${baseUrl.replace(/\/+$/, "")}/api/v1/public/stats`, {
      headers: { Accept: "application/json" },
      // The counter changes every minute; a short shared cache keeps the
      // landing page fast without showing stale numbers for long.
      next: { revalidate: 60 },
      signal: controller.signal
    });

    if (!response.ok) {
      return null;
    }

    const parsed = publicWebStatsSchema.safeParse(await response.json());
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}
