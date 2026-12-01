import React, { useCallback, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { MapPinned } from 'lucide-react-native';

import { GarageMap, type GarageMapHandle } from '@/components/map/garage-map';
import { MapPermissionGate } from '@/components/map/map-permission-gate';
import { GarageSheet } from '@/components/map/garage-sheet';
import { RouteSummaryChip } from '@/components/map/route-overlay';
import { useThemeColors } from '@/contexts/theme-context';
import { useNearbyGarages } from '@/hooks/use-nearby-garages';
import { usePlaceDirections } from '@/hooks/use-place-directions';
import { isMapConfigured } from '@/lib/config';
import { openDialer, openMapsUri } from '@/lib/map-directions';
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
 *  4. Chọn garage -> `usePlaceDirections` tải tuyến đường từ vị trí rider tới
 *     tiệm; bản đồ vẽ polyline + chip km/phút. Lỗi provider -> hiện thông
 *     báo, KHÔNG vẽ polyline sai (FR-011 / US3-4).
 *  5. Nút gọi / bắt đầu dẫn đường dùng `map-directions.ts`.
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

  const {
    directions,
    loading: directionsLoading,
    error: directionsError,
    providerMessage,
    clear: clearDirections,
    load: loadDirections,
  } = usePlaceDirections({ origin: position });

  const handleSelectGarage = useCallback(
    (garage: NearbyGarage) => {
      setSelectedGarageId(garage.id);
      mapRef.current?.focus(garage.latitude, garage.longitude);
      // Tuyến đường cũ không còn liên quan -> bỏ trước khi tải tuyến mới,
      // để không vẽ nhầm polyline của tiệm trước đó.
      clearDirections();
      void loadDirections({ latitude: garage.latitude, longitude: garage.longitude });
    },
    [clearDirections, loadDirections],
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

  /**
   * Mở app bản đồ của máy tới garage.
   *
   * Dùng `maps_uri` do backend dựng sẵn (provider-neutral): backend biết
   * provider đang chạy nên URI đúng với app bản đồ tương ứng. Khi máy không
   * có app bản đồ -> fallback sang bản đồ web.
   */
  const handleDirections = useCallback((garage: NearbyGarage) => {
    void openMapsUri(
      garage.maps_uri,
      garage.latitude,
      garage.longitude,
    );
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
          routeGeometry={directions?.geometry ?? null}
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

      {/* Chip tóm tắt tuyến đường — overlay NGOÀI bản đồ (xem route-overlay.tsx). */}
      <RouteSummaryChip
        distanceMeters={directions?.distance_meters ?? null}
        durationSeconds={directions?.duration_seconds ?? null}
        loading={directionsLoading}
      />

      {directionsError || providerMessage ? (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: 16,
            top: 62,
            maxWidth: 320,
            paddingHorizontal: 12,
            paddingVertical: 8,
            borderRadius: 14,
            backgroundColor: colors.card,
            borderWidth: 1,
            borderColor: colors.border,
            elevation: 3,
            shadowColor: '#000',
            shadowOpacity: 0.2,
            shadowRadius: 4,
            shadowOffset: { width: 0, height: 2 },
          }}
        >
          <Text style={{ color: colors.mutedForeground, fontSize: 12 }}>
            {directionsError ?? providerMessage}
          </Text>
        </View>
      ) : null}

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
