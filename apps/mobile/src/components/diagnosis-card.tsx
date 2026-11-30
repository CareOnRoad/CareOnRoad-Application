import React from 'react';
import { Text, View } from 'react-native';
import { AlertTriangle, CheckCircle2, Info, TriangleAlert } from 'lucide-react-native';

import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { useThemeColors } from '@/contexts/theme-context';
import type { DiagnosisCardView, RiskTone } from '@/lib/chat-diagnosis';

/**
 * Card chẩn đoán AI — hiển thị phần cấu trúc của kết quả chatbot.
 *
 * Ràng buộc (theo `AGENTS.md`):
 *  - KHÔNG hiển thị raw markdown / JSON dài.
 *  - Giá luôn ghi rõ "ước tính", thợ sẽ xác nhận lại khi tới nơi.
 *  - Cảnh báo an toàn (dừng xe) luôn nổi bật hơn phần thông tin.
 */
export function DiagnosisCard({ card }: { card: DiagnosisCardView }) {
  if (!card.shortAnswer && card.hypotheses.length === 0) {
    return null;
  }

  return (
    <View className="mt-2 gap-2.5">
      {card.shortAnswer ? (
        <Text className="text-sm leading-relaxed text-foreground">{card.shortAnswer}</Text>
      ) : null}

      <RiskRow card={card} />

      {card.hypotheses.map((hypothesis) => (
        <View
          key={`${hypothesis.rank}-${hypothesis.componentLabel}`}
          className="rounded-2xl border border-border bg-background px-3 py-2.5"
        >
          <View className="flex-row flex-wrap items-center gap-2">
            <Text className="text-xs font-bold text-foreground">
              {hypothesis.componentLabel}
            </Text>
            <Badge tone="neutral">{hypothesis.confidencePercent}%</Badge>
          </View>
          {hypothesis.cause ? (
            <Text className="mt-1 text-xs leading-relaxed text-muted-foreground">
              {hypothesis.cause}
            </Text>
          ) : null}
          {hypothesis.costLabel ? (
            <Text className="mt-1 text-xs text-muted-foreground">
              Ước tính: {hypothesis.costLabel}
            </Text>
          ) : null}
        </View>
      ))}

      {card.costLabel ? (
        <Text className="text-xs leading-relaxed text-muted-foreground">
          Tổng chi phí sửa chữa ước tính: {card.costLabel}. Thợ sẽ xác nhận lại khi tới nơi.
        </Text>
      ) : null}

      {card.actions.length > 0 ? (
        <View className="gap-1">
          {card.actions.map((action) => (
            <Text key={action} className="text-xs leading-relaxed text-foreground">
              → {action}
            </Text>
          ))}
        </View>
      ) : null}

      {card.followupQuestions.length > 0 ? (
        <View className="gap-1">
          {card.followupQuestions.map((question) => (
            <Text
              key={question}
              className="text-xs italic leading-relaxed text-muted-foreground"
            >
              {question}
            </Text>
          ))}
        </View>
      ) : null}

      {card.fallbackUsed ? (
        <Text className="text-xs text-muted-foreground">
          Kết quả này do bộ quy tắc dự phòng tạo ra, chỉ mang tính tham khảo.
        </Text>
      ) : null}
    </View>
  );
}
function RiskRow({ card }: { card: DiagnosisCardView }) {
  const colors = useThemeColors();
  const tone = riskTone(card.risk.tone);
  const Icon =
    card.risk.tone === 'danger'
      ? TriangleAlert
      : card.risk.tone === 'caution'
        ? AlertTriangle
        : card.risk.tone === 'safe'
          ? CheckCircle2
          : Info;

  return (
    <View
      className={cn(
        'flex-row items-start gap-2 rounded-2xl border px-3 py-2.5',
        tone.container,
      )}
    >
      <Icon
        size={16}
        color={colors[tone.icon as keyof typeof colors]}
        className="mt-0.5 shrink-0"
      />
      <View className="flex-1">
        <Text className={cn('text-xs font-semibold', tone.title)}>
          {card.risk.label}
        </Text>
        {card.risk.rideAdvice ? (
          <Text className="mt-0.5 text-xs leading-relaxed text-foreground">
            {card.risk.rideAdvice}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

/**
 * `icon` là TÊN TOKEN màu (không phải hex) — resolve runtime bằng
 * `useThemeColors()` để đổi theo theme.
 */
function riskTone(tone: RiskTone): {
  container: string;
  icon: string;
  title: string;
} {
  switch (tone) {
    case 'danger':
      return {
        container: 'border-destructive/40 bg-destructive/15',
        icon: 'destructive',
        title: 'text-destructive',
      };
    case 'caution':
      return {
        container: 'border-warning/40 bg-warning/15',
        icon: 'warning',
        title: 'text-warning',
      };
    case 'safe':
      return {
        container: 'border-success/30 bg-success/10',
        icon: 'success',
        title: 'text-success',
      };
    default:
      return {
        container: 'border-primary/30 bg-primary/10',
        icon: 'primary',
        title: 'text-primary',
      };
  }
}
