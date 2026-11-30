/**
 * Dự phòng cục bộ khi chatbot backend không dùng được.
 *
 * Ranh giới quan trọng — chỉ fallback khi lỗi là "hạ tầng":
 *  - mất mạng / timeout / 5xx → dùng engine rule-based cục bộ.
 *
 * KHÔNG fallback khi:
 *  - 429 / hết hạn mức → người dùng cần biết họ đã dùng hết lượt, không
 *    phải app hỏng. Che mất lỗi này sẽ khiến user mở app lại liên tục.
 *  - 4xx khác (sai input) → lỗi do người dùng, không phải hệ thống.
 */
import { ApiError } from '@/lib/api';
import { diagnose } from '@/lib/mock-ai';

/** Mã lỗi backend dùng khi hết hạn mức chatbot. */
const QUOTA_REASONS = [
  'AI_SESSION_LIMIT_EXCEEDED',
  'AI_DAILY_LIMIT_EXCEEDED',
];

/** Có nên dùng câu trả lời dự phòng cục bộ cho lỗi này không? */
export function shouldUseLocalFallback(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false;

  // Hết hạn mức → báo rõ, không che.
  if (error.status === 429) return false;
  const reason = readReason(error.details);
  if (reason && QUOTA_REASONS.includes(reason)) return false;

  // Lỗi do người dùng nhập → không che.
  if (error.status >= 400 && error.status < 500) return false;

  // Mạng / timeout (status 0) hoặc lỗi máy chủ (5xx) → fallback.
  return error.status === 0 || error.status >= 500;
}

/**
 * Câu trả lời dự phòng cục bộ, có ghi chú "chỉ mang tính tham khảo" để người
 * dùng không tưởng đây là kết quả AI thật.
 */
export function localFallbackAnswer(text: string): string {
  const body = diagnose(text);
  return `⚡ Tạm thời dùng chế độ offline:\n\n${body}\n\n(Kết quả dự phòng theo quy tắc, chỉ mang tính tham khảo.)`;
}

function readReason(details: unknown): string | null {
  if (!details || typeof details !== 'object') return null;
  const reason = (details as { reason?: unknown }).reason;
  return typeof reason === 'string' ? reason : null;
}
