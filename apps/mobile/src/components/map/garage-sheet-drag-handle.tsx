/**
 * Vùng kéo (drag handle) của garage sheet.
 *
 * Tách thành component riêng vì gesture của `react-native-gesture-handler`
 * phải được tạo trong phạm vi component (không đưa vào `useMemo` ở component
 * cha). Cách này cũng giữ cho `GarageSheet` gọn: component cha lo trạng thái
 * snap point, component con lo "bám theo ngón tay".
 *
 * Shared value `sheetHeight` được truyền xuống để cả hai cùng điều khiển
 * chiều cao thật của sheet.
 */
import React, { useMemo } from 'react';
import { View, type ViewProps } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { runOnJS, type SharedValue } from 'react-native-reanimated';

import { garageSheetHeightFor } from '@/components/map/garage-sheet.logic';

export function GarageSheetDragHandle({
  sheetHeight,
  screenHeight,
  onRelease,
  children,
  ...viewProps
}: ViewProps & {
  sheetHeight: SharedValue<number>;
  screenHeight: number;
  /** Gọi khi người dùng thả tay, kèm khoảng dịch và vận tốc. */
  onRelease: (translationY: number, velocityY: number) => void;
}) {
  // Chiều cao tại thời điểm bắt đầu vuốt.
  const dragStartHeight = useMemo(() => ({ value: 0 }), []);

  const panGesture = useMemo(() => {
    const max = garageSheetHeightFor('expanded', screenHeight);
    const min = garageSheetHeightFor('collapsed', screenHeight);

    return Gesture.Pan()
      .onStart(() => {
        dragStartHeight.value = sheetHeight.value;
      })
      .onUpdate((event) => {
        // Vuốt lên -> sheet cao hơn (translationY âm).
        const next = dragStartHeight.value - event.translationY;
        sheetHeight.value = Math.min(Math.max(next, min), max);
      })
      .onEnd((event) => {
        runOnJS(onRelease)(event.translationY, event.velocityY);
      });
    // `dragStartHeight` là object bất biến nên không cần nằm trong deps.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screenHeight, sheetHeight, onRelease]);

  return (
    <GestureDetector gesture={panGesture}>
      <View {...viewProps}>{children}</View>
    </GestureDetector>
  );
}
