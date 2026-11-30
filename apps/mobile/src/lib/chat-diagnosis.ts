/**
 * View-model cho chẩn đoán AI trong màn "Chat với AI".
 *
 * Backend trả `DiagnosisResult` có cấu trúc (xem
 * `apps/api/src/features/chatbot/post-validation.ts`). UI không được hiển thị
 * raw JSON hay markdown dài — mọi hàm ở đây đều là hàm thuần, trả về model
 * đã chuẩn hoá để component render.
 */
import { formatVND } from '@/lib/format';
import type { ChatDiagnosis, ChatHypothesis, RiskLevel } from '@/lib/chatbot-service';

export type RiskTone = 'safe' | 'caution' | 'danger';

export interface RiskView {
  level: RiskLevel;
  /** Nhãn tiếng Việt. */
  label: string;
  tone: RiskTone;
  /** Gợi ý hành động ngắn gọn về việc có nên chạy tiếp không. */
  rideAdvice: string;
}

export interface HypothesisView {
  rank: number;
  componentLabel: string;
  cause: string;
  confidencePercent: number;
  costLabel: string | null;
}

export interface DiagnosisCardView {
  /** Câu trả lời ngắn (1–3 câu) từ AI. */
  shortAnswer: string;
  risk: RiskView;
  hypotheses: HypothesisView[];
  /** Nhãn khoảng chi phí ước tính, `null` khi không có dữ liệu giá. */
  costLabel: string | null;
  actions: string[];
  followupQuestions: string[];
  /** Có phải kết quả từ engine dự phòng cục bộ của backend không. */
  fallbackUsed: boolean;
  /** Văn bản ASR nếu người dùng gửi bằng giọng nói. */
  transcribedText: string | null;
}

/** Nhãn tiếng Việt cho component hợp đồng. */
const COMPONENT_LABELS: Record<string, string> = {
  BATTERY: 'Ắc quy / hệ điện',
  SPARK_PLUG: 'Bugi',
  AIR_FILTER: 'Lọc gió',
  FUEL_SYSTEM: 'Hệ thống nhiên liệu',
  BRAKE: 'Hệ thống phanh',
  TIRE: 'Lốp / vỏ xe',
  ENGINE_NOISE: 'Tiếng kêu động cơ',
  CVT: 'Sên / bộ truyền động',
  ENGINE_OIL: 'Dầu máy / quá nhiệt',
  RAIN_WATER: 'Nước / mưa',
  SMOKE: 'Khói',
  STEERING: 'Tay lái',
  FUEL_LEAK: 'Rò rỉ nhiên liệu',
  UNKNOWN: 'Chưa xác định',
};

const RISK_LABELS: Record<RiskLevel, string> = {
  low: 'Rủi ro thấp',
  medium: 'Rủi ro trung bình',
  high: 'Rủi ro cao',
  critical: 'Rủi ro nghiêm trọng',
};

const RISK_TONES: Record<RiskLevel, RiskTone> = {
  low: 'safe',
  medium: 'caution',
  high: 'danger',
  critical: 'danger',
};

/**
 * Chuẩn hoá chẩn đoán từ backend thành model cho UI.
 *
 * Mọi trường thiếu / sai kiểu → giá trị mặc định an toàn, KHÔNG throw.
 * Backend đã validate, nhưng app có thể nhận payload từ cache cũ.
 */
export function buildDiagnosisCard(
  diagnosis: ChatDiagnosis | null | undefined,
): DiagnosisCardView {
  if (!diagnosis) {
    return {
      shortAnswer: '',
      risk: {
        level: 'low',
        label: RISK_LABELS.low,
        tone: 'safe',
        rideAdvice: '',
      },
      hypotheses: [],
      costLabel: null,
      actions: [],
      followupQuestions: [],
      fallbackUsed: false,
      transcribedText: null,
    };
  }

  const level = normalizeRiskLevel(diagnosis.risk_level);
  const total = diagnosis.estimated_total;

  return {
    shortAnswer: safeText(diagnosis.short_answer),
    risk: {
      level,
      label: RISK_LABELS[level],
      tone: RISK_TONES[level],
      rideAdvice: diagnosis.can_continue_riding
        ? 'Có thể chạy tiếp, nhưng nên xử lý sớm.'
        : 'Nên dừng xe và gọi hỗ trợ, không chạy tiếp.',
    },
    hypotheses: (diagnosis.top_hypotheses ?? []).map(toHypothesisView),
    costLabel: buildCostLabel(total?.min, total?.max),
    actions: (diagnosis.recommended_next_actions ?? [])
      .map((action) => safeText(action?.label))
      .filter((label) => label.length > 0)
      .slice(0, 3),
    followupQuestions: (diagnosis.followup_questions ?? [])
      .map((question) => safeText(question))
      .filter((question) => question.length > 0)
      .slice(0, 2),
    fallbackUsed: diagnosis.fallback_used === true,
    transcribedText: diagnosis.transcribed_text
      ? safeText(diagnosis.transcribed_text)
      : null,
  };
}

/**
 * Dựng text thuần cho bong bóng chat (khi không render card chi tiết).
 *
 * Dùng cho fallback cục bộ và cho lịch sử chat được lưu cục bộ.
 */
export function formatDiagnosisText(diagnosis: ChatDiagnosis): string {
  const card = buildDiagnosisCard(diagnosis);
  const lines: string[] = [];
  if (card.shortAnswer) lines.push(card.shortAnswer);
  if (card.risk.rideAdvice) lines.push(card.risk.rideAdvice);
  for (const hypothesis of card.hypotheses) {
    const cost = hypothesis.costLabel ? ` — khoảng ${hypothesis.costLabel}` : '';
    lines.push(`• ${hypothesis.componentLabel}: ${hypothesis.cause}${cost}`);
  }
  if (card.costLabel) lines.push(`Chi phí sửa chữa ước tính: ${card.costLabel}.`);
  for (const action of card.actions) lines.push(`→ ${action}`);
  return lines.join('\n\n');
}

function toHypothesisView(hypothesis: ChatHypothesis): HypothesisView {
  const min = safeNumber(hypothesis?.estimated_cost_min);
  const max = safeNumber(hypothesis?.estimated_cost_max);
  return {
    rank: safeNumber(hypothesis?.rank) || 1,
    componentLabel:
      COMPONENT_LABELS[String(hypothesis?.component_code ?? '').toUpperCase()] ??
      'Nguyên nhân',
    cause: safeText(hypothesis?.cause),
    confidencePercent: Math.round(clamp01(safeNumber(hypothesis?.confidence) ?? 0) * 100),
    costLabel:
      min !== null && max !== null && max > 0
        ? `${formatVND(min)} – ${formatVND(max)}`
        : null,
  };
}

function buildCostLabel(
  min: number | undefined,
  max: number | undefined,
): string | null {
  const safeMin = safeNumber(min);
  const safeMax = safeNumber(max);
  if (safeMax === null || safeMax <= 0) return null;
  if (safeMin === null || safeMin <= 0) return `tối đa ${formatVND(safeMax)}`;
  return `${formatVND(safeMin)} – ${formatVND(safeMax)}`;
}

function normalizeRiskLevel(value: unknown): RiskLevel {
  if (
    value === 'low' ||
    value === 'medium' ||
    value === 'high' ||
    value === 'critical'
  ) {
    return value;
  }
  return 'medium';
}

function safeText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function safeNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}
