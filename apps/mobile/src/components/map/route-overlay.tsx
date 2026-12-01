/**
 * RouteOverlay — lớp đường tuyến đường trên bản đồ + chip tóm tắt.
 *
 * Vì sao tách 2 phần:
 *   - `RouteLine` phải là CHILD của `<Map>` (MapLibre RN chỉ nhận source/layer
 *     làm con trực tiếp của map view; một `<View>` absolute bên trong map sẽ bị
 *     render như một native child của map, không phải overlay RN).
 *   - `RouteSummaryChip` là overlay React Native thật, nên nó nằm NGOÀI `<Map>`.
 *
 * Dữ liệu hình học đến từ backend theo thứ tự GeoJSON: `[longitude, latitude]`.
 */
import React, { useMemo } from 'react';
import { Text, View } from 'react-native';
import { GeoJSONSource, Layer } from '@maplibre/maplibre-react-native';
import { Clock, Route } from 'lucide-react-native';

import {
  formatRouteDistanceLabel,
  formatRouteDurationLabel,
  routeCoordinatesToGeoJson,
} from '@/components/map/route-overlay.logic';
import { useThemeColors } from '@/contexts/theme-context';
import type { PlaceDirectionsGeometry } from '@/lib/place-directions-service';

/**
 * Lớp đường trên bản đồ.
 *
 * @param geometry hình học GeoJSON từ backend. `null`/rỗng -> không render.
 */
export function RouteLine({
  geometry,
  color,
}: {
  geometry: PlaceDirectionsGeometry | null | undefined;
  color: string;
}) {
  const geoJson = useMemo(() => routeCoordinatesToGeoJson(geometry), [geometry]);
  if (!geoJson) return null;

  return (
    <GeoJSONSource id="careonroad-route-source" data={geoJson}>
      <Layer
        id="careonroad-route-casing"
        type="line"
        source="careonroad-route-source"
        layout={{ 'line-cap': 'round', 'line-join': 'round' }}
        paint={{
          'line-color': '#ffffff',
          'line-width': 8,
          'line-opacity': 0.9,
        }}
      />
      <Layer
        id="careonroad-route-line"
        type="line"
        source="careonroad-route-source"
        layout={{ 'line-cap': 'round', 'line-join': 'round' }}
        paint={{
          'line-color': color,
          'line-width': 4,
          'line-opacity': 0.95,
        }}
      />
    </GeoJSONSource>
  );
}

/**
 * Chip tóm tắt tuyến đường (quãng đường + thời gian).
 *
 * Hiển thị overlay NGOÀI bản đồ. Khi không có dữ liệu -> không render (thay vì
 * render "—" trông như lỗi).
 */
export function RouteSummaryChip({
  distanceMeters,
  durationSeconds,
  loading = false,
}: {
  distanceMeters: number | null | undefined;
  durationSeconds: number | null | undefined;
  loading?: boolean;
}) {
  const colors = useThemeColors();
  const distanceLabel = formatRouteDistanceLabel(distanceMeters);
  const durationLabel = formatRouteDurationLabel(durationSeconds);
  const hasData = distanceLabel !== '—' || durationLabel !== '—';

  if (!loading && !hasData) return null;

  return (
    <View
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: 16,
        top: 16,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: 16,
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
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        <Route size={13} color={colors.primary} strokeWidth={2} />
        <Text style={{ color: colors.foreground, fontSize: 12, fontWeight: '600' }}>
          {distanceLabel}
        </Text>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        <Clock size={13} color={colors.primary} strokeWidth={2} />
        <Text style={{ color: colors.foreground, fontSize: 12, fontWeight: '600' }}>
          {durationLabel}
        </Text>
      </View>
    </View>
  );
}
