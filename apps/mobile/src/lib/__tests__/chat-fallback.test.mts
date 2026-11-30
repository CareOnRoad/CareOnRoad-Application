import assert from "node:assert/strict";
import { mock, test } from "node:test";

/**
 * Quyết định fallback cục bộ khi AI server không dùng được.
 *
 * Ranh giới quan trọng: lỗi hạn mức (429) KHÔNG được fallback — user cần
 * biết họ đã dùng hết lượt, không phải app hỏng.
 */
mock.module("@react-native-async-storage/async-storage", {
  defaultExport: {
    getItem: async () => null,
    setItem: async () => undefined,
    removeItem: async () => undefined,
  },
});

const { ApiError } = await import("@/lib/api");
const { localFallbackAnswer, shouldUseLocalFallback } = await import(
  "@/lib/chat-fallback"
);

test("lỗi mạng thì dùng fallback cục bộ", () => {
  const error = new ApiError(0, "NETWORK_ERROR", "Không thể kết nối");
  assert.equal(shouldUseLocalFallback(error), true);
});

test("lỗi 5xx thì dùng fallback cục bộ", () => {
  const error = new ApiError(503, "INTERNAL_ERROR", "Hệ thống đang bận");
  assert.equal(shouldUseLocalFallback(error), true);
});

test("lỗi 429 thì KHÔNG fallback", () => {
  const error = new ApiError(429, "RATE_LIMITED", "Bạn đã hỏi quá nhiều.");
  assert.equal(shouldUseLocalFallback(error), false);
});

test("lỗi hết hạn mức phiên/ngày thì KHÔNG fallback", () => {
  const sessionLimit = new ApiError(
    429,
    "CONFLICT",
    "Hết lượt",
    { reason: "AI_SESSION_LIMIT_EXCEEDED" },
  );
  assert.equal(shouldUseLocalFallback(sessionLimit), false);
  const dailyLimit = new ApiError(
    429,
    "CONFLICT",
    "Hết lượt",
    { reason: "AI_DAILY_LIMIT_EXCEEDED" },
  );
  assert.equal(shouldUseLocalFallback(dailyLimit), false);
});

test("lỗi 4xx khác (sai input) thì KHÔNG fallback", () => {
  const error = new ApiError(400, "INVALID_INPUT", "Câu hỏi quá dài");
  assert.equal(shouldUseLocalFallback(error), false);
});

test("lỗi không xác định thì KHÔNG fallback", () => {
  assert.equal(shouldUseLocalFallback(new Error("boom")), false);
});

test("fallback cục bộ trả về câu trả lời tiếng Việt có nội dung", () => {
  const answer = localFallbackAnswer("xe không nổ");
  assert.ok(answer.length > 0);
  assert.ok(answer.includes("tham khảo"));
});
