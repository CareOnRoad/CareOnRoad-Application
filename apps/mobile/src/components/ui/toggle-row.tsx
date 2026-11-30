import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { LucideIcon } from 'lucide-react-native';
import { cn } from '@/lib/utils';
import { useThemeColors } from '@/contexts/theme-context';

/**
 * ToggleRow - hàng setting có switch bật/tắt ở cuối.
 * Dùng trong nhóm Settings (notifications, dark mode, language...).
 *
 * Switch tuân thủ accessibilityRole="switch" + state checked để screen reader
 * đọc đúng vai trò.
 */
export function ToggleRow({
  icon: Icon,
  label,
  description,
  checked,
  onChange,
}: {
  icon: LucideIcon;
  label: string;
  description?: string;
  checked: boolean;
  onChange: () => void;
}) {
  const colors = useThemeColors();
  return (
    <View className="flex-row items-center gap-3 p-4">
      <View className="size-9 shrink-0 items-center justify-center rounded-xl bg-secondary">
        <Icon size={16} color={colors.foreground} />
      </View>
      <View className="flex-1">
        <Text className="text-sm font-medium text-foreground">{label}</Text>
        {description && (
          <Text className="mt-0.5 text-xs text-muted-foreground">{description}</Text>
        )}
      </View>
      <Pressable
        onPress={onChange}
        accessibilityRole="switch"
        accessibilityState={{ checked }}
        accessibilityLabel={label}
      >
        <View className={cn('h-6 w-11 shrink-0 rounded-full', checked ? 'bg-primary' : 'bg-muted')}>
          <View
            className={cn(
              'absolute top-0.5 size-5 rounded-full bg-card shadow',
              checked ? 'translate-x-5' : 'translate-x-0.5',
            )}
          />
        </View>
      </Pressable>
    </View>
  );
}

/**
 * RowIcon - icon vuông bo góc dùng ở đầu các list-row (avatar icon).
 */
export function RowIcon({ icon: Icon, tone = 'neutral' }: { icon: LucideIcon; tone?: 'neutral' | 'blue' | 'green' | 'amber' | 'red' }) {
  const colors = useThemeColors();
  const toneStyles = {
    neutral: 'bg-secondary',
    blue: 'bg-primary/10',
    green: 'bg-success/10',
    amber: 'bg-warning/15',
    red: 'bg-destructive/10',
  } as const;
  /** TÊN TOKEN — giá trị hex lấy runtime từ `useThemeColors()`. */
  const toneIconToken = {
    neutral: 'foreground',
    blue: 'primary',
    green: 'success',
    amber: 'warning',
    red: 'destructive',
  } as const;
  return (
    <View className={cn('size-9 shrink-0 items-center justify-center rounded-xl', toneStyles[tone])}>
      <Icon size={16} color={colors[toneIconToken[tone]]} />
    </View>
  );
}

/**
 * NavRow - hàng điều hướng (icon + label + chevron bên phải).
 *
 * `disabled=true` → hàng bị vô hiệu hoá, hiển thị badge "Sắp có" thay cho
 * chevron. Dùng cho các tính năng chưa có (ngôn ngữ, trung tâm hỗ trợ) →
 * người dùng biết là sắp có mà không giữ biểu tượng hoặc nhấn vào.
 */
export function NavRow({
  icon,
  label,
  description,
  onPress,
  right,
  disabled = false,
}: {
  icon: LucideIcon;
  label: string;
  description?: string;
  onPress?: () => void;
  right?: React.ReactNode;
  disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={disabled ? undefined : onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
    >
      <View
        className={cn(
          'flex-row items-center gap-3 p-4',
          !disabled && 'active:bg-secondary/40',
          disabled && 'opacity-60',
        )}
      >
        <RowIcon icon={icon} />
        <View className="flex-1">
          <Text className="text-sm font-medium text-foreground">{label}</Text>
          {description && (
            <Text className="mt-0.5 text-xs text-muted-foreground">{description}</Text>
          )}
        </View>
        {disabled ? (
          <View className="rounded-full bg-secondary px-2.5 py-1">
            <Text className="text-xs font-semibold text-muted-foreground">Sắp có</Text>
          </View>
        ) : (
          right
        )}
      </View>
    </Pressable>
  );
}
