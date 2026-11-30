import { randomUUID } from "node:crypto";
import { z } from "zod";

import type { VerifiedSupabaseIdentity } from "@/features/auth/auth.types";
import { isPushEligible, pushAudienceForRoles } from "@/features/notifications/notification-eligibility";
import { persistNotification } from "@/features/notifications/notification.service";
import type { JsonObject } from "@/server/repositories/contracts/idempotency.repository";
import type { UnitOfWork } from "@/server/repositories/contracts/unit-of-work";

import { loadActiveAdminActor } from "./admin.authorization";
import { prepareAdminCommand, recordAdminAction } from "./admin-command";
import { AdminRouteError } from "./admin-route-helpers";

const THROTTLE_WINDOW_MS = 60_000;

const testNotificationSchema = z
  .object({
    user_id: z.string().uuid(),
    title: z.string().trim().min(1).max(200),
    body: z.string().trim().min(1).max(1000),
    reason: z.string().trim().min(1).max(200),
    data: z.record(z.unknown()).optional()
  })
  .strict();

export type AdminTestNotificationInput = {
  user_id: string;
  title: string;
  body: string;
  reason: string;
  data?: JsonObject;
};

export type AdminTestNotificationResult = {
  notification_id: string;
  status: "pending";
  eligible: boolean;
};

/**
 * Gửi một thông báo thử nghiệm tới một người dùng cụ thể.
 *
 * Mục đích: chứng minh đường gửi thật (backend → provider → thiết bị) mà
 * không cần sinh sự kiện nghiệp vụ thật. Nhờ vậy khi smoke test trên thiết bị
 * thật fail, ta biết chính xác lỗi nằm ở backend hay ở ứng dụng.
 *
 * Ràng buộc:
 *  - Chỉ admin được gọi.
 *  - Bắt buộc `X-Idempotency-Key` và `reason`.
 *  - Tối đa 1 thông báo test cho mỗi người dùng mỗi 60 giây.
 *  - `title`/`body` KHÔNG được ghi vào audit/outbox (chỉ `notification_id`,
 *    `user_id` và `reason`).
 */
export class AdminTestNotificationService {
  constructor(
    private readonly unitOfWork: UnitOfWork,
    private readonly options: { now?: () => Date; createId?: () => string } = {}
  ) {}

  async create(
    identity: VerifiedSupabaseIdentity,
    input: unknown,
    key: string
  ): Promise<AdminTestNotificationResult> {
    const parsed = testNotificationSchema.safeParse(input);
    if (!parsed.success) {
      throw new AdminRouteError(
        "INVALID_INPUT",
        "Test notification payload is invalid.",
        400
      );
    }
    const body = parsed.data;
    const now = this.options.now?.() ?? new Date();
    const createId = this.options.createId ?? randomUUID;

    return this.unitOfWork.execute(async (repositories) => {
      const actor = await loadActiveAdminActor(identity, repositories.users);

      const target = await repositories.users.findActorById(body.user_id);
      if (!target || target.status !== "active") {
        throw new AdminRouteError(
          "NOT_FOUND",
          "The target user was not found.",
          404
        );
      }

      const scope = `admin.test_notification:${body.user_id}`;
      const replay = await prepareAdminCommand(
        repositories,
        actor.id,
        scope,
        key,
        body,
        now,
        createId
      );
      if (replay) return replay as unknown as AdminTestNotificationResult;

      await this.assertNotThrottled(repositories, body.user_id, now);

      const audience = pushAudienceForRoles(target.roles);
      const eligible = isPushEligible("system.test", audience);

      const created = await persistNotification(
        repositories,
        {
          userId: body.user_id,
          type: "system.test",
          title: body.title,
          body: body.body,
          ...(body.data ? { data: body.data } : {}),
          dedupeKey: `admin.test_notification:${createId()}`,
          actorId: actor.id,
          actorRole: "admin"
        },
        now,
        createId
      );

      await recordAdminAction(repositories, {
        actorId: actor.id,
        action: "admin.test_notification.created",
        entityType: "notification",
        entityId: created.notification.id,
        reason: body.reason,
        now,
        createId,
        metadata: {
          resource_id: created.notification.id,
          target_user_id: body.user_id
        }
      });

      const response: AdminTestNotificationResult = {
        notification_id: created.notification.id,
        status: "pending",
        eligible
      };
      await repositories.idempotency.complete({
        actorId: actor.id,
        scope,
        idempotencyKey: key,
        responseStatus: 202,
        responseBody: response as unknown as JsonObject,
        resourceType: "notification",
        resourceId: created.notification.id,
        completedAt: now
      });
      return response;
    });
  }

  /**
   * Chặn spam: tối đa 1 thông báo test cho mỗi người dùng mỗi 60 giây.
   * Dựa trên notification đã tạo gần nhất của loại `system.test`.
   */
  private async assertNotThrottled(
    repositories: Parameters<Parameters<UnitOfWork["execute"]>[0]>[0],
    userId: string,
    now: Date
  ) {
    const recent = await repositories.notifications.listAdmin({
      limit: 20,
      userId
    });
    const windowStart = now.getTime() - THROTTLE_WINDOW_MS;
    const hasRecentTest = recent.some(
      (notification) =>
        notification.type === "system.test" &&
        notification.createdAt.getTime() >= windowStart
    );
    if (hasRecentTest) {
      throw new AdminRouteError(
        "RATE_LIMITED",
        "A test notification was already sent to this user recently.",
        429
      );
    }
  }
}
