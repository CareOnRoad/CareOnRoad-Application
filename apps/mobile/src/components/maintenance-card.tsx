import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Wrench, Calendar, ChevronRight } from 'lucide-react-native';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { formatDate, formatVND } from '@/lib/format';
import type { ServiceRecord } from '@/lib/types';
import { useThemeColors } from '@/contexts/theme-context';

/**
 * MaintenanceCard - dòng tóm tắt 1 dịch vụ đã hoàn tất / sắp tới.
 *
 * Dùng được ở nhiều nơi (home recent, history list...) với callback tuỳ chỉnh:
 *  - onPress: nếu có sẽ gọi prop thay vì route mặc định tới /rider/history.
 */
export function MaintenanceCard({
  record,
  onPress,
}: {
  record: ServiceRecord;
  onPress?: () => void;
}) {
  const colors = useThemeColors();
  const router = useRouter();
  const handlePress = onPress ?? (() => router.push('/rider/history'));
  return (
    <Card onPress={handlePress}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Mở chi tiết dịch vụ ${record.type}`}
        onPress={handlePress}
        className="active:opacity-80"
      >
        <View className="flex-row items-center gap-3 p-4">
          <View className="size-11 shrink-0 items-center justify-center rounded-2xl bg-primary/10">
            <Wrench size={20} color={colors.primary} />
          </View>
          <View className="min-w-0 flex-1">
            <View className="flex-row items-center justify-between gap-2">
              <Text className="flex-1 truncate font-semibold leading-tight text-foreground">
                {record.type}
              </Text>
              <Text className="shrink-0 text-sm font-bold text-foreground">
                {formatVND(record.price)}
              </Text>
            </View>
            <Text className="truncate text-xs text-muted-foreground">
              {record.vehicleName} · {record.mechanic}
            </Text>
            <View className="mt-1.5 flex-row items-center gap-2">
              <Badge tone="neutral">
                <Calendar size={12} color={colors.mutedForeground} />
                <Text className="ml-1 text-xs font-semibold text-secondary-foreground">
                  {formatDate(record.date)}
                </Text>
              </Badge>
              {record.status === 'completed' ? (
                <Badge tone="green">
                  <Text className="text-xs font-semibold text-success">Hoàn tất</Text>
                </Badge>
              ) : (
                <Badge tone="amber">
                  <Text className="text-xs font-semibold text-warning">Sắp tới</Text>
                </Badge>
              )}
            </View>
          </View>
          <ChevronRight size={20} color={colors.mutedForeground} />
        </View>
      </Pressable>
    </Card>
  );
}
