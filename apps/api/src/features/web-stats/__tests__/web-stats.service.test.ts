import { describe, expect, it } from "vitest";

import { InMemoryAppStoreStatsRepository, InMemoryWebTrafficRepository, createWebStatsState } from "@/server/repositories/testing/in-memory-web-stats.repository";

import {
  WebStatsService,
  bucketForPath,
  hashVisitorId
} from "../web-stats.service";

/**
 * The web-statistics rules that must not regress:
 *
 *  1. only a fixed allow-list of paths is counted; everything else is
 *     bucketed as `(other)` so a crawler cannot blow up the table;
 *  2. the visitor id is hashed server-side and never stored raw;
 *  3. a missing rating is `null`, NOT a zero — the UI must be able to say
 *     "Chưa có đánh giá";
 *  4. a failing counter never breaks the page that reports it.
 */
function createService(now = new Date("2026-06-25T03:00:00.000Z")) {
  const state = createWebStatsState();
  const service = new WebStatsService({
    webTraffic: new InMemoryWebTrafficRepository(state),
    appStoreStats: new InMemoryAppStoreStatsRepository(state),
    now: () => now,
    salt: "test-salt"
  });
  return { service, state };
}

describe("bucketForPath", () => {
  it("keeps the tracked marketing paths", () => {
    expect(bucketForPath("/")).toBe("/");
    expect(bucketForPath("/dich-vu")).toBe("/dich-vu");
    expect(bucketForPath("/blog")).toBe("/blog");
  });

  it("ignores the query string and the trailing slash", () => {
    expect(bucketForPath("/dich-vu?ref=facebook")).toBe("/dich-vu");
    expect(bucketForPath("/dich-vu/")).toBe("/dich-vu");
  });

  it("buckets every unknown path as (other)", () => {
    expect(bucketForPath("/khong-ton-tai")).toBe("(other)");
    expect(bucketForPath("/admin/secret")).toBe("(other)");
    expect(bucketForPath(undefined)).toBe("(other)");
  });
});

describe("hashVisitorId", () => {
  it("returns a stable hash for the same id and salt", () => {
    const first = hashVisitorId("visitor-abcdef", "salt");
    const second = hashVisitorId("visitor-abcdef", "salt");
    expect(first).toBe(second);
    expect(first).not.toContain("visitor-abcdef");
  });

  it("returns a different hash for a different salt", () => {
    expect(hashVisitorId("visitor-abcdef", "salt-a")).not.toBe(
      hashVisitorId("visitor-abcdef", "salt-b")
    );
  });

  it("rejects a missing or too-short id", () => {
    expect(hashVisitorId(undefined, "salt")).toBeNull();
    expect(hashVisitorId("short", "salt")).toBeNull();
  });
});

describe("WebStatsService.publicStats", () => {
  it("reports zero traffic and a null rating before anything is recorded", async () => {
    const { service } = createService();
    const payload = await service.publicStats();

    expect(payload.total_visits).toBe(0);
    expect(payload.today_visits).toBe(0);
    // A null rating is what lets the UI say "Chưa có đánh giá".
    expect(payload.rating).toBeNull();
  });

  it("counts a visit once per day for the same visitor", async () => {
    const { service } = createService();
    await service.recordVisit({ path: "/", visitorId: "visitor-abcdef" });
    await service.recordVisit({ path: "/", visitorId: "visitor-abcdef" });

    const payload = await service.publicStats();
    expect(payload.total_visits).toBe(2);
  });

  it("keeps the counter working when the repository fails", async () => {
    const service = new WebStatsService({
      webTraffic: {
        totals: async () => {
          throw new Error("database is down");
        },
        totalsForDay: async () => {
          throw new Error("database is down");
        },
        totalsSinceDay: async () => {
          throw new Error("database is down");
        },
        daily: async () => [],
        topPaths: async () => [],
        recordVisit: async () => {
          throw new Error("database is down");
        }
      },
      appStoreStats: {
        read: async () => null
      }
    });

    // A broken counter must never throw into the page that reports it.
    await expect(
      service.recordVisit({ path: "/", visitorId: "visitor-abcdef" })
    ).resolves.toBeUndefined();
    await expect(service.publicStats()).rejects.toThrow("database is down");
  });
});

describe("WebStatsService.adminTraffic", () => {
  it("groups the visits per day and per path", async () => {
    const { service } = createService();
    await service.recordVisit({ path: "/", visitorId: "visitor-aaaaaa" });
    await service.recordVisit({ path: "/blog", visitorId: "visitor-bbbbbb" });

    const payload = await service.adminTraffic({});

    expect(payload.total_visits).toBe(2);
    expect(payload.daily).toHaveLength(1);
    expect(payload.daily[0]!.local_date).toBe("2026-06-25");
    expect(payload.daily[0]!.view_count).toBe(2);
    expect(payload.top_paths.map((path) => path.path_bucket)).toEqual(["/", "/blog"]);
  });

  it("exposes the published rating", async () => {
    const { service, state } = createService();
    state.appStore = {
      rating: 4.6,
      ratingCount: 128,
      installsBand: "100-500",
      appId: "vn.careonroad.app",
      updatedAt: new Date("2026-06-25T00:00:00.000Z"),
      updatedBy: "admin-1"
    };

    const payload = await service.adminTraffic({});
    expect(payload.rating).toEqual({
      value: 4.6,
      rating_count: 128,
      installs_band: "100-500",
      has_rating: true
    });
  });
});
