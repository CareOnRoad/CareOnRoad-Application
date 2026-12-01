/**
 * GarageMap — bề mặt bản đồ của Map tab.
 *
 * Dùng MapLibre (`@maplibre/maplibre-react-native`) với style vector chính thức
 * của Goong Maps. Style đổi theo theme: `goong_map_web.json` (sáng) và
 * `goong_map_dark.json` (tối).
 *
 * Vì sao Goong thay Google Maps:
 *   - Bản đồ hiển thị đúng đường biên hành chính Việt Nam (Hoàng Sa,
 *     Trường Sa với đơn vị hành chính mới).
 *   - Dữ liệu POI tại Việt Nam phong phú hơn.
 *   - Goong Maptiles có Free Tier riêng cho bản đồ vector.
 *
 * Lưu ý: `Map` là native component → không thể unit-test trong Node; các
 * helper thuần đã tách sang `src/lib/map-markers.ts` và
 * `src/lib/goong-map-style.ts`.
 */
import React, { forwardRef, useMemo } from 'react';
import { Pressable, Text, View } from 'react-native';
import {
  Camera,
  Map as MapLibreMap,
  Marker,
  UserLocation,
  type CameraRef,
  type MapRef,
} from '@maplibre/maplibre-react-native';
import { Crosshair, RefreshCw } from 'lucide-react-native';
import { useColorScheme } from 'nativewind';

import { GarageMarkerView } from '@/components/map/garage-marker';
import { RouteLine } from '@/components/map/route-overlay';
import { useThemeColors } from '@/contexts/theme-context';
import { goongMapStyleIdForScheme, goongMapStyleUrl } from '@/lib/goong-map-style';
import { buildMarkerData, type MarkerData } from '@/lib/map-markers';
import type { PlaceDirectionsGeometry } from '@/lib/place-directions-service';
import type { CareOnRoadMechanicMarker, NearbyGarage } from '@/lib/places-service';

export interface GarageMapRegion {
  latitude: number;
  longitude: number;
  latitudeDelta: number;
  longitudeDelta: number;
}

export const DEFAULT_REGION: GarageMapRegion = {
  latitude: 10.8231,
  longitude: 106.6297,
  latitudeDelta: 0.05,
  longitudeDelta: 0.05,
};

/**
 * Zoom tương ứng với `latitudeDelta`.
 *
 * MapLibre dùng zoom (0..22) thay cho `latitudeDelta` của `react-native-maps`.
 * `latitudeDelta = 0.05` (~5,5 km) tương đương khoảng zoom 13; `0.01`
 * (~1,1 km) tương đương khoảng zoom 15.
 */
export function zoomForLatitudeDelta(latitudeDelta: number): number {
  if (!Number.isFinite(latitudeDelta) || latitudeDelta <= 0) {
    return 13;
  }
  // zoom ≈ log2(360 / delta) - 0.6, làm tròn và giới hạn trong khoảng hợp lý.
  const zoom = Math.log2(360 / latitudeDelta) - 0.6;
  return Math.min(19, Math.max(9, Math.round(zoom)));
}

export interface GarageMapHandle {
  /** Di chuyển camera tới một toạ độ cụ thể. */
  focus: (latitude: number, longitude: number) => void;
}

interface GarageMapProps {
  region: GarageMapRegion;
  position: { latitude: number; longitude: number } | null;
  garages: NearbyGarage[];
  mechanics: CareOnRoadMechanicMarker[];
  selectedGarageId: string | null;
  onSelectGarage: (garage: NearbyGarage) => void;
  onSelectMechanic: (mechanic: CareOnRoadMechanicMarker) => void;
  onRecenter: () => void;
  onSearchThisArea: () => void;
  onRegionChange?: (center: { latitude: number; longitude: number }) => void;
  /** Hình học tuyến đường đang chọn. `null` -> không vẽ polyline. */
  routeGeometry?: PlaceDirectionsGeometry | null;
  loading?: boolean;
}

export const GarageMap = forwardRef<GarageMapHandle, GarageMapProps>(function GarageMap(
  {
    region,
    position,
    garages,
    mechanics,
    selectedGarageId,
    onSelectGarage,
    onSelectMechanic,
    onRecenter,
    onSearchThisArea,
    onRegionChange,
    routeGeometry = null,
    loading = false,
  },
  ref,
) {
  const colors = useThemeColors();
  const { colorScheme } = useColorScheme();
  const mapRef = React.useRef<MapRef>(null);
  const cameraRef = React.useRef<CameraRef>(null);

  /**
   * Style URL theo theme.
   *
   * `null` khi thiếu key — UI cha (Map tab) đã kiểm tra `isMapConfigured()`
   * và hiển thị trạng thái "chưa cấu hình" thay vì bản đồ trắng.
   */
  const styleUrl = useMemo(() => {
    const scheme = colorScheme === 'dark' ? 'dark' : 'light';
    return goongMapStyleUrl(
      goongMapStyleIdForScheme(scheme),
      process.env.EXPO_PUBLIC_GOONG_MAPTILES_KEY,
    );
  }, [colorScheme]);

  React.useImperativeHandle(
    ref,
    () => ({
      focus(latitude: number, longitude: number) {
        cameraRef.current?.easeTo({
          center: [longitude, latitude],
          zoom: 15,
          duration: 350,
        });
      },
    }),
    [],
  );

  const garageMarkers = useMemo<MarkerData[]>(
    () =>
      garages.map((garage) =>
        buildMarkerData({
          kind: 'garage',
          latitude: garage.latitude,
          longitude: garage.longitude,
          label: garage.name,
          distanceMeters: garage.distance_meters,
          rating: garage.rating,
          ratingCount: garage.rating_count,
        }),
      ),
    [garages],
  );

  const mechanicMarkers = useMemo<MarkerData[]>(
    () =>
      mechanics.map((mechanic) =>
        buildMarkerData({
          kind: 'mechanic',
          latitude: mechanic.latitude,
          longitude: mechanic.longitude,
          label: mechanic.name,
          distanceMeters: mechanic.distance_meters,
          rating: mechanic.rating_avg,
          ratingCount: mechanic.rating_count,
          available: mechanic.is_available,
        }),
      ),
    [mechanics],
  );

  const riderMarker = useMemo<MarkerData | null>(
    () =>
      position
        ? buildMarkerData({
            kind: 'rider',
            latitude: position.latitude,
            longitude: position.longitude,
            label: 'Vị trí của bạn',
          })
        : null,
    [position],
  );

  return (
    <View className="flex-1">
      {styleUrl ? (
        <MapLibreMap
          ref={mapRef}
          mapStyle={styleUrl}
          style={{ flex: 1 }}
          logo={false}
          attribution
          attributionPosition={{ bottom: 0, right: 0 }}
          onRegionDidChange={(event) => {
            const center = event?.nativeEvent?.center;
            if (!center) return;
            onRegionChange?.({
              latitude: center[1],
              longitude: center[0],
            });
          }}
        >
          <Camera
            ref={cameraRef}
            initialViewState={{
              center: [region.longitude, region.latitude],
              zoom: zoomForLatitudeDelta(region.latitudeDelta),
            }}
            minZoom={9}
            maxZoom={19}
          />

          {/* Vị trí rider do hệ thống cung cấp (app đã xin quyền ở tầng
              hook, nên không cần hỏi lại ở đây). */}
          {position ? <UserLocation /> : null}

          {riderMarker ? (
            <Marker
              id="rider-marker"
              lngLat={[riderMarker.longitude, riderMarker.latitude]}
              anchor="center"
            >
              <GarageMarkerView marker={riderMarker} />
            </Marker>
          ) : null}

          {/* Lớp tuyến đường: vẽ TRƯỚC marker để marker nằm trên tuyến. */}
          <RouteLine geometry={routeGeometry} color={colors.primary} />

          {garages.map((garage, index) => (
            <Marker
              key={garage.id}
              id={`garage-${garage.id}`}
              lngLat={[garage.longitude, garage.latitude]}
              anchor="center"
              selected={selectedGarageId === garage.id}
              onPress={() => onSelectGarage(garage)}
            >
              <GarageMarkerView marker={garageMarkers[index]} selected={selectedGarageId === garage.id} />
            </Marker>
          ))}

          {mechanics.map((mechanic, index) => (
            <Marker
              key={mechanic.id}
              id={`mechanic-${mechanic.id}`}
              lngLat={[mechanic.longitude, mechanic.latitude]}
              anchor="center"
              onPress={() => onSelectMechanic(mechanic)}
            >
              <GarageMarkerView marker={mechanicMarkers[index]} />
            </Marker>
          ))}
        </MapLibreMap>
      ) : (
        <View className="flex-1 items-center justify-center bg-background" />
      )}

      {/* Nút "Về vị trí của tôi" */}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Về vị trí của tôi"
        onPress={onRecenter}
        style={{
          position: 'absolute',
          right: 16,
          bottom: 16,
          width: 44,
          height: 44,
          borderRadius: 22,
          alignItems: 'center',
          justifyContent: 'center',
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
        <Crosshair size={20} color={colors.primary} strokeWidth={2} />
      </Pressable>

      {/* Nút "Tìm lại khu vực này" */}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Tìm lại khu vực này"
        onPress={onSearchThisArea}
        disabled={loading}
        style={{
          position: 'absolute',
          right: 16,
          bottom: 72,
          paddingHorizontal: 14,
          paddingVertical: 9,
          borderRadius: 18,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 6,
          backgroundColor: colors.card,
          borderWidth: 1,
          borderColor: colors.border,
          opacity: loading ? 0.6 : 1,
          elevation: 3,
          shadowColor: '#000',
          shadowOpacity: 0.2,
          shadowRadius: 4,
          shadowOffset: { width: 0, height: 2 },
        }}
      >
        <RefreshCw size={14} color={colors.primary} strokeWidth={2} />
        <Text style={{ color: colors.foreground, fontSize: 12, fontWeight: '600' }}>
          Tìm lại khu vực này
        </Text>
      </Pressable>
    </View>
  );
});
