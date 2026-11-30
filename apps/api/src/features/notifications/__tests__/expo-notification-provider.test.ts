import { describe, expect, it, vi } from "vitest";

import {
  ExpoNotificationProvider,
  createExpoNotificationProvider
} from "../expo-notification-provider";

const validToken = "ExponentPushToken[abcdefghij0123456789]";

function providerWith(
  fetchMock: ReturnType<typeof vi.fn<typeof fetch>>,
  configuration: Partial<ConstructorParameters<typeof ExpoNotificationProvider>[0]> = {}
) {
  return new ExpoNotificationProvider(
    {
      accessToken: "expo-access-token",
      baseUrl: "https://exp.host",
      timeoutMs: 50,
      ...configuration
    },
    { fetch: fetchMock }
  );
}

const baseInput = {
  provider: "expo" as const,
  credential: validToken,
  title: "Đến lịch bảo dưỡng xe",
  body: "Đến lúc bảo dưỡng xe Honda Wave của bạn.",
  data: { notification_id: "notification-1", reminder_id: "reminder-1" },
  deliveryId: "delivery-1"
};

describe("ExpoNotificationProvider", () => {
  it("sends a sanitized Expo push request and reports the provider message id", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json([{ status: "ok", id: "expo-message-1" }]));

    const provider = providerWith(fetchMock);

    await expect(provider.send(baseInput)).resolves.toEqual({
      kind: "success",
      providerMessageId: "expo-message-1"
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toContain("/--/api/v2/push/send");
    expect(init?.method).toBe("POST");
    const headers = init?.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer expo-access-token");
    expect(headers["Content-Type"]).toBe("application/json");
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    expect(body.to).toBe(validToken);
    expect(body.title).toBe("Đến lịch bảo dưỡng xe");
    expect(body.body).toBe("Đến lúc bảo dưỡng xe Honda Wave của bạn.");
    expect(body.data).toMatchObject({ notification_id: "notification-1" });
  });

  it("omits the authorization header when no access token is configured", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json([{ status: "ok", id: "expo-message-2" }]));

    const provider = providerWith(fetchMock, { accessToken: undefined });

    await expect(provider.send(baseInput)).resolves.toMatchObject({ kind: "success" });
    const headers = fetchMock.mock.calls[0]![1]?.headers as Record<string, string>;
    expect(headers.Authorization).toBeUndefined();
  });

  it("classifies DeviceNotRegistered as an invalid credential", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      Response.json([
        {
          status: "error",
          id: "expo-message-3",
          message: "ExpoPushReceiptNotAvailable",
          details: { error: "DeviceNotRegistered" }
        }
      ])
    );

    const provider = providerWith(fetchMock);

    await expect(provider.send(baseInput)).resolves.toEqual({
      kind: "invalid_credential",
      errorCode: "EXPO_DEVICE_NOT_REGISTERED"
    });
  });

  it("classifies MessageRateExceeded as throttled", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      Response.json([
        {
          status: "error",
          id: "expo-message-4",
          details: { error: "MessageRateExceeded" }
        }
      ])
    );

    const provider = providerWith(fetchMock);

    await expect(provider.send(baseInput)).resolves.toEqual({
      kind: "throttled",
      errorCode: "EXPO_RATE_EXCEEDED"
    });
  });

  it("classifies MessageTooBig as a permanent failure", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      Response.json([
        { status: "error", id: "expo-message-5", details: { error: "MessageTooBig" } }
      ])
    );

    const provider = providerWith(fetchMock);

    await expect(provider.send(baseInput)).resolves.toEqual({
      kind: "permanent_failure",
      errorCode: "EXPO_MESSAGE_TOO_BIG"
    });
  });

  it("classifies an unknown provider rejection as a permanent failure", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      Response.json([
        {
          status: "error",
          id: "expo-message-6",
          details: { error: "InvalidCredentials" }
        }
      ])
    );

    const provider = providerWith(fetchMock);

    await expect(provider.send(baseInput)).resolves.toEqual({
      kind: "permanent_failure",
      errorCode: "EXPO_INVALID_CREDENTIALS"
    });
  });

  it.each([
    [429, "EXPO_THROTTLED", "throttled"],
    [408, "EXPO_TIMEOUT", "timeout"],
    [500, "EXPO_UNAVAILABLE", "temporary_failure"],
    [503, "EXPO_UNAVAILABLE", "temporary_failure"],
    [400, "EXPO_REJECTED", "permanent_failure"]
  ] as const)("classifies HTTP %s as %s", async (status, errorCode, kind) => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ errors: ["raw provider text"] }, { status }));

    const provider = providerWith(fetchMock);

    const result = await provider.send(baseInput);

    expect(result.kind).toBe(kind);
    expect(result).toMatchObject({ errorCode });
    expect(JSON.stringify(result)).not.toMatch(/raw provider text/i);
  });

  it("classifies a network error as a temporary failure", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new Error("socket hang up with secret device token"));

    const provider = providerWith(fetchMock);

    const result = await provider.send(baseInput);

    expect(result).toEqual({ kind: "temporary_failure", errorCode: "EXPO_UNAVAILABLE" });
    expect(JSON.stringify(result)).not.toMatch(/secret device token/i);
  });

  it("classifies an aborted request as a timeout", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (_url, init) => {
      await new Promise((resolve) => setTimeout(resolve, 500));
      if (init?.signal?.aborted) {
        throw new DOMException("Aborted", "AbortError");
      }
      return Response.json([{ status: "ok", id: "late" }]);
    });

    const provider = providerWith(fetchMock, { timeoutMs: 10 });

    await expect(provider.send(baseInput)).resolves.toEqual({
      kind: "timeout",
      errorCode: "EXPO_TIMEOUT"
    });
  });

  it("rejects a provider other than expo", async () => {
    const fetchMock = vi.fn<typeof fetch>();

    const provider = providerWith(fetchMock);

    await expect(
      provider.send({ ...baseInput, provider: "fcm" })
    ).resolves.toEqual({
      kind: "permanent_failure",
      errorCode: "PUSH_PROVIDER_UNSUPPORTED"
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects a malformed expo token before calling the provider", async () => {
    const fetchMock = vi.fn<typeof fetch>();

    const provider = providerWith(fetchMock);

    await expect(
      provider.send({ ...baseInput, credential: "not-an-expo-token" })
    ).resolves.toEqual({
      kind: "permanent_failure",
      errorCode: "EXPO_INVALID_TOKEN_FORMAT"
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("never leaks the raw token into the outcome", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json(
          [{ status: "error", id: "expo-message-7", details: { error: "DeviceNotRegistered" } }],
          { status: 200 }
        )
      );

    const provider = providerWith(fetchMock);

    const result = await provider.send(baseInput);

    expect(JSON.stringify(result)).not.toContain(validToken);
  });

  it("fails closed with a sanitized outcome when the provider is not configured", async () => {
    const provider = createExpoNotificationProvider({});

    await expect(provider.send(baseInput)).resolves.toEqual({
      kind: "temporary_failure",
      errorCode: "EXPO_PROVIDER_NOT_CONFIGURED"
    });
  });
});
