import { NextResponse } from "next/server";
import { z } from "zod";

import {
  publicTrafficPingSchema,
  type AdminAppStoreStatsMutation,
  type AdminAppStoreStatsResponse
} from "@careonroad/api-contract/web-stats";

import { randomUUID } from "node:crypto";

import type { VerifiedSupabaseIdentity } from "@/features/auth/auth.types";
import { loadActiveAdminActor } from "@/features/admin/admin.authorization";
import { AdminRouteError } from "@/features/admin/admin-route-helpers";
import { prepareAdminCommand, recordAdminAction } from "@/features/admin/admin-command";
import { sanitizeAdminReason } from "@/features/admin/admin-redaction";
import { databaseJsonError, jsonError, type ApiErrorCode } from "@/lib/api-error";
import { authenticateSupabaseRequest } from "@/server/auth/request-actor";
import { DatabaseError } from "@/server/db/database-errors";
import { getPostgresClient } from "@/server/db/postgres-client";
import { PostgresUnitOfWork } from "@/server/repositories/postgres/postgres-unit-of-work";
import type { UnitOfWork } from "@/server/repositories/contracts/unit-of-work";

import {
  WebStatsService,
  type AdminTrafficPayload,
  type PublicStatsPayload
} from "./web-stats.service";

/**
 * The route handlers for the web statistics.
 *
 * Three routes, three audiences:
 *
 *  - `GET /api/v1/public/stats` — the PUBLIC landing-page payload. No
 *    session, aggregate numbers only.
 *  - `POST /api/v1/public/traffic` — the visit counter. No session, but it
 *    is rate limited by the shared in-memory limiter so a single client
 *    cannot inflate the counter.
 *  - `GET /api/v1/admin/traffic` — the ADMIN breakdown. Admin session
 *    required.
 *  - `POST /api/v1/admin/traffic/app-store` — the admin command that
 *    publishes the Google Play rating. Idempotency key + reason required,
 *    exactly like every other admin mutation.
 */

export type WebStatsRouteDependencies = {
  authenticate(request: Request): Promise<VerifiedSupabaseIdentity>;
  unitOfWork: UnitOfWork;
  now?: () => Date;
  salt?: string;
  /** The shared rate limiter; the counter route consumes one slot per ping. */
  allowPing(): boolean;
};

export function createWebStatsRouteHandlers(dependencies: WebStatsRouteDependencies) {
  const service = new WebStatsService({
    webTraffic: {
      totals: (site) =>
        dependencies.unitOfWork.execute((repositories) =>
          repositories.webTraffic.totals(site)
        ),
      totalsForDay: (site, localDate) =>
        dependencies.unitOfWork.execute((repositories) =>
          repositories.webTraffic.totalsForDay(site, localDate)
        ),
      totalsSinceDay: (site, fromLocalDate) =>
        dependencies.unitOfWork.execute((repositories) =>
          repositories.webTraffic.totalsSinceDay(site, fromLocalDate)
        ),
      daily: (site, from, to) =>
        dependencies.unitOfWork.execute((repositories) =>
          repositories.webTraffic.daily(site, from, to)
        ),
      topPaths: (site, from, to, limit) =>
        dependencies.unitOfWork.execute((repositories) =>
          repositories.webTraffic.topPaths(site, from, to, limit)
        ),
      recordVisit: (input) =>
        dependencies.unitOfWork.execute((repositories) =>
          repositories.webTraffic.recordVisit(input)
        )
    },
    appStoreStats: {
      read: () =>
        dependencies.unitOfWork.execute((repositories) =>
          repositories.appStoreStats.read()
        )
    },
    ...(dependencies.now ? { now: dependencies.now } : {}),
    ...(dependencies.salt ? { salt: dependencies.salt } : {})
  });

  return {
    async publicStats(): Promise<NextResponse> {
      try {
        const payload: PublicStatsPayload = await service.publicStats();
        return NextResponse.json(payload, {
          headers: { "cache-control": "public, max-age=60, stale-while-revalidate=300" }
        });
      } catch (error) {
        return routeError(error);
      }
    },

    async recordVisit(request: Request): Promise<NextResponse> {
      // A ping that is refused is still a successful HTTP call for the
      // client: the counter is best-effort and must never break the page.
      if (!dependencies.allowPing()) {
        return NextResponse.json({ recorded: false }, { status: 202 });
      }

      const body = parsePingBody(await readBody(request));
      await service.recordVisit({
        ...(body.path ? { path: body.path } : {}),
        ...(body.visitor_id ? { visitorId: body.visitor_id } : {})
      });
      return NextResponse.json({ recorded: true }, { status: 202 });
    },

    async adminTraffic(request: Request): Promise<NextResponse> {
      try {
        const identity = await dependencies.authenticate(request);
        await dependencies.unitOfWork.execute(async (repositories) => {
          await loadActiveAdminActor(identity, repositories.users);
        });

        const url = new URL(request.url);
        const payload: AdminTrafficPayload = await service.adminTraffic({
          ...(url.searchParams.get("from") ? { from: url.searchParams.get("from")! } : {}),
          ...(url.searchParams.get("to") ? { to: url.searchParams.get("to")! } : {})
        });
        return NextResponse.json(payload, {
          headers: { "cache-control": "private, no-store" }
        });
      } catch (error) {
        return routeError(error);
      }
    },

    async publishAppStoreStats(
      request: Request,
      idempotencyKey: string
    ): Promise<NextResponse> {
      try {
        const identity = await dependencies.authenticate(request);
        const body = parseAppStoreBody(await readBody(request));
        const now = dependencies.now?.() ?? new Date();

        const response = await dependencies.unitOfWork.execute(async (repositories) => {
          const actor = await loadActiveAdminActor(identity, repositories.users);
          const scope = "admin.traffic.app_store";
          const replay = await prepareAdminCommand(
            repositories,
            actor.id,
            scope,
            idempotencyKey,
            body,
            now,
            randomUUID
          );
          if (replay) {
            return replay as AdminAppStoreStatsResponse;
          }

          const id = randomUUID();
          const versionId = randomUUID();

          await repositories.appStoreStats.publish({
            id,
            versionId,
            rating: body.rating,
            ratingCount: body.rating_count,
            installsBand: body.installs_band ?? null,
            appId: body.app_id ?? null,
            actorId: actor.id,
            reason: sanitizeAdminReason(body.reason),
            now
          });

          await recordAdminAction(repositories, {
            actorId: actor.id,
            action: scope,
            entityType: "app_store_stats",
            entityId: id,
            reason: body.reason,
            now,
            createId: randomUUID,
            metadata: {
              rating: body.rating,
              rating_count: body.rating_count,
              installs_band: body.installs_band ?? null
            }
          });

          const current = await repositories.appStoreStats.read();
          const history = await repositories.appStoreStats.history(20);
          const payload: AdminAppStoreStatsResponse = {
            store: "google_play",
            app_id: current?.appId ?? null,
            rating: current?.rating ?? null,
            rating_count: current?.ratingCount ?? null,
            installs_band: current?.installsBand ?? null,
            updated_at: current?.updatedAt?.toISOString() ?? null,
            updated_by: current?.updatedBy ?? null,
            history: history.map((version) => ({
              id: version.id,
              rating: version.rating,
              rating_count: version.ratingCount,
              installs_band: version.installsBand,
              reason: version.reason,
              updated_by: version.updatedBy,
              created_at: version.createdAt.toISOString()
            }))
          };

          await repositories.idempotency.complete({
            actorId: actor.id,
            scope,
            idempotencyKey,
            responseStatus: 200,
            responseBody: payload,
            resourceType: "app_store_stats",
            resourceId: id,
            completedAt: now
          });

          return payload;
        });

        return NextResponse.json(response, {
          headers: { "cache-control": "private, no-store" }
        });
      } catch (error) {
        return routeError(error);
      }
    },

    async readAppStoreStats(request: Request): Promise<NextResponse> {
      try {
        const identity = await dependencies.authenticate(request);
        const payload = await dependencies.unitOfWork.execute(async (repositories) => {
          await loadActiveAdminActor(identity, repositories.users);
          const current = await repositories.appStoreStats.read();
          const history = await repositories.appStoreStats.history(20);
          return {
            store: "google_play",
            app_id: current?.appId ?? null,
            rating: current?.rating ?? null,
            rating_count: current?.ratingCount ?? null,
            installs_band: current?.installsBand ?? null,
            updated_at: current?.updatedAt?.toISOString() ?? null,
            updated_by: current?.updatedBy ?? null,
            history: history.map((version) => ({
              id: version.id,
              rating: version.rating,
              rating_count: version.ratingCount,
              installs_band: version.installsBand,
              reason: version.reason,
              updated_by: version.updatedBy,
              created_at: version.createdAt.toISOString()
            }))
          } satisfies AdminAppStoreStatsResponse;
        });

        return NextResponse.json(payload, {
          headers: { "cache-control": "private, no-store" }
        });
      } catch (error) {
        return routeError(error);
      }
    }
  };
}

export function createDefaultWebStatsRouteHandlers() {
  const unitOfWork = new PostgresUnitOfWork(getPostgresClient());
  const limiter = new Map<string, { count: number; resetAt: number }>();

  return createWebStatsRouteHandlers({
    authenticate: authenticateSupabaseRequest,
    unitOfWork,
    // One ping per client per minute is plenty for a page view and stops a
    // single client from inflating the counter.
    allowPing: () => {
      const now = Date.now();
      const key = "public-traffic";
      const bucket = limiter.get(key);
      if (!bucket || bucket.resetAt <= now) {
        limiter.set(key, { count: 1, resetAt: now + 60_000 });
        return true;
      }
      if (bucket.count >= 30) {
        return false;
      }
      bucket.count += 1;
      return true;
    }
  });
}

function parsePingBody(value: unknown): z.infer<typeof publicTrafficPingSchema> {
  const parsed = publicTrafficPingSchema.safeParse(value ?? {});
  if (!parsed.success) {
    throw new AdminRouteError("INVALID_INPUT", "Traffic ping is invalid.", 400);
  }
  return parsed.data;
}

function parseAppStoreBody(value: unknown): AdminAppStoreStatsMutation {
  const parsed = appStoreMutationSchema.safeParse(value ?? {});
  if (!parsed.success) {
    throw new AdminRouteError(
      "INVALID_INPUT",
      "The app store rating payload is invalid.",
      400
    );
  }
  return parsed.data;
}

const appStoreMutationSchema = z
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

async function readBody(request: Request): Promise<unknown> {
  const text = await request.text();
  if (!text.trim()) {
    return {};
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new AdminRouteError("INVALID_INPUT", "Request body must be valid JSON.", 400);
  }
}

function routeError(error: unknown) {
  if (error instanceof DatabaseError) {
    return databaseJsonError(error);
  }
  if (
    error &&
    typeof error === "object" &&
    "status" in error &&
    "errorCode" in error &&
    "message" in error &&
    typeof error.status === "number" &&
    typeof error.errorCode === "string" &&
    typeof error.message === "string"
  ) {
    return jsonError(error.status, error.errorCode as ApiErrorCode, error.message, {
      details:
        "details" in error && typeof error.details === "object" && error.details !== null
          ? (error.details as Record<string, unknown>)
          : undefined
    });
  }
  return jsonError(500, "INTERNAL_ERROR", "An internal API error occurred.");
}
