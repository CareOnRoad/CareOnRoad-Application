/**
 * Lưu lịch sử chat AI của rider trên thiết bị.
 *
 * Chat dùng backend chatbot (`/api/chatbot/**`) nên lịch sử KHÔNG nằm trên
 * server theo mặc định. Để mở lại tab "Chat với AI" còn nhớ cuộc trò chuyện,
 * ta lưu log vào AsyncStorage.
 *
 * Ràng buộc:
 *  - Chỉ lưu metadata + nội dung text (không có ảnh/byte nào).
 *  - Giới hạn `MAX_MESSAGES` tin gần nhất để không phình storage.
 *  - Lỗi AsyncStorage KHÔNG được làm hỏng chat → mọi lỗi bị nuốt.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

import type { DiagnosisCardView } from '@/lib/chat-diagnosis';

export type ChatRole = 'user' | 'ai';

export interface ChatMessage {
  id: string;
  role: ChatRole;
  text: string;
  createdAt: string;
  /**
   * Chẩn đoán có cấu trúc (nếu tin này là kết quả AI).
   *
   * Giữ lại để mở lại lịch sử vẫn hiển thị card đầy đủ (rủi ro, giá,
   * hành động) thay vì chỉ text thuần.
   */
  diagnosis?: DiagnosisCardView;
}

/** Storage key cho lịch sử chat của rider. */
export const CHAT_HISTORY_STORAGE_KEY = '@careonroad/rider/chat_history';

/** Số tin tối đa được giữ lại (bỏ tin cũ nhất). */
export const MAX_MESSAGES = 60;

/**
 * Đọc lịch sử chat đã lưu.
 *
 * Trả `[]` nếu chưa có, dữ liệu hỏng, hoặc AsyncStorage lỗi.
 */
export async function loadChatHistory(): Promise<ChatMessage[]> {
  try {
    const raw = await AsyncStorage.getItem(CHAT_HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is ChatMessage =>
          !!item &&
          typeof item === 'object' &&
          typeof (item as ChatMessage).id === 'string' &&
          typeof (item as ChatMessage).text === 'string' &&
          ((item as ChatMessage).role === 'user' || (item as ChatMessage).role === 'ai'),
      )
      .map((item) => ({
        id: item.id,
        role: item.role,
        text: item.text,
        createdAt:
          typeof item.createdAt === 'string'
            ? item.createdAt
            : new Date().toISOString(),
        ...(item.diagnosis && typeof item.diagnosis === 'object'
          ? { diagnosis: item.diagnosis }
          : {}),
      }));
  } catch {
    // JSON hỏng / AsyncStorage lỗi → coi như chưa có lịch sử.
    return [];
  }
}

/**
 * Ghi đè lịch sử chat (đã giới hạn `MAX_MESSAGES`).
 *
 * Lỗi ghi bị nuốt — chat vẫn hoạt động trong session hiện tại.
 */
export async function saveChatHistory(messages: ChatMessage[]): Promise<void> {
  try {
    const trimmed = messages.slice(-MAX_MESSAGES);
    await AsyncStorage.setItem(CHAT_HISTORY_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Bỏ qua — không chặn luồng chat.
  }
}

/** Xoá toàn bộ lịch sử chat đã lưu. */
export async function clearChatHistory(): Promise<void> {
  try {
    await AsyncStorage.removeItem(CHAT_HISTORY_STORAGE_KEY);
  } catch {
    // Bỏ qua.
  }
}

/**
 * Cắt chuỗi dài cho vừa bong bóng chat.
 *
 * Engine mock trả về nhiều đoạn (nguyên nhân + xử lý + giá) nên bong bóng
 * rất dài → giới hạn để UI không bị một khối chữ khổng lồ.
 */
export function truncateForBubble(text: string, max = 600): string {
  const trimmed = text.trim();
  if (trimmed.length <= max) return trimmed;
  return `${trimmed.slice(0, max).trimEnd()}…`;
}
