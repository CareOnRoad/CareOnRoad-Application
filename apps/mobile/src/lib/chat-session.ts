/**
 * Lưu phiên chat bền vững trên thiết bị.
 *
 * Backend chatbot dùng cơ chế "owner credential": mỗi session có một token
 * ẩn danh, gửi qua header `X-Chatbot-Session-Token`. React Native `fetch`
 * KHÔNG lưu cookie jar → ta phải tự quản lý token này.
 *
 * Vì vậy phiên gồm 2 phần và phải lưu cả hai:
 *  - `sessionId` — định danh session ở backend.
 *  - `ownerToken` — bằng chứng sở hữu session.
 *
 * Dữ liệu hỏng → coi như chưa có phiên (tạo mới).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

export interface StoredChatSession {
  sessionId: string;
  ownerToken: string;
}

/** Storage key cho phiên chat của rider. */
export const CHAT_SESSION_STORAGE_KEY = '@careonroad/rider/chat_session';

/** Đọc phiên chat đã lưu, hoặc `null` nếu chưa có / dữ liệu hỏng. */
export async function loadChatSession(): Promise<StoredChatSession | null> {
  try {
    const raw = await AsyncStorage.getItem(CHAT_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const sessionId = (parsed as { sessionId?: unknown }).sessionId;
    const ownerToken = (parsed as { ownerToken?: unknown }).ownerToken;
    if (
      typeof sessionId !== 'string' ||
      sessionId.length === 0 ||
      typeof ownerToken !== 'string' ||
      ownerToken.length === 0
    ) {
      return null;
    }
    return { sessionId, ownerToken };
  } catch {
    return null;
  }
}

/** Ghi phiên chat xuống bộ nhớ cục bộ. Lỗi ghi bị nuốt. */
export async function saveChatSession(session: StoredChatSession): Promise<void> {
  try {
    await AsyncStorage.setItem(
      CHAT_SESSION_STORAGE_KEY,
      JSON.stringify({
        sessionId: session.sessionId,
        ownerToken: session.ownerToken,
      }),
    );
  } catch {
    // Bỏ qua — phiên vẫn dùng được trong session hiện tại.
  }
}

/** Xoá phiên chat đã lưu (dùng khi người dùng bấm "Xoá lịch sử"). */
export async function clearChatSession(): Promise<void> {
  try {
    await AsyncStorage.removeItem(CHAT_SESSION_STORAGE_KEY);
  } catch {
    // Bỏ qua.
  }
}
