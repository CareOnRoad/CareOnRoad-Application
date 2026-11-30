/**
 * Map permission state machine.
 *
 * The Map tab must never assume the location permission is granted. This
 * module turns the raw `expo-location` permission + capture errors into a
 * small, explicit state that the UI can render directly.
 *
 * States:
 *  - `unknown`      : chưa kiểm tra (đang khởi tạo).
 *  - `undetermined` : user chưa từng được hỏi -> được hỏi khi bấm nút.
 *  - `granted`      : đã cấp quyền -> có thể lấy vị trí.
 *  - `denied`       : đã từ chối -> hướng dẫn mở cài đặt hệ thống.
 *  - `unavailable`  : quyền ok nhưng thiết bị không lấy được toạ độ (GPS tắt,
 *                    trong nhà, ...) -> cho phép thử lại.
 */
import * as Location from 'expo-location';
import { Linking } from 'react-native';

import { LocationCaptureError } from '@/lib/location-service';

export type MapPermissionState =
  | 'unknown'
  | 'undetermined'
  | 'granted'
  | 'denied'
  | 'unavailable';

export type MapPosition = {
  latitude: number;
  longitude: number;
  accuracy?: number;
};

/**
 * Đọc trạng thái quyền hiện tại mà KHÔNG hiện dialog.
 *
 * `undetermined` = hệ điều hành chưa từng hỏi user (nên được hỏi khi user
 * bấm nút chủ động, không tự động hỏi lúc mở màn hình).
 */
export async function describePermissionState(): Promise<MapPermissionState> {
  try {
    const { status } = await Location.getForegroundPermissionsAsync();
    if (status === 'granted') return 'granted';
    if (status === 'denied') return 'denied';
    return 'undetermined';
  } catch {
    return 'unknown';
  }
}

/**
 * Hỏi quyền foreground.
 *
 * - Đã granted -> trả `granted` ngay, KHÔNG hiện dialog.
 * - `undetermined` -> hiện dialog system 1 lần.
 * - `denied` -> KHÔNG hỏi lại (hệ điều hành sẽ trả về `denied` ngay), trả
 *   `denied` để UI hướng dẫn mở cài đặt.
 */
export async function requestMapPermission(): Promise<MapPermissionState> {
  const current = await describePermissionState();
  if (current === 'granted') return 'granted';
  if (current === 'denied') return 'denied';
  try {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status === 'granted') return 'granted';
    if (status === 'denied') return 'denied';
    return 'undetermined';
  } catch {
    return 'unknown';
  }
}

/**
 * Mở cài đặt vị trí của hệ điều hành.
 */
export async function openMapSettings(): Promise<void> {
  try {
    await Linking.openSettings();
  } catch {
    // ignore - user tự mở
  }
}

/**
 * Chuyển lỗi bắt vị trí thành trạng thái hiển thị được.
 *
 * `PERMISSION_DENIED` -> `denied` (cần mở cài đặt).
 * `LOCATION_UNAVAILABLE` / `TIMEOUT` -> `unavailable` (cho phép thử lại).
 */
export function resolveMapErrorState(error: unknown): MapPermissionState {
  if (error instanceof LocationCaptureError) {
    if (error.code === 'PERMISSION_DENIED') return 'denied';
    if (error.code === 'PERMISSION_UNDETERMINED') return 'undetermined';
    return 'unavailable';
  }
  return 'unavailable';
}
