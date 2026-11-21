import { createHash } from "node:crypto";

import { isIsoDate, vietnamToday } from "@/lib/vietnam-date";

/**
 * The web traffic + app-store statistics feature.
 *
 * Two audiences, one data model:
 *
 *  - the PUBLIC landing page needs an aggregate visit total and the Google
 *    Play rating, and nothing else;
 *  - the ADMIN console needs the same numbers plus the per-day and per-path
 *    breakdown, and can publish a new rating.
 *
 * Design rules that shaped this file:
 *
 * 1. **The counter is server-side.** The browser sends a ping; the backend
 *    decides which bucket it belongs to. A client cannot inflate the counter
 *    by sending a path that maps to a different bucket, because the bucket
 *    mapping is a fixed allow-list.
 * 2. **A visitor is counted once per day.** The client sends an opaque id it
 *    generates once; the backend hashes it with a server salt, so the raw id
 *    never reaches the database and cannot be used to recognise a person.
 * 3. **Failed counts are not fatal.** A broken counter must never break the
 *    landing page, so `recordVisit` swallows its own failures.
 */

/** The site identifier stored with every counter row. */
export const DEFAULT_SITE = "careonroad";

/**
 * The paths that are counted.
 *
 * Anything else is bucketed as `(other)`, so a crawler hitting thousands of
 * URLs cannot blow up the table.
 */
const TRACKED_PATHS: Record<string, string> = {
  "/": "/",
  "/dich-vu": "/dich-vu",
  "/dich-vu/bang-gia": "/dich-vu/bang-gia",
  "/dich-vu/bao-dung": "/dich-vu/bao-dung",
  "/dich-vu/thay-nhot": "/dich-vu/thay-nhot",
  "/dich-vu/sua-chua": "/dich-vu/sua-chua",
  "/dich-vu/cuu-ho": "/dich-vu/cuu-ho",
  "/blog": "/blog",
  "/lien-he": "/lien-he",
  "/chinh-sach-bao-mat": "/chinh-sach-bao-mat"
};

const OTHER_BUCKET = "(other)";

/** Maps a raw path to its tracked bucket. */
export function bucketForPath(rawPath: string | undefined): string {
  if (!rawPath) {
    return OTHER_BUCKET;
  }
  const withoutQuery = rawPath.split("?")[0].split("#")[0];
  const normalized = withoutQuery.length > 1 ? withoutQuery.replace(/\/+$/, "") : withoutQuery;
  return TRACKED_PATHS[normalized] ?? OTHER_BUCKET;
}

/**
 * Hashes the client visitor id with a server salt.
 *
 * The salt is a server-side secret, so the stored hash cannot be reversed or
 * correlated with the same id on another site.
 */
export function hashVisitorId(visitorId: string | undefined, salt: string): string | null {
  if (!visitorId) {
    return null;
  }
  const trimmed = visitorId.trim();
  if (trimmed.length < 8 || trimmed.length > 200) {
    return null;
  }
  return createHash("sha256").update(`${salt}:${trimmed}`).digest("hex");
}

export type PublicStatsPayload = {
  site: string;
  total_visits: number;
  today_visits: number;
  week_visits: number;
  rating: {
    value: number;
    rating_count: number;
    installs_band?: string;
    has_rating: boolean;
  } | null;
  generated_at: string;
};

export type AdminTrafficPayload = {
  site: string;
  from: string;
  to: string;
  total_visits: number;
  unique_visitors: number;
  today_visits: number;
  week_visits: number;
  daily: Array<{
    local_date: string;
    view_count: number;
    unique_visitors: number;
  }>;
  top_paths: Array<{
    path_bucket: string;
    view_count: number;
    unique_visitors: number;
  }>;
  rating: {
    value: number;
    rating_count: number;
    installs_band?: string;
    has_rating: boolean;
  } | null;
};

export type WebStatsDependencies = {
  webTraffic: {
    totals(site: string): Promise<{ totalViews: number; totalUniqueVisitors: number }>;
    totalsForDay(
      site: string,
      localDate: string
    ): Promise<{ totalViews: number; totalUniqueVisitors: number }>;
    totalsSinceDay(
      site: string,
      fromLocalDate: string
    ): Promise<{ totalViews: number; totalUniqueVisitors: number }>;
    daily(
      site: string,
      fromLocalDate: string,
      toLocalDate: string
    ): Promise<
      Array<{ localDate: string; viewCount: number; uniqueVisitors: number }>
    >;
    topPaths(
      site: string,
      fromLocalDate: string,
      toLocalDate: string,
      limit: number
    ): Promise<
      Array<{ pathBucket: string; viewCount: number; uniqueVisitors: number }>
    >;
    recordVisit(input: {
      site: string;
      localDate: string;
      pathBucket: string;
      visitorHash: string | null;
      now: Date;
    }): Promise<void>;
  };
  appStoreStats: {
    read(): Promise<{
      rating: number | null;
      ratingCount: number | null;
      installsBand: string | null;
      appId: string | null;
      updatedAt: Date | null;
      updatedBy: string | null;
    } | null>;
  };
  now?: () => Date;
  salt?: string;
};

const DAY_MS = 24 * 60 * 60 * 1000;

/** The default window of the admin traffic breakdown. */
export const TRAFFIC_WINDOW_DAYS = 30;

export class WebStatsService {
  constructor(private readonly dependencies: WebStatsDependencies) {}

  /** The public landing-page payload. */
  async publicStats(): Promise<PublicStatsPayload> {
    const now = this.dependencies.now?.() ?? new Date();
    const today = vietnamToday(now);
    const weekStart = vietnamToday(new Date(now.getTime() - 6 * DAY_MS));

    const [totals, todayTotals, weekTotals, rating] = await Promise.all([
      this.dependencies.webTraffic.totals(DEFAULT_SITE),
      this.dependencies.webTraffic.totalsForDay(DEFAULT_SITE, today),
      this.dependencies.webTraffic.totalsSinceDay(DEFAULT_SITE, weekStart),
      this.dependencies.appStoreStats.read()
    ]);

    return {
      site: DEFAULT_SITE,
      total_visits: totals.totalViews,
      today_visits: todayTotals.totalViews,
      week_visits: weekTotals.totalViews,
      rating: toRatingPayload(rating),
      generated_at: now.toISOString()
    };
  }

  /** The admin traffic breakdown. */
  async adminTraffic(input: {
    from?: string;
    to?: string;
  }): Promise<AdminTrafficPayload> {
    const now = this.dependencies.now?.() ?? new Date();
    const today = vietnamToday(now);
    const to = isIsoDate(input.to ?? "") ? (input.to as string) : today;
    const defaultFrom = vietnamToday(new Date(now.getTime() - (TRAFFIC_WINDOW_DAYS - 1) * DAY_MS));
    const from = isIsoDate(input.from ?? "") ? (input.from as string) : defaultFrom;

    const [totals, todayTotals, weekTotals, daily, topPaths, rating] =
      await Promise.all([
        this.dependencies.webTraffic.totals(DEFAULT_SITE),
        this.dependencies.webTraffic.totalsForDay(DEFAULT_SITE, today),
        this.dependencies.webTraffic.totalsSinceDay(
          DEFAULT_SITE,
          vietnamToday(new Date(now.getTime() - 6 * DAY_MS))
        ),
        this.dependencies.webTraffic.daily(DEFAULT_SITE, from, to),
        this.dependencies.webTraffic.topPaths(DEFAULT_SITE, from, to, 10),
        this.dependencies.appStoreStats.read()
      ]);

    return {
      site: DEFAULT_SITE,
      from,
      to,
      total_visits: totals.totalViews,
      unique_visitors: totals.totalUniqueVisitors,
      today_visits: todayTotals.totalViews,
      week_visits: weekTotals.totalViews,
      daily: daily.map((row) => ({
        local_date: row.localDate,
        view_count: row.viewCount,
        unique_visitors: row.uniqueVisitors
      })),
      top_paths: topPaths.map((row) => ({
        path_bucket: row.pathBucket,
        view_count: row.viewCount,
        unique_visitors: row.uniqueVisitors
      })),
      rating: toRatingPayload(rating)
    };
  }

  /**
   * Counts one visit.
   *
   * Failures are swallowed: a broken counter must never break the page that
   * reports it.
   */
  async recordVisit(input: {
    path?: string;
    visitorId?: string;
  }): Promise<void> {
    const now = this.dependencies.now?.() ?? new Date();
    try {
      await this.dependencies.webTraffic.recordVisit({
        site: DEFAULT_SITE,
        localDate: vietnamToday(now),
        pathBucket: bucketForPath(input.path),
        visitorHash: hashVisitorId(input.visitorId, this.dependencies.salt ?? "careonroad"),
        now
      });
    } catch {
      // The counter is best-effort by design.
    }
  }
}

function toRatingPayload(rating: {
  rating: number | null;
  ratingCount: number | null;
  installsBand: string | null;
} | null) {
  if (!rating || rating.rating === null || rating.ratingCount === null) {
    return null;
  }
  return {
    value: rating.rating,
    rating_count: rating.ratingCount,
    ...(rating.installsBand ? { installs_band: rating.installsBand } : {}),
    has_rating: true
  };
}
