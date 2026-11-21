import { z } from "zod";

/**
 * Response schemas for the public web statistics and the admin traffic
 * console.
 *
 * Two surfaces, one source of truth:
 *
 *  - `GET /api/v1/public/stats` — the PUBLIC landing-page payload. It is
 *    served without a session, so it must never contain anything a visitor
 *    should not see: only the aggregate visit totals and the Google Play
 *    rating summary.
 *  - `GET /api/v1/admin/traffic` — the ADMIN view. It adds the per-day and
 *    per-path breakdown so an operator can see WHERE the traffic comes from.
 *
 * The counters themselves are incremented by the backend (`POST
 * /api/v1/public/traffic`), never by the browser directly.
 */

/** A single day of traffic, as stored in `web_traffic_daily`. */
export const webTrafficDaySchema = z.object({
  /** Local calendar date (Vietnam time), `YYYY-MM-DD`. */
  local_date: z.string(),
  view_count: z.number().int().nonnegative(),
  unique_visitors: z.number().int().nonnegative()
});

export type WebTrafficDay = z.infer<typeof webTrafficDaySchema>;

/**
 * The public landing-page statistics.
 *
 * `total_visits` is the all-time pageview total for the site. `today_visits`
 * is the current local day. `rating` is `null` until an admin publishes a
 * Google Play rating — the UI must render "Chưa có đánh giá" rather than
 * `0`.
 */
export const publicWebStatsSchema = z.object({
  site: z.string(),
  total_visits: z.number().int().nonnegative(),
  today_visits: z.number().int().nonnegative(),
  week_visits: z.number().int().nonnegative(),
  rating: z
    .object({
      /** Average rating, 0–5, one decimal in practice. */
      value: z.number().nonnegative(),
      rating_count: z.number().int().nonnegative(),
      installs_band: z.string().optional(),
      /** `true` when no rating has been published yet. */
      has_rating: z.boolean()
    })
    .nullable(),
  /** When the numbers were computed (ISO 8601). */
  generated_at: z.string()
});

export type PublicWebStats = z.infer<typeof publicWebStatsSchema>;

/**
 * The admin traffic breakdown.
 *
 * `daily` is oldest-first so a chart reads left to right. `top_paths` is
 * sorted by view count, descending.
 */
export const adminTrafficResponseSchema = z.object({
  site: z.string(),
  from: z.string(),
  to: z.string(),
  total_visits: z.number().int().nonnegative(),
  unique_visitors: z.number().int().nonnegative(),
  today_visits: z.number().int().nonnegative(),
  week_visits: z.number().int().nonnegative(),
  daily: z.array(webTrafficDaySchema),
  top_paths: z.array(
    z.object({
      path_bucket: z.string(),
      view_count: z.number().int().nonnegative(),
      unique_visitors: z.number().int().nonnegative()
    })
  ),
  rating: z
    .object({
      value: z.number().nonnegative(),
      rating_count: z.number().int().nonnegative(),
      installs_band: z.string().optional(),
      has_rating: z.boolean()
    })
    .nullable()
});

export type AdminTrafficResponse = z.infer<typeof adminTrafficResponseSchema>;

/**
 * The body of `POST /api/v1/admin/traffic/app-store` — the admin command
 * that publishes the Google Play rating.
 *
 * `rating` and `rating_count` are both required together or both omitted:
 * a rating without a count (or the reverse) is not a meaningful statement.
 */
export const adminAppStoreStatsMutationSchema = z
  .object({
    reason: z.string().trim().min(10).max(500),
    rating: z.number().min(0).max(5),
    rating_count: z.number().int().min(0).max(1_000_000),
    installs_band: z
      .enum(["0", "1-10", "10-50", "50-100", "100-500", "500-1000", "1000+"])
      .optional(),
    app_id: z.string().trim().min(1).max(120).optional()
  })
  .strict();

export type AdminAppStoreStatsMutation = z.infer<
  typeof adminAppStoreStatsMutationSchema
>;

/**
 * The read side of the app-store command: the current values plus the
 * append-only history.
 */
export const adminAppStoreStatsResponseSchema = z.object({
  store: z.string(),
  app_id: z.string().nullable(),
  rating: z.number().nullable(),
  rating_count: z.number().int().nullable(),
  installs_band: z.string().nullable(),
  updated_at: z.string().nullable(),
  updated_by: z.string().nullable(),
  history: z.array(
    z.object({
      id: z.string(),
      rating: z.number().nullable(),
      rating_count: z.number().int().nullable(),
      installs_band: z.string().nullable(),
      reason: z.string(),
      updated_by: z.string(),
      created_at: z.string()
    })
  )
});

export type AdminAppStoreStatsResponse = z.infer<
  typeof adminAppStoreStatsResponseSchema
>;

/** The body of `POST /api/v1/public/traffic` — the visit counter. */
export const publicTrafficPingSchema = z
  .object({
    /** The site identifier; defaults to the single configured site. */
    site: z.string().trim().min(1).max(40).optional(),
    /** The raw path, mapped server-side to a bounded bucket. */
    path: z.string().trim().min(1).max(500).optional(),
    /**
     * An opaque visitor identifier the client generates once and keeps in
     * local storage. It is hashed server-side and never stored raw, so the
     unique-visitor count cannot be used to identify a person.
     */
    visitor_id: z.string().trim().min(8).max(200).optional()
  })
  .strict();

export type PublicTrafficPing = z.infer<typeof publicTrafficPingSchema>;
