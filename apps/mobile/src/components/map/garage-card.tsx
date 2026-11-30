/**
 * GarageCard — 1 tiệm sửa xe trong danh sách bottom sheet.
 *
 * Hiển thị: tên, khoảng cách, địa chỉ, trạng thái mở/đóng, sao + số đánh giá,
 * nút gọi (chỉ khi có `phone_number`) và nút chỉ đường.
 */
import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { Navigation, Phone, Star } from 'lucide-react-native';

import { useThemeColors } from '@/contexts/theme-context';
import {
  formatDistanceLabel,
  formatOpenLabel,
  formatRatingLabel,
} from '@/lib/map-markers';
import type { NearbyGarage } from '@/lib/places-service';

export function GarageCard({
  garage,
  selected = false,
  onPress,
  onCall,
  onDirections,
}: {
  garage: NearbyGarage;
  selected?: boolean;
  onPress?: () => void;
  onCall?: (phone: string) => void;
  onDirections?: (latitude: number, longitude: number) => void;
}) {
  const colors = useThemeColors();
  const openLabel = formatOpenLabel(garage.is_open);
  const ratingLabel = formatRatingLabel(garage.rating, garage.rating_count);
  const hasPhone = Boolean(garage.phone_number && garage.phone_number.trim());

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${garage.name}, ${formatDistanceLabel(garage.distance_meters)}`}
      onPress={onPress}
      style={{
        borderRadius: 18,
        borderWidth: 1,
        borderColor: selected ? colors.primary : colors.border,
        backgroundColor: colors.card,
        padding: 14,
        gap: 6,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Text
            numberOfLines={1}
            style={{ color: colors.foreground, fontSize: 15, fontWeight: '700' }}
          >
            {garage.name}
          </Text>
          <Text style={{ color: colors.mutedForeground, fontSize: 12, marginTop: 2 }}>
            {formatDistanceLabel(garage.distance_meters)}
            {garage.primary_type ? ` · ${garage.primary_type}` : ''}
          </Text>
        </View>

        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 4,
            paddingHorizontal: 8,
            paddingVertical: 4,
            borderRadius: 12,
            backgroundColor:
              garage.is_open === true
                ? `${colors.success}1A`
                : garage.is_open === false
                  ? `${colors.mutedForeground}1A`
                  : colors.muted,
          }}
        >
          {garage.is_open !== null && garage.is_open !== undefined ? (
            <Star
              size={12}
              color={garage.is_open ? colors.success : colors.mutedForeground}
              strokeWidth={2}
            />
          ) : null}
          <Text
            style={{
              color: garage.is_open ? colors.success : colors.mutedForeground,
              fontSize: 11,
              fontWeight: '600',
            }}
          >
            {openLabel}
          </Text>
        </View>
      </View>

      {garage.address ? (
        <Text numberOfLines={2} style={{ color: colors.mutedForeground, fontSize: 12 }}>
          {garage.address}
        </Text>
      ) : null}

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        <Star size={13} color={colors.star} strokeWidth={2} fill={colors.star} />
        <Text style={{ color: colors.foreground, fontSize: 12, fontWeight: '600' }}>
          {ratingLabel}
        </Text>
      </View>

      <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
        {hasPhone ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Gọi ${garage.name}`}
            onPress={() => garage.phone_number && onCall?.(garage.phone_number)}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              paddingHorizontal: 12,
              paddingVertical: 8,
              borderRadius: 12,
              backgroundColor: `${colors.primary}15`,
            }}
          >
            <Phone size={14} color={colors.primary} strokeWidth={2} />
            <Text style={{ color: colors.primary, fontSize: 12, fontWeight: '600' }}>
              Gọi
            </Text>
          </Pressable>
        ) : null}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Chỉ đường tới ${garage.name}`}
          onPress={() => onDirections?.(garage.latitude, garage.longitude)}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            paddingHorizontal: 12,
            paddingVertical: 8,
            borderRadius: 12,
            backgroundColor: colors.secondary,
          }}
        >
          <Navigation size={14} color={colors.foreground} strokeWidth={2} />
          <Text style={{ color: colors.foreground, fontSize: 12, fontWeight: '600' }}>
            Chỉ đường
          </Text>
        </Pressable>
      </View>
    </Pressable>
  );
}
