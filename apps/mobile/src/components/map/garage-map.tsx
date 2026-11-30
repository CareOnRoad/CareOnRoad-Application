/**
 * GarageMap — bề mặt bản đồ của Map tab.
 *
 * Dùng `react-native-maps` với `PROVIDER_GOOGLE` (Android) để hiển thị marker
 * tiệm sửa xe / thợ CareOnRoad. Marker được phân biệt bằng icon (FR-025).
 *
 * Lưu ý: `MapView` là native component → không thể unit-test trong Node; các
 * helper thuần đã tách sang `src/lib/map-markers.ts`.
 */
import React, { forwardRef, useMemo } from 'react';
import { Pressable, Text, View } from 'react-native';
import MapView, { Marker, PROVIDER_GOOGLE, type Region } from 'react-native-maps';
import { Crosshair, RefreshCw } from 'lucide-react-native';

import { GarageMarkerView } from '@/components/map/garage-marker';
import { useThemeColors } from '@/contexts/theme-context';
import { buildMarkerData, type MarkerData } from '@/lib/map-markers';
import type { CareOnRoadMechanicMarker, NearbyGarage } from '@/lib/places-service';

export const DEFAULT_REGION: Region = {
  latitude: 10.8231,
  longitude: 106.6297,
  latitudeDelta: 0.05,
  longitudeDelta: 0.05,
};

export interface GarageMapHandle {
  /** Di chuyển camera tới một toạ độ cụ thể. */
  focus: (latitude: number, longitude: number) => void;
}

interface GarageMapProps {
  region: Region;
  position: { latitude: number; longitude: number } | null;
  garages: NearbyGarage[];
  mechanics: CareOnRoadMechanicMarker[];
  selectedGarageId: string | null;
  onSelectGarage: (garage: NearbyGarage) => void;
  onSelectMechanic: (mechanic: CareOnRoadMechanicMarker) => void;
  onRecenter: () => void;
  onSearchThisArea: () => void;
  onRegionChange?: (center: { latitude: number; longitude: number }) => void;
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
    loading = false,
  },
  ref,
) {
  const colors = useThemeColors();
  const mapRef = React.useRef<MapView>(null);

  React.useImperativeHandle(
    ref,
    () => ({
      focus(latitude: number, longitude: number) {
        mapRef.current?.animateToRegion(
          {
            latitude,
            longitude,
            latitudeDelta: 0.01,
            longitudeDelta: 0.01,
          },
          350,
        );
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
      <MapView
        ref={mapRef}
        provider={PROVIDER_GOOGLE}
        style={{ flex: 1 }}
        initialRegion={region}
        showsUserLocation={Boolean(position)}
        showsMyLocationButton={false}
        loadingEnabled
        loadingIndicatorColor={colors.primary}
        toolbarEnabled={false}
        onRegionChangeComplete={(region) => {
          onRegionChange?.({
            latitude: region.latitude,
            longitude: region.longitude,
          });
        }}
        accessible
        accessibilityLabel={`Bản đồ hiển thị vị trí của bạn, ${garages.length} tiệm sửa xe gần đó và ${mechanics.length} thợ CareOnRoad. Danh sách chi tiết nằm bên dưới bản đồ.`}
      >
        {riderMarker ? (
          <Marker
            coordinate={{
              latitude: riderMarker.latitude,
              longitude: riderMarker.longitude,
            }}
            title={riderMarker.label}
            description={riderMarker.distanceLabel}
            anchor={{ x: 0.5, y: 0.5 }}
          >
            <GarageMarkerView marker={riderMarker} />
          </Marker>
        ) : null}

        {garages.map((garage, index) => (
          <Marker
            key={garage.id}
            coordinate={{ latitude: garage.latitude, longitude: garage.longitude }}
            title={garage.name}
            description={`${garage.distance_meters} m`}
            anchor={{ x: 0.5, y: 0.5 }}
            onPress={() => onSelectGarage(garage)}
            tracksViewChanges={selectedGarageId === garage.id}
          >
            <GarageMarkerView marker={garageMarkers[index]} />
          </Marker>
        ))}

        {mechanics.map((mechanic, index) => (
          <Marker
            key={mechanic.id}
            coordinate={{ latitude: mechanic.latitude, longitude: mechanic.longitude }}
            title={mechanic.name}
            description="Thợ CareOnRoad"
            anchor={{ x: 0.5, y: 0.5 }}
            onPress={() => onSelectMechanic(mechanic)}
          >
            <GarageMarkerView marker={mechanicMarkers[index]} />
          </Marker>
        ))}
      </MapView>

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