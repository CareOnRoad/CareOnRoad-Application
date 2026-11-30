import { describe, expect, it } from "vitest";

import { createNotificationProvider } from "../notification-provider.factory";
import type {
  NotificationProvider,
  NotificationProviderOutcome
} from "../notification-provider";

describe("NotificationProvider contract", () => {
  it("supports typed fake outcomes without provider network calls", async () => {
    const outcome: NotificationProviderOutcome = {
      kind: "temporary_failure",
      errorCode: "FAKE_UNAVAILABLE"
    };
    const fake: NotificationProvider = { send: async () => outcome };
    await expect(
      fake.send({
        provider: "fcm",
        credential: "test-device-token",
        title: "Title",
        body: "Body",
        data: {},
        deliveryId: "delivery-1"
      })
    ).resolves.toEqual(outcome);
  });

  it("routes the expo provider to the Expo Push adapter", async () => {
    // Base URL cục bộ không lắp nghe: fetch thất bại ngay, không ra ngoài mạng.
    const provider = createNotificationProvider({
      EXPO_PUSH_BASE_URL: "http://127.0.0.1:1",
      EXPO_PUSH_ACCESS_TOKEN: "token"
    });

    const outcome = await provider.send({
      provider: "expo",
      credential: "ExponentPushToken[abcdefghij0123456789]",
      title: "Title",
      body: "Body",
      data: {},
      deliveryId: "delivery-1"
    });

    // Không gọi mạng thật: outcome phải là lỗi mạng/thử lại, không phải "success".
    expect(outcome.kind).not.toBe("success");
    expect(outcome).toMatchObject({ errorCode: "EXPO_UNAVAILABLE" });
  });

  it("rejects an unsupported provider without reporting success", async () => {
    const provider = createNotificationProvider({});

    await expect(
      provider.send({
        provider: "apns",
        credential: "device-token",
        title: "Title",
        body: "Body",
        data: {},
        deliveryId: "delivery-1"
      })
    ).resolves.toEqual({
      kind: "permanent_failure",
      errorCode: "PUSH_PROVIDER_UNSUPPORTED"
    });
  });

  it("fails closed when no push provider is configured", async () => {
    const provider = createNotificationProvider({});

    await expect(
      provider.send({
        provider: "expo",
        credential: "ExponentPushToken[abcdefghij0123456789]",
        title: "Title",
        body: "Body",
        data: {},
        deliveryId: "delivery-1"
      })
    ).resolves.toEqual({
      kind: "temporary_failure",
      errorCode: "EXPO_PROVIDER_NOT_CONFIGURED"
    });
  });
});
