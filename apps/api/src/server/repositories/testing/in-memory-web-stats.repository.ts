import type {
  AppStoreRating,
  AppStoreRatingVersion,
  AppStoreStatsRepository,
  TrafficDayRow,
  TrafficPathRow,
  TrafficTotals,
  WebTrafficRepository
} from "../contracts/web-stats.repository";

type DayBucket = {
  viewCount: number;
  uniqueVisitors: number;
  visitors: Set<string>;
};

type TrafficState = {
  buckets: Map<string, DayBucket>;
  appStore: AppStoreRating | null;
  versions: AppStoreRatingVersion[];
};

/**
 * In-memory adapters for the traffic counter and the app-store rating.
 *
 * The visitor uniqueness rule mirrors the PostgreSQL adapter: a visitor is
 * counted once per (site, day, path), so the same visitor twice in a day
 * adds one view but no extra unique visitor.
 */
export class InMemoryWebTrafficRepository implements WebTrafficRepository {
  constructor(private readonly state: TrafficState) {}

  async recordVisit(input: {
    site: string;
    localDate: string;
    pathBucket: string;
    visitorHash: string | null;
    now: Date;
  }): Promise<void> {
    const key = bucketKey(input.site, input.localDate, input.pathBucket);
    const bucket = this.state.buckets.get(key) ?? {
      viewCount: 0,
      uniqueVisitors: 0,
      visitors: new Set<string>()
    };

    bucket.viewCount += 1;
    if (input.visitorHash && !bucket.visitors.has(input.visitorHash)) {
      bucket.visitors.add(input.visitorHash);
      bucket.uniqueVisitors += 1;
    }

    this.state.buckets.set(key, bucket);
  }

  async totals(site: string): Promise<TrafficTotals> {
    return this.sumBuckets((entry) => entry.site === site);
  }

  async totalsForDay(site: string, localDate: string): Promise<TrafficTotals> {
    return this.sumBuckets(
      (entry) => entry.site === site && entry.localDate === localDate
    );
  }

  async totalsSinceDay(site: string, fromLocalDate: string): Promise<TrafficTotals> {
    return this.sumBuckets(
      (entry) => entry.site === site && entry.localDate >= fromLocalDate
    );
  }

  async daily(
    site: string,
    fromLocalDate: string,
    toLocalDate: string
  ): Promise<TrafficDayRow[]> {
    const byDate = new Map<string, TrafficDayRow>();
    for (const entry of this.entries()) {
      if (entry.site !== site) continue;
      if (entry.localDate < fromLocalDate || entry.localDate > toLocalDate) continue;
      const row = byDate.get(entry.localDate) ?? {
        localDate: entry.localDate,
        viewCount: 0,
        uniqueVisitors: 0
      };
      row.viewCount += entry.bucket.viewCount;
      row.uniqueVisitors += entry.bucket.uniqueVisitors;
      byDate.set(entry.localDate, row);
    }
    return [...byDate.values()].sort((a, b) => a.localDate.localeCompare(b.localDate));
  }

  async topPaths(
    site: string,
    fromLocalDate: string,
    toLocalDate: string,
    limit: number
  ): Promise<TrafficPathRow[]> {
    const byPath = new Map<string, TrafficPathRow>();
    for (const entry of this.entries()) {
      if (entry.site !== site) continue;
      if (entry.localDate < fromLocalDate || entry.localDate > toLocalDate) continue;
      const row = byPath.get(entry.pathBucket) ?? {
        pathBucket: entry.pathBucket,
        viewCount: 0,
        uniqueVisitors: 0
      };
      row.viewCount += entry.bucket.viewCount;
      row.uniqueVisitors += entry.bucket.uniqueVisitors;
      byPath.set(entry.pathBucket, row);
    }
    return [...byPath.values()]
      .sort((a, b) => b.viewCount - a.viewCount || a.pathBucket.localeCompare(b.pathBucket))
      .slice(0, limit);
  }

  private *entries() {
    for (const [key, bucket] of this.state.buckets) {
      const [site, localDate, pathBucket] = splitBucketKey(key);
      yield { site, localDate, pathBucket, bucket };
    }
  }

  private sumBuckets(
    predicate: (entry: {
      site: string;
      localDate: string;
      pathBucket: string;
      bucket: DayBucket;
    }) => boolean
  ): TrafficTotals {
    let totalViews = 0;
    let totalUniqueVisitors = 0;
    for (const entry of this.entries()) {
      if (!predicate(entry)) continue;
      totalViews += entry.bucket.viewCount;
      totalUniqueVisitors += entry.bucket.uniqueVisitors;
    }
    return { totalViews, totalUniqueVisitors };
  }
}

export class InMemoryAppStoreStatsRepository implements AppStoreStatsRepository {
  constructor(private readonly state: TrafficState) {}

  async read(): Promise<AppStoreRating | null> {
    return this.state.appStore ? { ...this.state.appStore } : null;
  }

  async history(limit: number): Promise<AppStoreRatingVersion[]> {
    return this.state.versions.slice(0, limit).map((version) => ({ ...version }));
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
    const rating: AppStoreRating = {
      rating: input.rating,
      ratingCount: input.ratingCount,
      installsBand: input.installsBand,
      appId: input.appId,
      updatedAt: input.now,
      updatedBy: input.actorId
    };
    this.state.appStore = rating;
    this.state.versions.unshift({
      id: input.versionId,
      rating: input.rating,
      ratingCount: input.ratingCount,
      installsBand: input.installsBand,
      reason: input.reason,
      updatedBy: input.actorId,
      createdAt: input.now
    });
    return { ...rating };
  }
}

/** Creates the shared mutable state for the two in-memory repositories. */
export function createWebStatsState(): TrafficState {
  return { buckets: new Map<string, DayBucket>(), appStore: null, versions: [] };
}

export type { TrafficState };

function bucketKey(site: string, localDate: string, pathBucket: string): string {
  return JSON.stringify([site, localDate, pathBucket]);
}

function splitBucketKey(key: string): [string, string, string] {
  const [site = "", localDate = "", pathBucket = ""] = JSON.parse(key) as [
    string,
    string,
    string
  ];
  return [site, localDate, pathBucket];
}
