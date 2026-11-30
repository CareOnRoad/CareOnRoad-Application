import assert from "node:assert/strict";
import { mock, test } from "node:test";

/**
 * Lưu phiên chat bền vững (AsyncStorage).
 *
 * Phiên chat phải sống sót qua các lần mở app, nên `sessionId` + `ownerToken`
 * được lưu cục bộ. Dữ liệu hỏng → coi như chưa có.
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
  CHAT_SESSION_STORAGE_KEY,
  clearChatSession,
  loadChatSession,
  saveChatSession,
} = await import("@/lib/chat-session");

test("chưa lưu gì thì trả null", async () => {
  store.clear();
  assert.equal(await loadChatSession(), null);
});

test("lưu rồi đọc lại được giữ nguyên sessionId và ownerToken", async () => {
  store.clear();
  await saveChatSession({ sessionId: "sess-1", ownerToken: "owner-1" });
  const loaded = await loadChatSession();
  assert.equal(loaded?.sessionId, "sess-1");
  assert.equal(loaded?.ownerToken, "owner-1");
});

test("dữ liệu hỏng trả null thay vì throw", async () => {
  store.clear();
  store.set(CHAT_SESSION_STORAGE_KEY, "{khong-phai-json");
  assert.equal(await loadChatSession(), null);
});

test("bản ghi thiếu field bị loại, trả null", async () => {
  store.clear();
  store.set(CHAT_SESSION_STORAGE_KEY, JSON.stringify({ sessionId: "sess-1" }));
  assert.equal(await loadChatSession(), null);
});

test("xoá phiên làm key biến mất", async () => {
  store.clear();
  await saveChatSession({ sessionId: "sess-1", ownerToken: "owner-1" });
  assert.ok(store.get(CHAT_SESSION_STORAGE_KEY));
  await clearChatSession();
  assert.equal(store.get(CHAT_SESSION_STORAGE_KEY), undefined);
  assert.equal(await loadChatSession(), null);
});
