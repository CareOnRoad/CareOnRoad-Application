/**
 * Service gọi chatbot API của backend.
 *
 * Backend (`apps/api/src/features/chatbot/api-routes.ts`):
 *  - POST /api/chatbot/sessions                        → tạo session ẩn danh
 *  - POST /api/chatbot/sessions/{id}/messages          → gửi tin nhắn text
 *  - POST /api/chatbot/sessions/{id}/transcriptions    → chuyển giọng nói (WAV)
 *  - POST /api/chatbot/sessions/{id}/claim             → gắn session vào tài khoản
 *  - GET  /api/chatbot/sessions/{id}/diagnosis         → chẩn đoán gần nhất
 *
 * Mọi request (trừ `createChatSession`) gửi header `X-Chatbot-Session-Token`
 * với `ownerToken` — backend dùng header này thay cookie (React Native
 * `fetch` không có cookie jar).
 */
import { ApiError, apiRequest } from '@/lib/api';
import type { StoredChatSession } from '@/lib/chat-session';

export type ChatSession = StoredChatSession;

/** Giới hạn độ dài câu hỏi — khớp với backend (`maxMessageChars`). */
export const MAX_CHAT_MESSAGE_CHARS = 500;

export type RiskLevel = 'low' | 'medium' | 'high' | 'critical';

export interface ChatHypothesis {
  rank: 1 | 2;
  component_code: string;
  cause: string;
  symptoms: string;
  consequences: string;
  confidence: number;
  estimated_cost_min: number;
  estimated_cost_max: number;
}

export interface ChatDiagnosis {
  short_answer: string;
  overall_confidence: number;
  risk_level: RiskLevel;
  can_continue_riding: boolean;
  top_hypotheses: ChatHypothesis[];
  estimated_total: { currency: 'VND'; min: number; max: number };
  recommended_next_actions: { type: string; label: string }[];
  followup_questions: string[];
  fallback_used: boolean;
  transcribed_text?: string;
}

const SESSION_TOKEN_HEADER = 'X-Chatbot-Session-Token';

/**
 * Tạo phiên chat ẩn danh.
 *
 * Backend trả owner token qua cookie `Set-Cookie` (HttpOnly) — client phải
 * đọc cookie đó để lưu lại, vì React Native không tự quản lý cookie.
 */
export async function createChatSession(): Promise<ChatSession> {
  let ownerToken: string | null = null;

  const response = await apiRequest<{ session_id?: string }>(
    '/api/chatbot/sessions',
    {
      method: 'POST',
      body: {},
      skipAuth: true,
      onResponse: (raw) => {
        ownerToken = readOwnerTokenFromSetCookie(raw);
      },
    },
  );

  const sessionId = response?.session_id;
  if (!sessionId) {
    throw new ApiError(
      0,
      'INTERNAL_ERROR',
      'Không tạo được phiên chat. Vui lòng thử lại.',
    );
  }

  if (!ownerToken) {
    throw new ApiError(
      0,
      'INTERNAL_ERROR',
      'Không nhận được quyền truy cập phiên chat. Vui lòng thử lại.',
    );
  }

  return { sessionId, ownerToken };
}

/** Gửi câu hỏi (text) và nhận chẩn đoán có cấu trúc. */
export async function sendChatMessage(
  session: ChatSession,
  text: string,
): Promise<ChatDiagnosis> {
  const contentText = text.trim().slice(0, MAX_CHAT_MESSAGE_CHARS);
  return apiRequest<ChatDiagnosis>(
    `/api/chatbot/sessions/${encodeURIComponent(session.sessionId)}/messages`,
    {
      method: 'POST',
      body: { input_mode: 'text', content_text: contentText },
      headers: { [SESSION_TOKEN_HEADER]: session.ownerToken },
    },
  );
}

/**
 * Chuyển giọng nói (file WAV local) thành văn bản.
 *
 * Audio chỉ đi tới backend (ASR nội bộ) — không gửi tới nhà cung cấp AI.
 */
export async function transcribeVoice(
  session: ChatSession,
  wavUri: string,
): Promise<{ transcribed_text: string }> {
  const form = new FormData();
  form.append('audio_file', {
    uri: wavUri,
    type: 'audio/wav',
    name: 'voice.wav',
  } as unknown as Blob);

  return apiRequest<{ transcribed_text: string }>(
    `/api/chatbot/sessions/${encodeURIComponent(session.sessionId)}/transcriptions`,
    {
      method: 'POST',
      body: form,
      headers: { [SESSION_TOKEN_HEADER]: session.ownerToken },
      // FormData tự đặt Content-Type (multipart boundary) → không set thủ công.
      skipContentType: true,
    },
  );
}

/**
 * Gắn phiên chat ẩn danh vào tài khoản đang đăng nhập.
 *
 * Yêu cầu `Authorization` (đã gắn sẵn bởi `apiRequest`) + owner token.
 */
export async function claimChatSession(session: ChatSession): Promise<boolean> {
  try {
    await apiRequest<{ claimed?: boolean }>(
      `/api/chatbot/sessions/${encodeURIComponent(session.sessionId)}/claim`,
      {
        method: 'POST',
        body: {},
        headers: { [SESSION_TOKEN_HEADER]: session.ownerToken },
      },
    );
    return true;
  } catch {
    // Claim là thao tác "nice to have" — thất bại không được chặn luồng app.
    return false;
  }
}

/** Lấy chẩn đoán gần nhất của phiên (khôi phục khi mở app lại). */
export async function fetchLatestDiagnosis(
  session: ChatSession,
): Promise<ChatDiagnosis | null> {
  try {
    const response = await apiRequest<{ diagnosis?: ChatDiagnosis }>(
      `/api/chatbot/sessions/${encodeURIComponent(session.sessionId)}/diagnosis`,
      {
        method: 'GET',
        headers: { [SESSION_TOKEN_HEADER]: session.ownerToken },
      },
    );
    return response?.diagnosis ?? null;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

/**
 * Đọc owner token từ header `Set-Cookie` của response tạo session.
 *
 * Backend dùng cookie `careonroad_chat_owner=<token>` (HttpOnly). React
 * Native đọc được header `set-cookie` nhưng không có cookie jar, nên ta tự
 * trích token ra.
 */
export function readOwnerTokenFromSetCookie(response: Response): string | null {
  const raw = response.headers?.get?.('set-cookie');
  if (!raw) return null;
  for (const part of raw.split(/,(?=[^;]+=)/)) {
    const [pair] = part.split(';');
    const index = pair.indexOf('=');
    if (index <= 0) continue;
    const name = pair.slice(0, index).trim();
    if (name !== 'careonroad_chat_owner') continue;
    return decodeURIComponent(pair.slice(index + 1).trim());
  }
  return null;
}
