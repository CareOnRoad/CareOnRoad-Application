import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";

import { InMemoryUnitOfWork } from "@/server/repositories/testing/in-memory-unit-of-work";
import { AdminTestNotificationService } from "../admin-test-notification.service";
import { createAdminTestNotificationRouteHandlers } from "../admin-test-notification.route-handlers";

const now = new Date("2026-11-27T00:00:00.000Z");
const admin = randomUUID();
const rider = randomUUID();
const identity = (subject: string) => ({
  subject,
  issuer: "test",
  audience: ["authenticated"]
});

function createUnitOfWork(options: { riderStatus?: "active" | "suspended" } = {}) {
  return new InMemoryUnitOfWork({
    users: [
      { id: admin, status: "active", createdAt: now, updatedAt: now },
      {
        id: rider,
        status: options.riderStatus ?? "active",
        createdAt: now,
        updatedAt: now
      }
    ],
    userRoles: [
      { userId: admin, role: "admin" },
      { userId: rider, role: "rider" }
    ]
  });
}

const validInput = {
  user_id: rider,
  title: "Kiểm tra thông báo",
  body: "Đây là thông báo thử nghiệm.",
  reason: "smoke-test push on device"
};

describe("AdminTestNotificationService", () => {
  it("creates a pending notification with an outbox event for the worker", async () => {
    const uow = createUnitOfWork();
    const service = new AdminTestNotificationService(uow, { now: () => now });

    const result = await service.create(identity(admin), validInput, "test-notification-key-1");

    expect(result).toMatchObject({
      notification_id: expect.any(String),
      status: "pending",
      eligible: true
    });

    const state = uow.snapshot();
    expect(state.notifications).toHaveLength(1);
    expect(state.notifications[0]).toMatchObject({
      userId: rider,
      title: "Kiểm tra thông báo",
      body: "Đây là thông báo thử nghiệm.",
      status: "pending"
    });
    expect(
      state.outboxEvents.some(
        (event) =>
          event.topic === "notification.created" &&
          event.aggregateId === result.notification_id
      )
    ).toBe(true);
  });

  it("records an admin audit action with the reason but not the message body", async () => {
    const uow = createUnitOfWork();
    const service = new AdminTestNotificationService(uow, { now: () => now });

    await service.create(identity(admin), validInput, "test-notification-key-2");

    const audit = uow.snapshot().auditLogs.find(
      (row) => row.action === "admin.test_notification.created"
    );
    expect(audit).toBeDefined();
    expect(audit?.adminReason).toBe("smoke-test push on device");
    const serialized = JSON.stringify(audit);
    expect(serialized).not.toContain("Đây là thông báo thử nghiệm.");
    expect(serialized).not.toContain("Kiểm tra thông báo");
  });

  it("rejects a non-admin actor", async () => {
    const uow = createUnitOfWork();
    const service = new AdminTestNotificationService(uow, { now: () => now });

    await expect(
      service.create(identity(rider), validInput, "test-notification-key-3")
    ).rejects.toMatchObject({ status: 403 });
  });

  it("rejects an unknown target user", async () => {
    const uow = createUnitOfWork();
    const service = new AdminTestNotificationService(uow, { now: () => now });

    await expect(
      service.create(
        identity(admin),
        { ...validInput, user_id: randomUUID() },
        "test-notification-key-4"
      )
    ).rejects.toMatchObject({ status: 404 });
  });

  it("rejects an inactive target user", async () => {
    const uow = createUnitOfWork({ riderStatus: "suspended" });
    const service = new AdminTestNotificationService(uow, { now: () => now });

    await expect(
      service.create(identity(admin), validInput, "test-notification-key-5")
    ).rejects.toMatchObject({ status: 404 });
  });

  it("rejects a missing reason", async () => {
    const uow = createUnitOfWork();
    const service = new AdminTestNotificationService(uow, { now: () => now });

    await expect(
      service.create(
        identity(admin),
        { ...validInput, reason: undefined } as never,
        "test-notification-key-6"
      )
    ).rejects.toMatchObject({ status: 400 });
  });

  it("replays the same idempotency key without creating a second notification", async () => {
    const uow = createUnitOfWork();
    const service = new AdminTestNotificationService(uow, { now: () => now });

    const first = await service.create(identity(admin), validInput, "test-notification-key-7");
    const second = await service.create(identity(admin), validInput, "test-notification-key-7");

    expect(second).toEqual(first);
    expect(uow.snapshot().notifications).toHaveLength(1);
  });

  it("throttles repeated test notifications to the same user", async () => {
    const uow = createUnitOfWork();
    const service = new AdminTestNotificationService(uow, { now: () => now });

    await service.create(identity(admin), validInput, "test-notification-key-8");
    await expect(
      service.create(
        identity(admin),
        { ...validInput, title: "Kiểm tra lần 2" },
        "test-notification-key-9"
      )
    ).rejects.toMatchObject({ status: 429 });
  });

  it("rejects a malformed payload", async () => {
    const uow = createUnitOfWork();
    const service = new AdminTestNotificationService(uow, { now: () => now });

    await expect(
      service.create(
        identity(admin),
        { ...validInput, user_id: "not-a-uuid" },
        "test-notification-key-10"
      )
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      service.create(
        identity(admin),
        { ...validInput, title: "" },
        "test-notification-key-11"
      )
    ).rejects.toMatchObject({ status: 400 });
  });

  it("returns 202 with the created notification id over HTTP", async () => {
    const uow = createUnitOfWork();
    const handlers = createAdminTestNotificationRouteHandlers({
      authenticate: async () => identity(admin),
      service: new AdminTestNotificationService(uow, { now: () => now })
    });

    const response = await handlers.create(
      new Request("https://api.test/api/v1/admin/test-notifications", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-idempotency-key": "route-notification-key-1"
        },
        body: JSON.stringify(validInput)
      })
    );

    expect(response.status).toBe(202);
    const payload = (await response.json()) as { notification_id: string };
    expect(payload.notification_id).toEqual(expect.any(String));
    expect(uow.snapshot().notifications).toHaveLength(1);
  });

  it("rejects a request without an idempotency key over HTTP", async () => {
    const uow = createUnitOfWork();
    const handlers = createAdminTestNotificationRouteHandlers({
      authenticate: async () => identity(admin),
      service: new AdminTestNotificationService(uow, { now: () => now })
    });

    const response = await handlers.create(
      new Request("https://api.test/api/v1/admin/test-notifications", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(validInput)
      })
    );

    expect(response.status).toBe(400);
    expect(uow.snapshot().notifications).toHaveLength(0);
  });

  it("rejects a non-admin actor over HTTP", async () => {
    const uow = createUnitOfWork();
    const handlers = createAdminTestNotificationRouteHandlers({
      authenticate: async () => identity(rider),
      service: new AdminTestNotificationService(uow, { now: () => now })
    });

    const response = await handlers.create(
      new Request("https://api.test/api/v1/admin/test-notifications", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-idempotency-key": "route-notification-key-2"
        },
        body: JSON.stringify(validInput)
      })
    );

    expect(response.status).toBe(403);
    expect(uow.snapshot().notifications).toHaveLength(0);
  });
});
