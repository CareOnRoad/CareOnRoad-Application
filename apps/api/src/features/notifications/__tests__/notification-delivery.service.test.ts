import { Buffer } from "node:buffer";

import { describe, expect, it, vi } from "vitest";

import { createPushTokenCipher } from "@/features/auth/push-token.crypto";
import type { UserRole } from "@careonroad/api-contract/enums";
import type { DeviceDeliveryCredential } from "@/server/repositories/contracts/device-delivery-credential.repository";
import type { Notification } from "@/server/repositories/contracts/notification.repository";
import { InMemoryUnitOfWork } from "@/server/repositories/testing/in-memory-unit-of-work";

import { NotificationDeliveryService } from "../notification-delivery.service";
import type {
  NotificationProviderInput,
  NotificationProviderOutcome
} from "../notification-provider";

const now = new Date("2026-08-23T04:00:00.000Z");
const userId = "11111111-1111-4111-8111-111111111111";
const notificationId = "22222222-2222-4222-8222-222222222222";
const encryptionKey = Buffer.alloc(32, 7).toString("base64");
const cipher = createPushTokenCipher(encryptionKey);

describe("NotificationDeliveryService", () => {
  it("does not send an in-flight receipt concurrently and preserves a terminal success", async () => {
    const uow = createUnitOfWork([credential("credential-a", "device-a", "token-a")]);
    let release!: () => void;
    let started!: () => void;
    const sending = new Promise<void>((resolve) => { started = resolve; });
    const paused = new Promise<void>((resolve) => { release = resolve; });
    const send = vi.fn(async () => { started(); await paused; return { kind: "success" as const }; });
    const service = new NotificationDeliveryService(uow, { send }, cipher, { now: () => now });
    const first = service.deliver(notificationId);
    await sending;
    await expect(service.deliver(notificationId)).rejects.toMatchObject({ errorCode: "PUSH_DELIVERY_RETRYABLE" });
    expect(send).toHaveBeenCalledTimes(1);
    release(); await first;
    await expect(uow.execute(({ notificationDeliveries }) => notificationDeliveries.recordOutcome({
      id: uow.snapshot().notificationDeliveryReceipts[0]!.id, status: "retryable_failed", attemptedAt: now
    }))).rejects.toThrow("NOTIFICATION_DELIVERY_LEASE_LOST");
    expect(uow.snapshot().notificationDeliveryReceipts[0]?.status).toBe("sent");
  });

  it("fences stale receipt owners after expiry and carries provider retry time across service retries", async () => {
    const uow = createUnitOfWork([credential("credential-a", "device-a", "token-a")]);
    const retryAfter = new Date(now.getTime() + 120_000);
    let time = now;
    const send = vi.fn(async () => ({ kind: "throttled" as const, errorCode: "FCM_THROTTLED", retryAfter }));
    const service = new NotificationDeliveryService(uow, { send }, cipher, { now: () => time });
    await expect(service.deliver(notificationId)).rejects.toMatchObject({ retryAfter });
    await expect(service.deliver(notificationId)).rejects.toMatchObject({ retryAfter });
    expect(send).toHaveBeenCalledTimes(1);
    const receipt = uow.snapshot().notificationDeliveryReceipts[0]!;
    time = retryAfter;
    await uow.execute(({ notificationDeliveries }) => notificationDeliveries.claim({ id: receipt.id, token: "old", now: time,
      leaseUntil: new Date(time.getTime() + 1000) }));
    time = new Date(time.getTime() + 1001);
    await uow.execute(({ notificationDeliveries }) => notificationDeliveries.claim({ id: receipt.id, token: "new", now: time,
      leaseUntil: new Date(time.getTime() + 1000) }));
    await expect(uow.execute(({ notificationDeliveries }) => notificationDeliveries.recordOutcome({
      id: receipt.id, leaseToken: "old", status: "sent", attemptedAt: time
    }))).rejects.toThrow("NOTIFICATION_DELIVERY_LEASE_LOST");
  });

  it("keeps inbox-only delivery working without eagerly loading encryption configuration", async () => {
    const getCipher = vi.fn(() => { throw new Error("not configured"); });
    const service = new NotificationDeliveryService(createUnitOfWork([]), { send: vi.fn() }, getCipher);
    expect(await service.deliver(notificationId)).toEqual({ status: "failed", errorCode: "NO_ACTIVE_DEVICE" });
    expect(getCipher).not.toHaveBeenCalled();
  });

  it("delivers all active devices once and skips terminal receipts on replay", async () => {
    const unitOfWork = createUnitOfWork([credential("credential-a", "device-a", "token-a"), credential("credential-b", "device-b", "token-b")]);
    const send = vi.fn(async (input: NotificationProviderInput) => {
      expect(input.provider).toBe("fcm");
      return { kind: "success" as const, providerMessageId: "message-id" };
    });
    const service = new NotificationDeliveryService(unitOfWork, { send }, cipher, {
      now: () => now,
      createId: sequenceIds()
    });

    await expect(service.deliver(notificationId)).resolves.toEqual({ status: "sent" });
    await expect(service.deliver(notificationId)).resolves.toEqual({ status: "sent" });
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls.map(([input]) => input.credential).sort()).toEqual(["token-a", "token-b"]);
    expect(unitOfWork.snapshot().notificationDeliveryReceipts).toHaveLength(2);
  });

  it("returns a terminal failed result when the user has no active device", async () => {
    const service = new NotificationDeliveryService(
      createUnitOfWork([]),
      { send: vi.fn() },
      cipher,
      { now: () => now }
    );
    await expect(service.deliver(notificationId)).resolves.toEqual({
      status: "failed",
      errorCode: "NO_ACTIVE_DEVICE"
    });
  });

  it("preserves mixed terminal outcomes, disables only the invalid version, and retries unresolved devices", async () => {
    const unitOfWork = createUnitOfWork([
      credential("credential-a", "device-a", "token-success"),
      credential("credential-b", "device-b", "token-invalid"),
      credential("credential-c", "device-c", "token-retry")
    ]);
    const attempts = new Map<string, number>();
    const send = vi.fn(async ({ credential: token }: { credential: string }) => {
      attempts.set(token, (attempts.get(token) ?? 0) + 1);
      const outcomes: Record<string, NotificationProviderOutcome> = {
        "token-success": { kind: "success", providerMessageId: "message-success" },
        "token-invalid": { kind: "invalid_credential", errorCode: "FCM_UNREGISTERED" },
        "token-retry":
          (attempts.get(token) ?? 0) === 1
            ? { kind: "temporary_failure", errorCode: "FCM_UNAVAILABLE" }
            : { kind: "success", providerMessageId: "message-retry" }
      };
      return outcomes[token]!;
    });
    const service = new NotificationDeliveryService(unitOfWork, { send }, cipher, {
      now: () => now,
      createId: sequenceIds()
    });

    await expect(service.deliver(notificationId)).rejects.toMatchObject({
      errorCode: "FCM_UNAVAILABLE"
    });
    const first = unitOfWork.snapshot();
    expect(first.deviceDeliveryCredentials.find((item) => item.id === "credential-b")).toMatchObject({
      enabled: false,
      disabledReason: "provider_invalid"
    });
    await expect(service.deliver(notificationId)).resolves.toEqual({ status: "sent" });
    expect(attempts).toEqual(
      new Map([
        ["token-success", 1],
        ["token-invalid", 1],
        ["token-retry", 2]
      ])
    );
  });

  it("disables an expo credential with the expo-specific reason", async () => {
    const unitOfWork = createUnitOfWork([
      credential("credential-expo", "device-expo", "token-expo", "expo")
    ]);
    const send = vi.fn(async () => ({
      kind: "invalid_credential" as const,
      errorCode: "EXPO_DEVICE_NOT_REGISTERED"
    }));
    const service = new NotificationDeliveryService(unitOfWork, { send }, cipher, {
      now: () => now,
      createId: sequenceIds()
    });

    await expect(service.deliver(notificationId)).resolves.toEqual({
      status: "failed",
      errorCode: "EXPO_DEVICE_NOT_REGISTERED"
    });
    expect(unitOfWork.snapshot().deviceDeliveryCredentials.find((item) => item.id === "credential-expo"))
      .toMatchObject({
        enabled: false,
        disabledReason: "provider_invalid_expo"
      });
    const receipt = unitOfWork.snapshot().notificationDeliveryReceipts[0]!;
    expect(receipt).toMatchObject({
      provider: "expo",
      status: "invalid",
      lastErrorCode: "EXPO_DEVICE_NOT_REGISTERED"
    });
  });

  it("marks an expo temporary failure as retryable without sending again", async () => {
    const unitOfWork = createUnitOfWork([
      credential("credential-expo", "device-expo", "token-expo", "expo")
    ]);
    const send = vi.fn(async () => ({
      kind: "temporary_failure" as const,
      errorCode: "EXPO_UNAVAILABLE"
    }));
    const service = new NotificationDeliveryService(unitOfWork, { send }, cipher, {
      now: () => now,
      createId: sequenceIds()
    });

    await expect(service.deliver(notificationId)).rejects.toMatchObject({
      errorCode: "EXPO_UNAVAILABLE"
    });
    const receipt = unitOfWork.snapshot().notificationDeliveryReceipts[0]!;
    expect(receipt.status).toBe("retryable_failed");
    expect(receipt.provider).toBe("expo");
  });

  it("does not resend to an expo device after a terminal success", async () => {
    const unitOfWork = createUnitOfWork([
      credential("credential-expo", "device-expo", "token-expo", "expo")
    ]);
    const send = vi.fn(async () => ({
      kind: "success" as const,
      providerMessageId: "expo-message-1"
    }));
    const service = new NotificationDeliveryService(unitOfWork, { send }, cipher, {
      now: () => now,
      createId: sequenceIds()
    });

    await expect(service.deliver(notificationId)).resolves.toEqual({ status: "sent" });
    await expect(service.deliver(notificationId)).resolves.toEqual({ status: "sent" });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("does not send a hidden business notification to a rider", async () => {
    const unitOfWork = createUnitOfWork(
      [credential("credential-a", "device-a", "token-a")],
      "rider",
      "quote.created"
    );
    const send = vi.fn(async () => ({ kind: "success" as const }));
    const service = new NotificationDeliveryService(unitOfWork, { send }, cipher, {
      now: () => now,
      createId: sequenceIds()
    });

    await expect(service.deliver(notificationId)).resolves.toEqual({
      status: "failed",
      errorCode: "PUSH_NOT_ELIGIBLE"
    });
    expect(send).not.toHaveBeenCalled();
    expect(unitOfWork.snapshot().notificationDeliveryReceipts).toHaveLength(0);
  });

  it("still sends a hidden business notification to a mechanic", async () => {
    const unitOfWork = createUnitOfWork(
      [credential("credential-a", "device-a", "token-a")],
      "mechanic",
      "quote.created"
    );
    const send = vi.fn(async () => ({
      kind: "success" as const,
      providerMessageId: "message-1"
    }));
    const service = new NotificationDeliveryService(unitOfWork, { send }, cipher, {
      now: () => now,
      createId: sequenceIds()
    });

    await expect(service.deliver(notificationId)).resolves.toEqual({ status: "sent" });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("sends a visible reminder notification to a rider", async () => {
    const unitOfWork = createUnitOfWork(
      [credential("credential-a", "device-a", "token-a")],
      "rider",
      "maintenance.reminder"
    );
    const send = vi.fn(async () => ({
      kind: "success" as const,
      providerMessageId: "message-1"
    }));
    const service = new NotificationDeliveryService(unitOfWork, { send }, cipher, {
      now: () => now,
      createId: sequenceIds()
    });

    await expect(service.deliver(notificationId)).resolves.toEqual({ status: "sent" });
    expect(send).toHaveBeenCalledTimes(1);
  });
});

function createUnitOfWork(
  credentials: DeviceDeliveryCredential[],
  role: UserRole = "rider",
  notificationType = "assignment_update"
) {
  return new InMemoryUnitOfWork({
    notifications: [notification(notificationType)],
    deviceDeliveryCredentials: credentials,
    users: [
      {
        id: userId,
        status: "active",
        createdAt: now,
        updatedAt: now
      }
    ],
    userRoles: [{ userId, role }]
  });
}

function notification(type = "assignment_update"): Notification {
  return {
    id: notificationId,
    userId,
    type,
    title: "Cập nhật cứu hộ",
    body: "Mở ứng dụng để xem chi tiết.",
    data: { request_id: "request-1" },
    dedupeKey: "business-1",
    status: "pending",
    createdAt: now
  };
}

function credential(
  id: string,
  deviceId: string,
  rawToken: string,
  provider: DeviceDeliveryCredential["provider"] = "fcm"
): DeviceDeliveryCredential {
  const encrypted = cipher.encrypt(rawToken);
  return {
    id,
    deviceId,
    userId,
    provider,
    credentialFingerprint: encrypted.fingerprint,
    credentialCiphertext: encrypted.ciphertext,
    credentialIv: encrypted.iv,
    credentialTag: encrypted.authTag,
    encryptionKeyVersion: 1,
    credentialVersion: 1,
    enabled: true,
    lastRegisteredAt: now,
    createdAt: now,
    updatedAt: now
  };
}

function sequenceIds() {
  let value = 0;
  return () => `00000000-0000-4000-8000-${String(++value).padStart(12, "0")}`;
}
