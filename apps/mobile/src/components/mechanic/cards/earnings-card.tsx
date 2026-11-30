import React from 'react';
import { Text, View } from 'react-native';
import { TrendingUp, TrendingDown } from 'lucide-react-native';
import { Card } from '@/components/ui/card';
import { formatVND } from '@/lib/format';
import { useThemeColors } from '@/contexts/theme-context';

export function EarningsCard({
  thisWeek,
  lastWeek,
  label = 'Tuần này',
}: {
  thisWeek: number;
  lastWeek: number;
  label?: string;
}) {
  const colors = useThemeColors();
  const delta = lastWeek > 0 ? (thisWeek - lastWeek) / lastWeek : 0;
  const isUp = delta >= 0;
  return (
    <Card className="overflow-hidden border-0 bg-navy">
      <View className="p-5">
        <Text className="text-sm text-on-navy/70">{label}</Text>
        <Text className="mt-1 text-2xl font-bold text-on-navy">{formatVND(thisWeek)}</Text>
        <View
          className={`mt-3 flex-row items-center gap-1 self-start rounded-full px-2.5 py-1 ${
            isUp ? 'bg-mint/20' : 'bg-white/10'
          }`}
        >
          {isUp ? <TrendingUp size={14} color={colors.mint} /> : <TrendingDown size={14} color={colors.onNavy} />}
          <Text className={`text-xs font-semibold ${isUp ? 'text-mint' : 'text-on-navy/80'}`}>
            {isUp ? '+' : ''}
            {(delta * 100).toFixed(1)}% so với tuần trước
          </Text>
        </View>
      </View>
    </Card>
  );
}
