import assert from "node:assert/strict";
import { test } from "node:test";

/**
 * View-model chẩn đoán AI — bảo đảm UI không bao giờ hiển thị dữ liệu rác
 * (undefined, NaN, số 0 giả) và luôn kèm cảnh báo an toàn.
 */
const { buildDiagnosisCard, formatDiagnosisText } = await import(
  "@/lib/chat-diagnosis"
);

function diagnosis(overrides: Record<string, unknown> = {}) {
  return {
    short_answer: "Nhiều khả năng ắc quy yếu.",
    overall_confidence: 0.72,
    risk_level: "medium",
    can_continue_riding: true,
    top_hypotheses: [
      {
        rank: 1,
        component_code: "BATTERY",
        cause: "Ắc quy yếu hoặc rơ-le đề lỗi.",
        symptoms: "Đề không quay.",
        consequences: "Xe không khởi động.",
        confidence: 0.68,
        estimated_cost_min: 120000,
        estimated_cost_max: 450000,
      },
    ],
    estimated_total: { currency: "VND", min: 120000, max: 450000 },
    recommended_next_actions: [{ type: "book_mobile_repair", label: "Gọi thợ sửa tại chỗ" }],
    followup_questions: ["Bạn dùng xe gì?"],
    fallback_used: false,
    ...overrides,
  } as never;
}

test("chẩn đoán hợp lệ → đủ thông tin cho UI", () => {
  const card = buildDiagnosisCard(diagnosis());
  assert.equal(card.shortAnswer, "Nhiều khả năng ắc quy yếu.");
  assert.equal(card.risk.level, "medium");
  assert.equal(card.risk.tone, "caution");
  assert.equal(card.hypotheses.length, 1);
  assert.equal(card.hypotheses[0].componentLabel, "Ắc quy / hệ điện");
  assert.equal(card.hypotheses[0].confidencePercent, 68);
  assert.equal(card.costLabel, "120.000₫ – 450.000₫");
  assert.deepEqual(card.actions, ["Gọi thợ sửa tại chỗ"]);
  assert.deepEqual(card.followupQuestions, ["Bạn dùng xe gì?"]);
});

test("không được đi tiếp → cảnh báo dừng xe", () => {
  const card = buildDiagnosisCard(
    diagnosis({ can_continue_riding: false, risk_level: "critical" }),
  );
  assert.equal(card.risk.level, "critical");
  assert.equal(card.risk.tone, "danger");
  assert.ok(card.risk.rideAdvice.includes("dừng xe"));
});

test("được đi tiếp → cảnh báo theo dõi", () => {
  const card = buildDiagnosisCard(diagnosis());
  assert.ok(card.risk.rideAdvice.includes("chạy tiếp"));
});

test("diagnosis null → card rỗng, không throw", () => {
  const card = buildDiagnosisCard(null);
  assert.equal(card.shortAnswer, "");
  assert.deepEqual(card.hypotheses, []);
  assert.equal(card.costLabel, null);
});

test("risk_level lạ → fallback 'medium'", () => {
  const card = buildDiagnosisCard(diagnosis({ risk_level: "khong_hop_le" }));
  assert.equal(card.risk.level, "medium");
});

test("giá = 0 → không hiển thị khoảng chi phí (không hiện 0₫)", () => {
  const card = buildDiagnosisCard(
    diagnosis({ estimated_total: { currency: "VND", min: 0, max: 0 } }),
  );
  assert.equal(card.costLabel, null);
});

test("hypothesis thiếu số → costLabel null, confidence 0", () => {
  const card = buildDiagnosisCard(
    diagnosis({
      top_hypotheses: [
        {
          rank: 1,
          component_code: "KHONG_BIET",
          cause: "Chưa rõ",
          confidence: undefined,
          estimated_cost_min: undefined,
          estimated_cost_max: undefined,
        },
      ],
    }),
  );
  assert.equal(card.hypotheses[0].costLabel, null);
  assert.equal(card.hypotheses[0].confidencePercent, 0);
  assert.equal(card.hypotheses[0].componentLabel, "Nguyên nhân");
});

test("confidence > 1 bị clamp về 100%", () => {
  const card = buildDiagnosisCard(
    diagnosis({
      top_hypotheses: [
        {
          rank: 1,
          component_code: "BATTERY",
          cause: "x",
          confidence: 1.7,
          estimated_cost_min: 1000,
          estimated_cost_max: 2000,
        },
      ],
    }),
  );
  assert.equal(card.hypotheses[0].confidencePercent, 100);
});

test("actions/followup rỗng bị lọc bỏ", () => {
  const card = buildDiagnosisCard(
    diagnosis({
      recommended_next_actions: [{ type: "x", label: "  " }],
      followup_questions: [""],
    }),
  );
  assert.deepEqual(card.actions, []);
  assert.deepEqual(card.followupQuestions, []);
});

test("transcribed_text được giữ khi gửi bằng giọng nói", () => {
  const card = buildDiagnosisCard(
    diagnosis({ transcribed_text: "xe không nổ" }),
  );
  assert.equal(card.transcribedText, "xe không nổ");
});

test("fallback_used được phản ánh", () => {
  const card = buildDiagnosisCard(diagnosis({ fallback_used: true }));
  assert.equal(card.fallbackUsed, true);
});

test("formatDiagnosisText gộp thành text thuần đọc được", () => {
  const text = formatDiagnosisCardText();
  assert.ok(text.includes("Nhiều khả năng ắc quy yếu."));
  assert.ok(text.includes("120.000₫ – 450.000₫"));
  assert.ok(text.includes("Gọi thợ sửa tại chỗ"));
});

function formatDiagnosisCardText(): string {
  return formatDiagnosisText(diagnosis());
}
