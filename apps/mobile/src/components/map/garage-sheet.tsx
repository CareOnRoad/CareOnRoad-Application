/**
 * GarageSheet — bottom sheet hiển thị danh sách tiệm sửa xe gần đó.
 *
 * Cơ chế (Reanimated + react-native-gesture-handler):
 *  - Sheet có 3 snap point: `collapsed` (25% màn hình) / `half` (50%) /
 *    `expanded` (85%). Mặc định là `collapsed` để bản đồ lộ rõ.
 *  - Vuốt (pan) trên vùng thanh kéo để đổi snap point; khi thả tay, vị trí
 *    được PROJECT xuống snap point gần nhất rồi animate về đó.
 *  - Chiều cao sheet thay đổi theo snap point (không phải chiều cao cố
 *    định + translateY), nên trạng thái thu gọn thật sự chỉ chiếm 25% màn
 *    hình thay vì "che một nửa".
 *
 * Vì sao dùng gesture-handler thay vì `PanResponder`?
 *  - Gesture chạy trên UI thread (native), không re-render JS mỗi frame ->
 *    vuốt mượt trên máy yếu, không giật khi danh sách dài.
 *  - `PanResponder` chạy trên JS thread: mỗi frame phải vượt qua bridge.
 *
 * Vì sao `FlatList` chứ không `ScrollView`?
 *  - `ScrollView` dài đè lên `MapView` là anti-pattern của React Native: mỗi
 *    frame phải render lại toàn bộ cây view, gây jank khi vuốt bản đồ.
 *  - `FlatList` chỉ render các item trong viewport.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { ChevronDown, ChevronUp, MapPinOff, TriangleAlert } from 'lucide-react-native';

import { GarageCard } from '@/components/map/garage-card';
import { GarageSheetDragHandle } from '@/components/map/garage-sheet-drag-handle';
import {
  garageSheetHeightFor,
  resolveGarageSheetSummary,
  snapGarageSheet,
  type GarageSheetSnapPoint,
} from '@/components/map/garage-sheet.logic';
import { ActionButton } from '@/components/ui/action-button';
import { useThemeColors } from '@/contexts/theme-context';
import type { NearbyGarage, PlacesProviderStatus } from '@/lib/places-service';

export function GarageSheet({
  garages,
  mechanics = [],
  status,
  statusMessage,
  loading,
  selectedGarageId,
  onSelectGarage,
  onCall,
  onDirections,
  onRetry,
}: {
  garages: NearbyGarage[];
  /** Số thợ CareOnRoad trong bán kính (chỉ dùng cho tiêu đề tóm tắt). */
  mechanics?: { id: string }[];
  status: PlacesProviderStatus | null;
  statusMessage: string | null;
  loading: boolean;
  selectedGarageId: string | null;
  onSelectGarage: (garage: NearbyGarage) => void;
  onCall: (phone: string) => void;
  onDirections: (latitude: number, longitude: number) => void;
  onRetry: () => void;
}) {
  const colors = useThemeColors();
  const { height: screenHeight } = useWindowDimensions();

  const [snapPoint, setSnapPoint] = useState<GarageSheetSnapPoint>('collapsed');

  // Chiều cao hiện tại của sheet (px). Đây là giá trị ANIMATED — chiều cao
  // thật sự thay đổi, không phải translateY trên một container cao cố định.
  const sheetHeight = useSharedValue(
    garageSheetHeightFor('collapsed', screenHeight),
  );

  const animateToSnap = useCallback(
    (next: GarageSheetSnapPoint, velocity = 0) => {
      setSnapPoint(next);
      const target = garageSheetHeightFor(next, screenHeight);
      sheetHeight.value = withSpring(target, {
        damping: 22,
        stiffness: 220,
        mass: 0.8,
        velocity,
      });
    },
    [screenHeight, sheetHeight],
  );

  // Khi màn hình đổi kích thước (xoay ngang, split screen), chiều cao phải
  // được tính lại theo tỉ lệ mới.
  useEffect(() => {
    sheetHeight.value = withTiming(garageSheetHeightFor(snapPoint, screenHeight), {
      duration: 180,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screenHeight]);

  /**
   * Chạm marker trên bản đồ -> garage được chọn -> sheet phải mở rộng để
   * rider thấy ngay thông tin + nút gọi / chỉ đường.
   *
   * Đây là tác vụ "đồng bộ với hệ thống bên ngoài" (shared value của
   * Reanimated), nên effect là chỗ đúng; nhưng `setState` cho `snapPoint` lại
   * gây render lặp. Vì vậy effect chỉ cập nhật shared value + đồng bộ
   * `snapPoint` qua một state đơn giản.
   */
  const lastSelectedGarageId = useRef<string | null>(null);
  useEffect(() => {
    if (selectedGarageId && selectedGarageId !== lastSelectedGarageId.current) {
      lastSelectedGarageId.current = selectedGarageId;
      animateToSnap('expanded');
    }
    if (!selectedGarageId) {
      lastSelectedGarageId.current = null;
    }
  }, [animateToSnap, selectedGarageId]);

  const handleRelease = useCallback(
    (translationY: number, velocity: number) => {
      const next = snapGarageSheet(snapPoint, translationY, screenHeight);
      animateToSnap(next, velocity);
    },
    [animateToSnap, screenHeight, snapPoint],
  );

  const containerStyle = useAnimatedStyle(() => ({
    height: sheetHeight.value,
  }));

  const statusBanner = useMemo(() => {
    // `status === null` nghĩa là chưa có response nào (đang tải lần đầu).
    // `statusMessage` khác null nghĩa là request đã lỗi (network / auth) →
    // phải hiện lỗi + nút thử lại, KHÔNG được rơi vào empty state (FR-007).
    if (!status || status === 'available') {
      if (statusMessage) {
        return {
          title: 'Không tải được dữ liệu bản đồ',
          description: statusMessage,
          showRetry: true,
        };
      }
      return null;
    }
    if (status === 'disabled') {
      return {
        title: 'Tính năng đang được cấu hình',
        description:
          statusMessage ??
          'Chưa cấu hình dịch vụ bản đồ. Danh sách tiệm sửa xe bên ngoài sẽ hiển thị khi dịch vụ sẵn sàng.',
        showRetry: false,
      };
    }
    if (status === 'quota_exceeded') {
      return {
        title: 'Đã hết hạn mức truy vấn',
        description:
          statusMessage ?? 'Dịch vụ bản đồ đã hết hạn mức. Vui lòng thử lại sau ít phút.',
        showRetry: true,
      };
    }
    return {
      title: 'Không tải được dữ liệu bản đồ',
      description:
        statusMessage ??
        'Không tìm được tiệm sửa xe gần đây. Kiểm tra kết nối mạng rồi thử lại.',
      showRetry: true,
    };
  }, [status, statusMessage]);

  const renderItem = useCallback(
    ({ item }: { item: NearbyGarage }) => (
      <GarageCard
        garage={item}
        selected={item.id === selectedGarageId}
        onPress={() => onSelectGarage(item)}
        onCall={onCall}
        onDirections={onDirections}
      />
    ),
    [onCall, onDirections, onSelectGarage, selectedGarageId],
  );

  const summary = useMemo(
    () =>
      resolveGarageSheetSummary({
        garageCount: garages.length,
        mechanicCount: mechanics.length,
        loading,
        hasProviderError: Boolean(statusBanner),
      }),
    [garages.length, loading, mechanics.length, statusBanner],
  );

  const isExpanded = snapPoint === 'expanded';

  return (
    <Animated.View
      style={[
        {
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          borderTopLeftRadius: 24,
          borderTopRightRadius: 24,
          backgroundColor: colors.card,
          borderTopWidth: 1,
          borderColor: colors.border,
          elevation: 12,
          overflow: 'hidden',
        },
        containerStyle,
      ]}
    >
      {/* Vùng kéo: thanh kéo + tiêu đề. Đây là toàn bộ "handle" vuốt được. */}
      <GarageSheetDragHandle
        sheetHeight={sheetHeight}
        screenHeight={screenHeight}
        onRelease={handleRelease}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={summary.title}
        accessibilityHint="Vuốt lên để mở rộng danh sách, vuốt xuống để thu gọn"
        style={{
          paddingTop: 10,
          paddingBottom: 6,
          paddingHorizontal: 16,
          backgroundColor: colors.card,
        }}
      >
          {/* Thanh kéo trực quan */}
          <View
            style={{
              alignSelf: 'center',
              width: 44,
              height: 5,
              borderRadius: 3,
              backgroundColor: colors.border,
              marginBottom: 8,
            }}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              isExpanded ? 'Thu gọn danh sách' : 'Mở rộng danh sách'
            }
            onPress={() => animateToSnap(isExpanded ? 'collapsed' : 'expanded')}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              paddingVertical: 6,
              minHeight: 44,
            }}
          >
            <View style={{ flex: 1 }}>
              <Text
                numberOfLines={1}
                style={{ color: colors.foreground, fontSize: 15, fontWeight: '700' }}
              >
                {summary.title}
              </Text>
              {summary.subtitle ? (
                <Text
                  numberOfLines={1}
                  style={{ color: colors.mutedForeground, fontSize: 12, marginTop: 2 }}
                >
                  {summary.subtitle}
                </Text>
              ) : null}
            </View>
            {isExpanded ? (
              <ChevronDown size={20} color={colors.mutedForeground} strokeWidth={2} />
            ) : (
              <ChevronUp size={20} color={colors.mutedForeground} strokeWidth={2} />
            )}
          </Pressable>
      </GarageSheetDragHandle>

      {statusBanner ? (
        <View style={{ paddingHorizontal: 16, paddingBottom: 8, gap: 8 }}>
          <View
            style={{
              flexDirection: 'row',
              gap: 8,
              alignItems: 'flex-start',
              backgroundColor: `${colors.warning}1A`,
              borderRadius: 14,
              padding: 12,
            }}
          >
            <TriangleAlert size={16} color={colors.warning} strokeWidth={2} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.warning, fontSize: 13, fontWeight: '700' }}>
                {statusBanner.title}
              </Text>
              <Text style={{ color: colors.mutedForeground, fontSize: 12, marginTop: 2 }}>
                {statusBanner.description}
              </Text>
            </View>
          </View>
          {statusBanner.showRetry ? (
            <ActionButton size="sm" variant="outline" onPress={onRetry}>
              Thử lại
            </ActionButton>
          ) : null}
        </View>
      ) : null}

      {garages.length === 0 && !statusBanner ? (
        loading ? (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8 }}>
            <ActivityIndicator color={colors.primary} />
            <Text style={{ color: colors.mutedForeground, fontSize: 12 }}>
              Đang tìm tiệm sửa xe gần đây…
            </Text>
          </View>
        ) : (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8 }}>
            <MapPinOff size={28} color={colors.mutedForeground} strokeWidth={2} />
            <Text style={{ color: colors.foreground, fontSize: 14, fontWeight: '600' }}>
              Không tìm thấy tiệm sửa xe gần đây
            </Text>
            <Text
              style={{
                color: colors.mutedForeground,
                fontSize: 12,
                textAlign: 'center',
                paddingHorizontal: 32,
              }}
            >
              Hãy kéo bản đồ để xem khu vực khác rồi bấm “Tìm lại khu vực này”.
            </Text>
          </View>
        )
      ) : (
        <FlatList
          data={garages}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          contentContainerStyle={{ padding: 16, paddingTop: 4, gap: 10 }}
          showsVerticalScrollIndicator={false}
          ItemSeparatorComponent={() => <View style={{ height: 10 }} />}
        />
      )}

      {loading ? (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            height: 2,
            backgroundColor: colors.primary,
          }}
        />
      ) : null}
    </Animated.View>
  );
}
