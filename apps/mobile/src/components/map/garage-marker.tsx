/**
 * Marker view cho MapView (`react-native-maps`).
 *
 * Marker được phân biệt bằng ICON (không chỉ màu) — FR-025. Icon lấy từ
 * `lucide-react-native`, nền tròn + viền trắng để nổi trên nền bản đồ.
 */
import React from 'react';
import { View } from 'react-native';
import { Navigation, ShieldCheck, ShieldOff, Wrench } from 'lucide-react-native';

import { useThemeColors } from '@/contexts/theme-context';
import type { MarkerData, MarkerIconKey } from '@/lib/map-markers';

const ICONS: Record<MarkerIconKey, typeof Wrench> = {
  navigation: Navigation,
  wrench: Wrench,
  shield: ShieldCheck,
  'shield-off': ShieldOff,
};

export function GarageMarkerView({ marker }: { marker: MarkerData }) {
  const colors = useThemeColors();
  const Icon = ICONS[marker.iconKey];
  const accent = colors[marker.accent];

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={marker.label}
      style={{
        alignItems: 'center',
        justifyContent: 'center',
        width: 34,
        height: 34,
        borderRadius: 17,
        backgroundColor: accent,
        borderWidth: 2,
        borderColor: colors.card,
      }}
    >
      <Icon size={18} color={colors.card} strokeWidth={2.2} />
    </View>
  );
}
