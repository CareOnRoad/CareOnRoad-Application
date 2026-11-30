/**
 * MapPermissionGate — UI cho 4 trạng thái quyền vị trí của Map tab.
 *
 * - `unknown`      : đang kiểm tra quyền -> spinner.
 * - `undetermined` : chưa từng được hỏi -> giải thích + nút "Cho phép vị trí".
 * - `denied`       : đã từ chối -> hướng dẫn mở cài đặt hệ thống + nút "Thử lại".
 * - `unavailable`  : quyền ok nhưng không lấy được toạ độ -> nút "Thử lại".
 *
 * Gate KHÔNG tự hỏi quyền khi mount — user phải bấm nút chủ động sau khi đọc
 * giải thích. Đây là yêu cầu của FR-002.
 */
import React from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { MapPin, MapPinOff, MapPinned, ShieldAlert } from 'lucide-react-native';

import { ActionButton } from '@/components/ui/action-button';
import { EmptyState } from '@/components/ui/empty-state';
import { useThemeColors } from '@/contexts/theme-context';
import type { MapPermissionState } from '@/lib/map-permissions';

export function MapPermissionGate({
  state,
  onRequestPermission,
  onOpenSettings,
  onRetry,
  mapConfigured = true,
}: {
  state: MapPermissionState;
  onRequestPermission: () => void;
  onOpenSettings: () => void;
  onRetry: () => void;
  /**
   * `false` khi `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` chưa được cấu hình -> bản đồ
   * sẽ hiện lưới trắng. Ta hiện trạng thái "chưa cấu hình" thay vì bản đồ
   * trống (FR-020).
   */
  mapConfigured?: boolean;
}) {
  const colors = useThemeColors();

  if (state === 'unknown') {
    return (
      <View className="flex-1 items-center justify-center bg-background">
        <ActivityIndicator color={colors.primary} />
        <Text className="mt-3 text-sm text-muted-foreground">Đang kiểm tra quyền vị trí…</Text>
      </View>
    );
  }

  if (!mapConfigured) {
    return (
      <View className="flex-1 items-center justify-center bg-background px-5">
        <EmptyState
          icon={MapPinned}
          tone="neutral"
          title="Bản đồ đang được cấu hình"
          description="Tính năng bản đồ chưa được bật trên bản dựng này. Danh sách tiệm sửa xe gần đây vẫn có thể xem ở tab khác khi dịch vụ sẵn sàng."
        />
      </View>
    );
  }

  if (state === 'undetermined') {
    return (
      <View className="flex-1 items-center justify-center bg-background px-5">
        <EmptyState
          icon={MapPin}
          tone="primary"
          title="Cho phép truy cập vị trí"
          description="CareOnRoad dùng vị trí của bạn để hiển thị bản đồ và tìm tiệm sửa xe, gara gần nhất. Vị trí chỉ được gửi lên máy chủ khi bạn mở tab Bản đồ và không được lưu lại."
          action={
            <ActionButton fullWidth onPress={onRequestPermission}>
              Cho phép vị trí
            </ActionButton>
          }
        />
      </View>
    );
  }

  if (state === 'denied') {
    return (
      <View className="flex-1 items-center justify-center bg-background px-5">
        <EmptyState
          icon={ShieldAlert}
          tone="warning"
          title="Đã bị từ chối quyền vị trí"
          description="Bạn cần cấp quyền vị trí trong cài đặt hệ thống để dùng tab Bản đồ. Sau khi bật lại quyền, hãy quay lại app và bấm Thử lại."
          action={
            <View className="gap-2">
              <ActionButton fullWidth onPress={onOpenSettings}>
                Mở cài đặt hệ thống
              </ActionButton>
              <ActionButton fullWidth variant="outline" onPress={onRetry}>
                Thử lại
              </ActionButton>
            </View>
          }
        />
      </View>
    );
  }

  if (state === 'unavailable') {
    return (
      <View className="flex-1 items-center justify-center bg-background px-5">
        <EmptyState
          icon={MapPinOff}
          tone="warning"
          title="Không lấy được vị trí hiện tại"
          description="Hãy bật GPS và thử lại. Nếu vẫn không được, hãy di chuyển ra ngoài trời hoặc tắt mở chế độ tiết kiệm pin."
          action={
            <ActionButton fullWidth onPress={onRetry}>
              Thử lại
            </ActionButton>
          }
        />
      </View>
    );
  }

  return null;
}
