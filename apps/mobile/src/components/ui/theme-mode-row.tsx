import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { Check, Monitor, Moon, Sun } from 'lucide-react-native';

import { cn } from '@/lib/utils';
import { useTheme, useThemeColors, type ThemePreference } from '@/contexts/theme-context';

/**
 * ThemeModeRow — chọn giao diện: Hệ thống / Sáng / Tối.
 *
 * Thay cho `ToggleRow` 2 trạng thái vì app hỗ trợ 3 lựa chọn:
 *  - `system`: theo cài đặt của hệ điều hành.
 *  - `light` / `dark`: ép cứng.
 *
 * Lựa chọn được lưu trong AsyncStorage (`careonroad.theme.mode`) và áp dụng
 * ngay qua NativeWind `setColorScheme` — không cần restart app.
 */

const OPTIONS: {
  value: ThemePreference;
  label: string;
  icon: typeof Monitor;
}[] = [
  { value: 'system', label: 'Hệ thống', icon: Monitor },
  { value: 'light', label: 'Sáng', icon: Sun },
  { value: 'dark', label: 'Tối', icon: Moon },
];

export function ThemeModeRow() {
  const { preference, setPreference } = useTheme();
  const colors = useThemeColors();

  return (
    <View className="p-4">
      <View className="flex-row items-center gap-3">
        <View className="size-9 shrink-0 items-center justify-center rounded-xl bg-secondary">
          <Moon size={16} color={colors.foreground} />
        </View>
        <View className="flex-1">
          <Text className="text-sm font-medium text-foreground">Giao diện</Text>
          <Text className="mt-0.5 text-xs text-muted-foreground">
            Theo hệ thống, sáng hoặc tối
          </Text>
        </View>
      </View>

      <View className="mt-3 flex-row gap-2">
        {OPTIONS.map((option) => {
          const active = preference === option.value;
          const Icon = option.icon;
          return (
            <Pressable
              key={option.value}
              onPress={() => setPreference(option.value)}
              accessibilityRole="radio"
              accessibilityState={{ selected: active }}
              accessibilityLabel={`Giao diện ${option.label}`}
              className={cn(
                'flex-1 items-center gap-1 rounded-xl border px-2 py-2.5',
                active ? 'border-primary bg-primary/10' : 'border-border bg-secondary',
              )}
            >
              <Icon
                size={16}
                color={active ? colors.primary : colors.mutedForeground}
              />
              <Text
                className={cn(
                  'text-xs font-semibold',
                  active ? 'text-primary' : 'text-muted-foreground',
                )}
              >
                {option.label}
              </Text>
              {active ? (
                <Check size={12} color={colors.primary} />
              ) : null}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
