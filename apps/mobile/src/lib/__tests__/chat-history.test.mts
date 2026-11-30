import assert from "node:assert/strict";
import { mock, test } from "node:test";

/**
 * Lịch sử chat lưu cục bộ (AsyncStorage) — chống mất dữ liệu khi app bị kill
 * giữa chừng, và chống lưu rác quá nhiều.
 *
 * `@react-native-async-storage/async-storage` không chạy được ngoài React
 * Native (import native module) → mock bằng bản in-memory.
 *
 * `mock.module` phải chạy TRƯỚC khi module được import, nên import
 * `@/lib/chat-history` bằng dynamic `import()` (static import sẽ bị hoist lên
 * trước `mock.module`).
 */
const store = new Map<string, string>();

mock.module("@react-native-async-storage/async-storage", {
  defaultExport: {
    getItem: async (key: string) => store.get(key) ?? null,
    setItem: async (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: async (key: string) => {
      store.delete(key);
    },
  },
});

const {
  CHAT_HISTORY_STORAGE_KEY,
  MAX_MESSAGES,
  clearChatHistory,
  loadChatHistory,
  saveChatHistory,
  truncateForBubble,
} = await import("@/lib/chat-history");

type ChatMessage = {
  id: string;
  role: "user" | "ai";
  text: string;
  createdAt: string;
};

function message(partial: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: "m1",
    role: "user",
    text: "Xe không khởi động được",
    createdAt: "2026-01-01T00:00:00.000Z",
    ...partial,
  };
}

test("lịch sử chat rỗng khi chưa lưu gì", async () => {
  store.clear();
  const loaded = await loadChatHistory();
  assert.deepEqual(loaded, []);
});

test("lưu rồi đọc lại được giữ nguyên nội dung", async () => {
  store.clear();
  const msgs = [
    message({ id: "a", role: "user", text: "Hỏi 1" }),
    message({ id: "b", role: "ai", text: "Trả lời 1" }),
  ];
  await saveChatHistory(msgs);
  const loaded = await loadChatHistory();
  assert.equal(loaded.length, 2);
  assert.equal(loaded[0].text, "Hỏi 1");
  assert.equal(loaded[1].role, "ai");
});

test("lịch sử bị cắt còn tối đa MAX_MESSAGES tin mới nhất", async () => {
  store.clear();
  const many = Array.from({ length: MAX_MESSAGES + 20 }, (_, i) =>
    message({ id: `m${i}`, text: `tin ${i}` }),
  );
  await saveChatHistory(many);
  const loaded = await loadChatHistory();
  assert.equal(loaded.length, MAX_MESSAGES);
  // Giữ tin mới nhất, bỏ tin cũ nhất.
  assert.equal(loaded[loaded.length - 1].text, `tin ${MAX_MESSAGES + 19}`);
  assert.equal(loaded[0].text, "tin 20");
});

test("JSON hỏng → trả về mảng rỗng, không throw", async () => {
  store.clear();
  store.set(CHAT_HISTORY_STORAGE_KEY, "{khong-phai-json");
  const loaded = await loadChatHistory();
  assert.deepEqual(loaded, []);
});

test("bản ghi thiếu field hoặc sai role → bị loại khỏi kết quả", async () => {
  store.clear();
  store.set(
    CHAT_HISTORY_STORAGE_KEY,
    JSON.stringify([
      { id: "ok", role: "ai", text: "hợp lệ", createdAt: "2026-01-01T00:00:00.000Z" },
      { id: "no-role", text: "thiếu role" },
      { role: "ai", text: "thiếu id" },
      { id: "x", role: "system", text: "role lạ" },
    ]),
  );
  const loaded = await loadChatHistory();
  assert.equal(loaded.length, 1);
  assert.equal(loaded[0].id, "ok");
});

test("xoá lịch sử chat làm key biến mất", async () => {
  store.clear();
  await saveChatHistory([message()]);
  assert.ok(store.get(CHAT_HISTORY_STORAGE_KEY));
  await clearChatHistory();
  assert.equal(store.get(CHAT_HISTORY_STORAGE_KEY), undefined);
  assert.deepEqual(await loadChatHistory(), []);
});

test("truncateForBubble giữ nguyên chuỗi ngắn", () => {
  assert.equal(truncateForBubble("  ngắn  "), "ngắn");
});

test("truncateForBubble cắt chuỗi dài và thêm dấu …", () => {
  const long = "a".repeat(700);
  const out = truncateForBubble(long, 600);
  assert.equal(out.length, 601);
  assert.ok(out.endsWith("…"));
});
