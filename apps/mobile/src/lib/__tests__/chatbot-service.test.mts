import assert from "node:assert/strict";
import { mock, test } from "node:test";

/**
 * Chatbot service — gọi `/api/chatbot/**` thật.
 *
 * `fetch` bị mock để không gọi mạng thật; `apiRequest` trong `@/lib/api` dùng
 * `fetch` global nên mock đủ.
 */
const calls: Array<{
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}> = [];

type FetchOutcome = { status: number; body: unknown; setCookie?: string };

let outcome: FetchOutcome = { status: 200, body: {} };

mock.module("@react-native-async-storage/async-storage", {
  defaultExport: {
    getItem: async () => null,
    setItem: async () => undefined,
    removeItem: async () => undefined,
  },
});

globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  calls.push({
    url: String(input),
    method: init?.method ?? 'GET',
    headers: (init?.headers ?? {}) as Record<string, string>,
    body: init?.body ? JSON.parse(String(init.body)) : undefined,
  });
  const headers = new Headers();
  if (outcome.setCookie) headers.set('set-cookie', outcome.setCookie);
  return {
    ok: outcome.status >= 200 && outcome.status < 300,
    status: outcome.status,
    headers,
    text: async () => JSON.stringify(outcome.body),
    json: async () => outcome.body,
  };
}) as typeof fetch;

const { ApiError } = await import("@/lib/api");
const {
  MAX_CHAT_MESSAGE_CHARS,
  createChatSession,
  claimChatSession,
  fetchLatestDiagnosis,
  sendChatMessage,
} = await import("@/lib/chatbot-service");

const SESSION = { sessionId: "sess-1", ownerToken: "owner-token-123" };

function reset() {
  calls.length = 0;
  outcome = { status: 200, body: {} };
}

const DIAGNOSIS = {
  short_answer: "Có thể là bình ắc quy.",
  overall_confidence: 0.7,
  risk_level: "medium",
  can_continue_riding: true,
  top_hypotheses: [],
  estimated_total: { currency: "VND", min: 100000, max: 200000 },
  recommended_next_actions: [],
  followup_questions: [],
  fallback_used: false,
};

test("tạo session trả về sessionId và ownerToken từ cookie", async () => {
  reset();
  outcome = {
    status: 200,
    body: { session_id: "sess-1" },
    setCookie:
      "careonroad_chat_owner=owner-token-123; Path=/api/chatbot/sessions/sess-1; HttpOnly; SameSite=Lax",
  };

  const session = await createChatSession();
  assert.equal(session.sessionId, "sess-1");
  assert.equal(session.ownerToken, "owner-token-123");
  assert.equal(calls[0]?.method, "POST");
  assert.ok(calls[0]?.url.endsWith("/api/chatbot/sessions"));
});

test("gửi tin nhắn kèm header owner token và body đúng", async () => {
  reset();
  outcome = { status: 200, body: DIAGNOSIS };
  const diagnosis = await sendChatMessage(SESSION, "xe không nổ");
  assert.equal(diagnosis.short_answer, DIAGNOSIS.short_answer);
  const call = calls[0];
  assert.ok(call?.url.endsWith("/api/chatbot/sessions/sess-1/messages"));
  assert.equal(call?.method, "POST");
  assert.equal(call?.headers["X-Chatbot-Session-Token"], "owner-token-123");
  assert.deepEqual(call?.body, {
    input_mode: "text",
    content_text: "xe không nổ",
  });
});

test("tin nhắn dài hơn giới hạn bị cắt còn 500 ký tự", async () => {
  reset();
  outcome = { status: 200, body: DIAGNOSIS };
  const long = "a".repeat(MAX_CHAT_MESSAGE_CHARS + 120);
  await sendChatMessage(SESSION, long);
  const sent = (calls[0]?.body as { content_text: string }).content_text;
  assert.equal(sent.length, MAX_CHAT_MESSAGE_CHARS);
});

test("lỗi 429 ném ApiError với code từ backend", async () => {
  reset();
  outcome = {
    status: 429,
    body: { error_code: "RATE_LIMITED", message: "Bạn đã hỏi quá nhiều." },
  };
  await assert.rejects(
    () => sendChatMessage(SESSION, "xe không nổ"),
    (error: unknown) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.status, 429);
      assert.equal(error.code, "RATE_LIMITED");
      return true;
    },
  );
});

test("claim session gọi đúng endpoint và trả về true", async () => {
  reset();
  outcome = { status: 200, body: { claimed: true } };
  const claimed = await claimChatSession(SESSION);
  assert.equal(claimed, true);
  assert.ok(calls[0]?.url.endsWith("/api/chatbot/sessions/sess-1/claim"));
  assert.equal(calls[0]?.headers["X-Chatbot-Session-Token"], "owner-token-123");
});

test("lấy chẩn đoán gần nhất trả về diagnosis", async () => {
  reset();
  outcome = { status: 200, body: { diagnosis: DIAGNOSIS } };
  const diagnosis = await fetchLatestDiagnosis(SESSION);
  assert.equal(diagnosis?.short_answer, DIAGNOSIS.short_answer);
  assert.ok(calls[0]?.url.endsWith("/api/chatbot/sessions/sess-1/diagnosis"));
});

test("lấy chẩn đoán gần nhất khi chưa có trả về null", async () => {
  reset();
  outcome = { status: 404, body: { error_code: "NOT_FOUND", message: "No diagnosis." } };
  const diagnosis = await fetchLatestDiagnosis(SESSION);
  assert.equal(diagnosis, null);
});
