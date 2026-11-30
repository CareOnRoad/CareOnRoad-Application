import React, { useCallback, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { MapPinned } from 'lucide-react-native';

import { GarageMap, type GarageMapHandle } from '@/components/map/garage-map';
import { MapPermissionGate } from '@/components/map/map-permission-gate';
import { GarageSheet } from '@/components/map/garage-sheet';
import { useThemeColors } from '@/contexts/theme-context';
import { useNearbyGarages } from '@/hooks/use-nearby-garages';
import { isMapConfigured } from '@/lib/config';
import { openDialer, openDirections } from '@/lib/map-directions';
import type { NearbyGarage } from '@/lib/places-service';

/**
 * Map tab của rider.
 *
 * Luồng:
 *  1. Hook `useNearbyGarages` kiểm tra quyền vị trí (KHÔNG hỏi tự động).
 *  2. `MapPermissionGate` render theo trạng thái quyền: hướng dẫn xin quyền,
 *     hướng dẫn mở cài đặt khi bị từ chối, hoặc nút thử lại khi không lấy
 *     được toạ độ.
 *  3. Khi có quyền: `GarageMap` hiển thị marker + `GarageSheet` hiển thị danh
 *     sách. Chạm marker -> chọn garage, camera focus, sheet mở rộng.
 *  4. Nút gọi / chỉ đường dùng `map-directions.ts`.
 */
export default function RiderMapScreen() {
  const colors = useThemeColors();
  const mapRef = useRef<GarageMapHandle>(null);
  const [selectedGarageId, setSelectedGarageId] = useState<string | null>(null);
  const [center, setCenter] = useState<{ latitude: number; longitude: number } | null>(null);

  const {
    permissionState,
    position,
    result,
    loading,
    error,
    openSettings,
    requestPermissionAndLoad,
    retry,
    refreshAt,
  } = useNearbyGarages();

  const handleSelectGarage = useCallback(
    (garage: NearbyGarage) => {
      setSelectedGarageId(garage.id);
      mapRef.current?.focus(garage.latitude, garage.longitude);
    },
    [],
  );

  const handleSelectMechanic = useCallback(
    (mechanic: { id: string; latitude: number; longitude: number }) => {
      mapRef.current?.focus(mechanic.latitude, mechanic.longitude);
    },
    [],
  );

  const handleSearchThisArea = useCallback(() => {
    const target = center ?? position;
    if (!target) return;
    void refreshAt(target);
  }, [center, position, refreshAt]);

  const handleCall = useCallback((phone: string) => {
    void openDialer(phone);
  }, []);

  const handleDirections = useCallback((latitude: number, longitude: number) => {
    void openDirections(latitude, longitude);
  }, []);

  if (permissionState !== 'granted') {
    return (
      <MapPermissionGate
        state={permissionState}
        mapConfigured={isMapConfigured()}
        onRequestPermission={() => void requestPermissionAndLoad()}
        onOpenSettings={() => void openSettings()}
        onRetry={() => void retry()}
      />
    );
  }

  const mapConfigured = isMapConfigured();

  return (
    <View className="flex-1" style={{ backgroundColor: colors.background }}>
      {mapConfigured ? (
        <GarageMap
          ref={mapRef}
          region={{
            latitude: position?.latitude ?? 10.8231,
            longitude: position?.longitude ?? 106.6297,
            latitudeDelta: 0.05,
            longitudeDelta: 0.05,
          }}
          position={position}
          garages={result?.garages ?? []}
          mechanics={result?.mechanics ?? []}
          selectedGarageId={selectedGarageId}
          onSelectGarage={handleSelectGarage}
          onSelectMechanic={handleSelectMechanic}
          onRecenter={() => {
            if (position) mapRef.current?.focus(position.latitude, position.longitude);
          }}
          onSearchThisArea={handleSearchThisArea}
          onRegionChange={(next) => setCenter(next)}
          loading={loading}
        />
      ) : (
        <View className="flex-1 items-center justify-center bg-background px-6">
          <MapPinned size={36} color={colors.mutedForeground} strokeWidth={2} />
          <Text
            className="mt-3 text-center text-sm font-semibold text-foreground"
            style={{ color: colors.foreground }}
          >
            Bản đồ đang được cấu hình
          </Text>
          <Text
            className="mt-1 text-center text-xs text-muted-foreground"
            style={{ color: colors.mutedForeground }}
          >
            Tính năng bản đồ chưa được bật trên bản dựng này. Danh sách tiệm sửa xe
            gần đây vẫn hiển thị bên dưới.
          </Text>
        </View>
      )}

      <GarageSheet
        garages={result?.garages ?? []}
        mechanics={result?.mechanics ?? []}
        status={result?.provider_status ?? null}
        statusMessage={result?.provider_message ?? error}
        loading={loading}
        selectedGarageId={selectedGarageId}
        onSelectGarage={handleSelectGarage}
        onCall={handleCall}
        onDirections={handleDirections}
        onRetry={() => void retry()}
      />
    </View>
  );
}
