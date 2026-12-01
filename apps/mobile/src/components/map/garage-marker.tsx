/**
 * Marker view cho MapLibre.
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

export function GarageMarkerView({
  marker,
  selected = false,
}: {
  marker: MarkerData;
  /** Marker đang được chọn -> vòng ngoài đậm hơn. */
  selected?: boolean;
}) {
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
        width: selected ? 40 : 34,
        height: selected ? 40 : 34,
        borderRadius: selected ? 20 : 17,
        backgroundColor: accent,
        borderWidth: selected ? 3 : 2,
        borderColor: selected ? colors.primary : colors.card,
      }}
    >
      <Icon size={selected ? 21 : 18} color={colors.card} strokeWidth={2.2} />
    </View>
  );
}
