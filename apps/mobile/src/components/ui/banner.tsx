import React from 'react';
import { Text, View } from 'react-native';
import { AlertCircle, AlertTriangle, CheckCircle2, Info } from 'lucide-react-native';
import { cn } from '@/lib/utils';
import { useThemeColors } from '@/contexts/theme-context';

/**
 * Banner - inline notice phù hợp với các trạng thái feedback ngắn:
 *  - `error` (đỏ): lỗi form, network, validation.
 *  - `warning` (amber): cảnh báo thân thiện (vd. chế độ demo, sắp hết quota).
 *  - `success` (green): thông báo thành công nội bộ.
 *  - `info` (blue): thông tin bổ sung, không critical.
 *
 * Design principle: alerts nghiêm trọng = đỏ, warning thường = amber.
 */
export function Banner({
  tone,
  title,
  description,
  className,
}: {
  tone: 'error' | 'warning' | 'success' | 'info';
  title?: string;
  description?: string;
  className?: string;
}) {
  const colors = useThemeColors();
  const styles = {
    error: {
      container: 'border-destructive/40 bg-destructive/15',
      icon: 'destructive',
      Icon: AlertCircle,
      titleClass: 'text-destructive',
      descClass: 'text-destructive/80',
    },
    warning: {
      container: 'border-warning/40 bg-warning/15',
      icon: 'warning',
      Icon: AlertTriangle,
      titleClass: 'text-warning',
      descClass: 'text-warning/80',
    },
    success: {
      container: 'border-success/30 bg-success/10',
      icon: 'success',
      Icon: CheckCircle2,
      titleClass: 'text-success',
      descClass: 'text-success',
    },
    info: {
      container: 'border-primary/30 bg-primary/10',
      icon: 'primary',
      Icon: Info,
      titleClass: 'text-primary',
      descClass: 'text-primary',
    },
  } as const;
  const s = styles[tone];
  const Icon = s.Icon;
  return (
    <View className={cn('flex-row items-start gap-3 rounded-2xl border px-4 py-3', s.container, className)}>
      <Icon
        size={20}
        color={colors[s.icon as keyof typeof colors]}
        className="mt-0.5 shrink-0"
      />
      <View className="flex-1">
        {title && <Text className={cn('text-sm font-semibold', s.titleClass)}>{title}</Text>}
        {description && (
          <Text className={cn('mt-1 text-xs', s.descClass)}>{description}</Text>
        )}
      </View>
    </View>
  );
}
