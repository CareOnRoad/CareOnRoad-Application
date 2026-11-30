import type {
  NotificationProvider,
  NotificationProviderInput,
  NotificationProviderOutcome
} from "./notification-provider";

const DEFAULT_BASE_URL = "https://exp.host";
const DEFAULT_TIMEOUT_MS = 8_000;
const EXPO_TOKEN_PATTERN = /^ExponentPushToken\[[A-Za-z0-9_-]{20,}\]$/;

export type ExpoConfiguration = {
  accessToken?: string;
  baseUrl?: string;
  timeoutMs?: number;
};

/**
 * Adapter Expo Push Service.
 *
 * Expo Push nhận token dạng `ExponentPushToken[...]` — khác hoàn toàn với
 * registration token của FCM HTTP v1. Vì vậy credential Expo cần provider
 * riêng thay vì tái sử dụng FCM adapter.
 *
 * Adapter KHÔNG bao giờ ghi log token thô hay nội dung phản hồi của provider.
 */
export class ExpoNotificationProvider implements NotificationProvider {
  constructor(
    private readonly configuration: ExpoConfiguration,
    private readonly dependencies: {
      fetch?: typeof fetch;
    } = {}
  ) {}

  async send(input: NotificationProviderInput): Promise<NotificationProviderOutcome> {
    if (input.provider !== "expo") {
      return { kind: "permanent_failure", errorCode: "PUSH_PROVIDER_UNSUPPORTED" };
    }
    if (!EXPO_TOKEN_PATTERN.test(input.credential)) {
      return { kind: "permanent_failure", errorCode: "EXPO_INVALID_TOKEN_FORMAT" };
    }
    const baseUrl = this.configuration.baseUrl?.trim() || DEFAULT_BASE_URL;
    if (!baseUrl) {
      return { kind: "temporary_failure", errorCode: "EXPO_PROVIDER_NOT_CONFIGURED" };
    }
    try {
      const response = await fetchWithTimeout(
        this.dependencies.fetch ?? fetch,
        `${baseUrl.replace(/\/+$/, "")}/--/api/v2/push/send`,
        {
          method: "POST",
          headers: {
            Accept: "application/json",
            "Content-Type": "application/json",
            ...(this.configuration.accessToken?.trim()
              ? { Authorization: `Bearer ${this.configuration.accessToken.trim()}` }
              : {})
          },
          body: JSON.stringify({
            to: input.credential,
            title: input.title,
            body: input.body,
            data: stringifyData(input.data),
            sound: "default",
            priority: "default"
          })
        },
        this.configuration.timeoutMs ?? DEFAULT_TIMEOUT_MS
      );
      const payload = await safeJson(response);
      if (!response.ok) {
        return classifyExpoHttpFailure(response);
      }
      return classifyExpoReceipt(payload);
    } catch (error) {
      if (error instanceof ProviderTimeoutError || isAbortError(error)) {
        return { kind: "timeout", errorCode: "EXPO_TIMEOUT" };
      }
      return { kind: "temporary_failure", errorCode: "EXPO_UNAVAILABLE" };
    }
  }
}

export function createExpoNotificationProvider(
  environment: Record<string, string | undefined> = process.env
): NotificationProvider {
  const baseUrl = environment.EXPO_PUSH_BASE_URL?.trim();
  const accessToken = environment.EXPO_PUSH_ACCESS_TOKEN?.trim();
  const configuredTimeout = Number(environment.EXPO_PUSH_TIMEOUT_MS);
  if (!baseUrl && !accessToken) {
    return {
      async send() {
        return {
          kind: "temporary_failure",
          errorCode: "EXPO_PROVIDER_NOT_CONFIGURED"
        };
      }
    };
  }
  return new ExpoNotificationProvider({
    ...(accessToken ? { accessToken } : {}),
    ...(baseUrl ? { baseUrl } : {}),
    ...(Number.isFinite(configuredTimeout) && configuredTimeout > 0
      ? { timeoutMs: Math.min(configuredTimeout, 30_000) }
      : {})
  });
}

function classifyExpoReceipt(payload: unknown): NotificationProviderOutcome {
  const receipt = firstReceipt(payload);
  if (!receipt) {
    return { kind: "temporary_failure", errorCode: "EXPO_UNAVAILABLE" };
  }
  if (receipt.status === "ok") {
    const id = readString(receipt, "id");
    return {
      kind: "success",
      ...(id ? { providerMessageId: id.slice(0, 300) } : {})
    };
  }
  const details = readRecord(receipt, "details");
  const detailError = details ? readString(details, "error") : undefined;
  if (detailError === "DeviceNotRegistered") {
    return { kind: "invalid_credential", errorCode: "EXPO_DEVICE_NOT_REGISTERED" };
  }
  if (detailError === "MessageRateExceeded") {
    return { kind: "throttled", errorCode: "EXPO_RATE_EXCEEDED" };
  }
  if (detailError === "MessageTooBig") {
    return { kind: "permanent_failure", errorCode: "EXPO_MESSAGE_TOO_BIG" };
  }
  if (detailError === "InvalidCredentials") {
    return { kind: "permanent_failure", errorCode: "EXPO_INVALID_CREDENTIALS" };
  }
  return { kind: "permanent_failure", errorCode: "EXPO_REJECTED" };
}

function classifyExpoHttpFailure(response: Response): NotificationProviderOutcome {
  if (response.status === 429) {
    return { kind: "throttled", errorCode: "EXPO_THROTTLED" };
  }
  if (response.status === 408) {
    return { kind: "timeout", errorCode: "EXPO_TIMEOUT" };
  }
  if (response.status >= 500) {
    return { kind: "temporary_failure", errorCode: "EXPO_UNAVAILABLE" };
  }
  return { kind: "permanent_failure", errorCode: "EXPO_REJECTED" };
}

function firstReceipt(payload: unknown): Record<string, unknown> | undefined {
  if (Array.isArray(payload)) {
    const first = payload[0];
    return first && typeof first === "object"
      ? (first as Record<string, unknown>)
      : undefined;
  }
  if (payload && typeof payload === "object") {
    const data = (payload as Record<string, unknown>).data;
    if (Array.isArray(data)) {
      const first = data[0];
      return first && typeof first === "object"
        ? (first as Record<string, unknown>)
        : undefined;
    }
  }
  return undefined;
}

function readRecord(
  value: Record<string, unknown>,
  key: string
): Record<string, unknown> | undefined {
  const nested = value[key];
  return nested && typeof nested === "object" && !Array.isArray(nested)
    ? (nested as Record<string, unknown>)
    : undefined;
}

function readString(value: Record<string, unknown>, key: string): string | undefined {
  const nested = value[key];
  return typeof nested === "string" ? nested : undefined;
}

function stringifyData(data: Record<string, unknown>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(data).map(([key, value]) => [
      key,
      typeof value === "string" ? value : JSON.stringify(value)
    ])
  );
}

async function safeJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}

function isAbortError(error: unknown): boolean {
  if (error instanceof Error && error.name === "AbortError") return true;
  return (
    typeof DOMException !== "undefined" &&
    error instanceof DOMException &&
    error.name === "AbortError"
  );
}

async function fetchWithTimeout(
  fetchImplementation: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs: number
) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImplementation(url, { ...init, signal: controller.signal });
  } catch (error) {
    if (controller.signal.aborted || isAbortError(error)) {
      throw new ProviderTimeoutError();
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

class ProviderTimeoutError extends Error {}
