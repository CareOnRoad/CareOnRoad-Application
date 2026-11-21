import type { TransactionSql } from "postgres";

import type {
  AppStoreRating,
  AppStoreRatingVersion,
  AppStoreStatsRepository,
  TrafficDayRow,
  TrafficPathRow,
  TrafficTotals,
  WebTrafficRepository
} from "../contracts/web-stats.repository";

/**
 * PostgreSQL adapters for the traffic counter and the app-store rating.
 *
 * The unique-visitor count is a per-(site, day, path) SET of hashed visitor
 * ids. The ids live in `web_traffic_daily_visitors`, so the exact same
 * visitor counted twice in a day increments `view_count` twice but
 * `unique_visitors` only once. The visitor ids are stored HASHED — the raw
 * client value never reaches the database.
 */
export class PostgresWebTrafficRepository implements WebTrafficRepository {
  constructor(private readonly sql: TransactionSql) {}

  async recordVisit(input: {
    site: string;
    localDate: string;
    pathBucket: string;
    visitorHash: string | null;
    now: Date;
  }): Promise<void> {
    await this.sql`
      insert into web_traffic_daily (site, local_date, path_bucket, view_count, unique_visitors, created_at, updated_at)
      values (${input.site}, ${input.localDate}, ${input.pathBucket}, 1, 0, ${input.now}, ${input.now})
      on conflict (site, local_date, path_bucket) do update
        set view_count = web_traffic_daily.view_count + 1, updated_at = excluded.updated_at
    `;

    if (!input.visitorHash) {
      return;
    }

    // The visitor row is the authority for uniqueness: the insert only
    // succeeds once per (site, day, path, visitor), and the counter is
    // bumped in the same statement.
    const inserted = await this.sql<{ inserted: number }[]>`
      insert into web_traffic_daily_visitors (site, local_date, path_bucket, visitor_hash, created_at)
      values (${input.site}, ${input.localDate}, ${input.pathBucket}, ${input.visitorHash}, ${input.now})
      on conflict (site, local_date, path_bucket, visitor_hash) do nothing
      returning 1 as inserted
    `;

    if (inserted.length > 0) {
      await this.sql`
        update web_traffic_daily
        set unique_visitors = unique_visitors + 1, updated_at = ${input.now}
        where site = ${input.site} and local_date = ${input.localDate} and path_bucket = ${input.pathBucket}
      `;
    }
  }

  async totals(site: string): Promise<TrafficTotals> {
    const [row] = await this.sql<TrafficTotalsRow[]>`
      select coalesce(sum(view_count), 0)::int as view_count,
        coalesce(sum(unique_visitors), 0)::int as unique_visitors
      from web_traffic_daily where site = ${site}
    `;
    return { totalViews: row?.view_count ?? 0, totalUniqueVisitors: row?.unique_visitors ?? 0 };
  }

  async totalsForDay(site: string, localDate: string): Promise<TrafficTotals> {
    const [row] = await this.sql<TrafficTotalsRow[]>`
      select coalesce(sum(view_count), 0)::int as view_count,
        coalesce(sum(unique_visitors), 0)::int as unique_visitors
      from web_traffic_daily where site = ${site} and local_date = ${localDate}
    `;
    return { totalViews: row?.view_count ?? 0, totalUniqueVisitors: row?.unique_visitors ?? 0 };
  }

  async totalsSinceDay(site: string, fromLocalDate: string): Promise<TrafficTotals> {
    const [row] = await this.sql<TrafficTotalsRow[]>`
      select coalesce(sum(view_count), 0)::int as view_count,
        coalesce(sum(unique_visitors), 0)::int as unique_visitors
      from web_traffic_daily where site = ${site} and local_date >= ${fromLocalDate}
    `;
    return { totalViews: row?.view_count ?? 0, totalUniqueVisitors: row?.unique_visitors ?? 0 };
  }

  async daily(site: string, fromLocalDate: string, toLocalDate: string): Promise<TrafficDayRow[]> {
    const rows = await this.sql<TrafficDayRowSql[]>`
      select local_date, view_count, unique_visitors
      from web_traffic_daily
      where site = ${site} and local_date >= ${fromLocalDate} and local_date <= ${toLocalDate}
      order by local_date asc
    `;
    return rows.map((row) => ({
      localDate: formatLocalDate(row.local_date),
      viewCount: row.view_count,
      uniqueVisitors: row.unique_visitors
    }));
  }

  async topPaths(
    site: string,
    fromLocalDate: string,
    toLocalDate: string,
    limit: number
  ): Promise<TrafficPathRow[]> {
    const rows = await this.sql<TrafficPathRowSql[]>`
      select path_bucket, view_count, unique_visitors
      from web_traffic_daily
      where site = ${site} and local_date >= ${fromLocalDate} and local_date <= ${toLocalDate}
      order by view_count desc, path_bucket asc
      limit ${limit}
    `;
    return rows.map((row) => ({
      pathBucket: row.path_bucket,
      viewCount: row.view_count,
      uniqueVisitors: row.unique_visitors
    }));
  }
}

export class PostgresAppStoreStatsRepository implements AppStoreStatsRepository {
  constructor(private readonly sql: TransactionSql) {}

  async read(): Promise<AppStoreRating | null> {
    const [row] = await this.sql<AppStoreRow[]>`
      select id, store, app_id, rating, rating_count, installs_band, updated_at, updated_by
      from app_store_stats where store = 'google_play'
    `;
    if (!row) {
      return null;
    }
    return {
      rating: row.rating === null ? null : Number(row.rating),
      ratingCount: row.rating_count,
      installsBand: row.installs_band,
      appId: row.app_id,
      updatedAt: row.updated_at,
      updatedBy: row.updated_by
    };
  }

  async history(limit: number): Promise<AppStoreRatingVersion[]> {
    const rows = await this.sql<AppStoreVersionRow[]>`
      select id, rating, rating_count, installs_band, reason, updated_by, created_at
      from app_store_stat_versions
      order by created_at desc, id desc
      limit ${limit}
    `;
    return rows.map((row) => ({
      id: row.id,
      rating: row.rating === null ? null : Number(row.rating),
      ratingCount: row.rating_count,
      installsBand: row.installs_band,
      reason: row.reason,
      updatedBy: row.updated_by,
      createdAt: row.created_at
    }));
  }

  async publish(input: {
    id: string;
    versionId: string;
    rating: number;
    ratingCount: number;
    installsBand: string | null;
    appId: string | null;
    actorId: string;
    reason: string;
    now: Date;
  }): Promise<AppStoreRating> {
    const [row] = await this.sql<AppStoreRow[]>`
      insert into app_store_stats (id, store, app_id, rating, rating_count, installs_band, updated_at, updated_by)
      values (${input.id}, 'google_play', ${input.appId}, ${input.rating}, ${input.ratingCount}, ${input.installsBand}, ${input.now}, ${input.actorId})
      on conflict (store) do update
        set app_id = excluded.app_id,
          rating = excluded.rating,
          rating_count = excluded.rating_count,
          installs_band = excluded.installs_band,
          updated_at = excluded.updated_at,
          updated_by = excluded.updated_by
      returning id, store, app_id, rating, rating_count, installs_band, updated_at, updated_by
    `;

    const stored = row!;
    await this.sql`
      insert into app_store_stat_versions (id, stat_id, rating, rating_count, installs_band, reason, updated_by, created_at)
      values (${input.versionId}, ${stored.id}, ${input.rating}, ${input.ratingCount}, ${input.installsBand}, ${input.reason}, ${input.actorId}, ${input.now})
    `;

    return {
      rating: stored.rating === null ? null : Number(stored.rating),
      ratingCount: stored.rating_count,
      installsBand: stored.installs_band,
      appId: stored.app_id,
      updatedAt: stored.updated_at,
      updatedBy: stored.updated_by
    };
  }
}

type TrafficTotalsRow = { view_count: number; unique_visitors: number };
type TrafficDayRowSql = { local_date: Date | string; view_count: number; unique_visitors: number };
type TrafficPathRowSql = { path_bucket: string; view_count: number; unique_visitors: number };
type AppStoreRow = {
  id: string;
  store: string;
  app_id: string | null;
  rating: string | number | null;
  rating_count: number | null;
  installs_band: string | null;
  updated_at: Date;
  updated_by: string | null;
};
type AppStoreVersionRow = {
  id: string;
  rating: string | number | null;
  rating_count: number | null;
  installs_band: string | null;
  reason: string;
  updated_by: string;
  created_at: Date;
};

/** `date` columns come back as a `Date` in some drivers and a string in others. */
function formatLocalDate(value: Date | string): string {
  if (typeof value === "string") {
    return value.slice(0, 10);
  }
  return value.toISOString().slice(0, 10);
}
