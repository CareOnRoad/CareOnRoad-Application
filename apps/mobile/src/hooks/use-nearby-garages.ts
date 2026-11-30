/**
 * useNearbyGarages — hook quản lý toàn bộ state của Map tab.
 *
 * Trách nhiệm:
 *  - Kiểm tra + xin quyền vị trí (không tự hỏi lúc mount).
 *  - Lấy vị trí hiện tại.
 *  - Gọi backend tìm tiệm sửa xe + thợ CareOnRoad gần đó.
 *  - Bảo vệ khỏi race condition: response cũ KHÔNG được ghi đè kết quả mới.
 *
 * Hook KHÔNG tự lưu trạng thái xuống storage — toạ độ rider không được
 * persist (xem `spec.md` FR-023).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';

import { ApiError } from '@/lib/api';
import {
  describePermissionState,
  requestMapPermission,
  resolveMapErrorState,
  type MapPermissionState,
  type MapPosition,
} from '@/lib/map-permissions';
import { captureCurrentLocation } from '@/lib/location-service';
import {
  DEFAULT_SEARCH_RADIUS_METERS,
  fetchNearbyGarages,
  type NearbyGarageResult,
} from '@/lib/places-service';

export interface UseNearbyGaragesOptions {
  /** Bán kính tìm kiếm (mét). Mặc định 3000. */
  radiusMeters?: number;
}

export interface UseNearbyGaragesReturn {
  permissionState: MapPermissionState;
  position: MapPosition | null;
  result: NearbyGarageResult | null;
  loading: boolean;
  error: string | null;
  /** Mở cài đặt vị trí của hệ điều hành. */
  openSettings: () => Promise<void>;
  /** Xin quyền (nếu chưa quyết định) rồi lấy vị trí + tìm kiếm. */
  requestPermissionAndLoad: () => Promise<void>;
  /** Thử lại lấy vị trí + tìm kiếm (dùng cho nút "Thử lại"). */
  retry: () => Promise<void>;
  /** Tìm lại theo toạ độ đang xem trên bản đồ. */
  refreshAt: (center: { latitude: number; longitude: number }) => Promise<void>;
}

export function useNearbyGarages(
  options: UseNearbyGaragesOptions = {},
): UseNearbyGaragesReturn {
  const radiusMeters = options.radiusMeters ?? DEFAULT_SEARCH_RADIUS_METERS;

  const [permissionState, setPermissionState] = useState<MapPermissionState>('unknown');
  const [position, setPosition] = useState<MapPosition | null>(null);
  const [result, setResult] = useState<NearbyGarageResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /**
   * Sequence guard: chỉ request mới nhất được commit kết quả. Người dùng có
   * thể kéo bản đồ rồi bấm "tìm lại khu vực này" nhiều lần; response cũ đến
   * muộn không được ghi đè kết quả mới hơn.
   */
  const requestSeqRef = useRef(0);

  const load = useCallback(
    async (center: { latitude: number; longitude: number }) => {
      const seq = ++requestSeqRef.current;
      setLoading(true);
      try {
        const res = await fetchNearbyGarages({
          latitude: center.latitude,
          longitude: center.longitude,
          radius: radiusMeters,
        });
        if (seq !== requestSeqRef.current) return;
        setResult(res);
        if (res.provider_status !== 'available') {
          setError(res.provider_message);
        } else {
          setError(null);
        }
      } catch (e) {
        if (seq !== requestSeqRef.current) return;
        setError(
          e instanceof ApiError
            ? e.message
            : e instanceof Error
              ? e.message
              : 'Không thể tìm tiệm sửa xe gần đây.',
        );
      } finally {
        if (seq === requestSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [radiusMeters],
  );

  const captureAndLoad = useCallback(async () => {
    try {
      const loc = await captureCurrentLocation();
      const next = { latitude: loc.latitude, longitude: loc.longitude };
      setPosition(next);
      setPermissionState('granted');
      await load(next);
    } catch (e) {
      setPermissionState(resolveMapErrorState(e));
      setError(
        e instanceof Error ? e.message : 'Không lấy được vị trí hiện tại.',
      );
    }
  }, [load]);

  const requestPermissionAndLoad = useCallback(async () => {
    setError(null);
    const next = await requestMapPermission();
    setPermissionState(next);
    if (next === 'granted') {
      await captureAndLoad();
      return;
    }
    if (next === 'denied') {
      setError(
        'Bạn cần cấp quyền vị trí để xem bản đồ. Mở cài đặt hệ thống để cấp quyền.',
      );
    }
  }, [captureAndLoad]);

  const retry = useCallback(async () => {
    setError(null);
    await captureAndLoad();
  }, [captureAndLoad]);

  const refreshAt = useCallback(
    async (center: { latitude: number; longitude: number }) => {
      await load(center);
    },
    [load],
  );

  const openSettings = useCallback(async () => {
    const { openMapSettings } = await import('@/lib/map-permissions');
    await openMapSettings();
  }, []);

  // Kiểm tra trạng thái quyền khi mount. KHÔNG hỏi quyền tự động — user phải
  // bấm nút chủ động sau khi đọc giải thích.
  useEffect(() => {
    let cancelled = false;
    void describePermissionState().then((state) => {
      if (cancelled) return;
      setPermissionState(state);
      if (state === 'granted') {
        void captureAndLoad();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [captureAndLoad]);

  // Rider có thể đã di chuyển + đã ở khu vực khác khi quay lại tab Bản đồ.
  // Reload khi tab được focus lại (nhưng không spam: backend cache 10 phút, và BE
  // chỉ gọi provider khi cache miss).
  useFocusEffect(
    useCallback(() => {
      void describePermissionState().then((state) => {
        if (state !== 'granted') return;
        void captureAndLoad();
      });
    }, [captureAndLoad]),
  );

  return useMemo<UseNearbyGaragesReturn>(
    () => ({
      permissionState,
      position,
      result,
      loading,
      error,
      openSettings,
      requestPermissionAndLoad,
      retry,
      refreshAt,
    }),
    [
      permissionState,
      position,
      result,
      loading,
      error,
      openSettings,
      requestPermissionAndLoad,
      retry,
      refreshAt,
    ],
  );
}
