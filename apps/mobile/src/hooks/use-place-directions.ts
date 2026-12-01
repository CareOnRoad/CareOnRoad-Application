/**
 * usePlaceDirections — hook quản lý tuyến đường chỉ đường trên Map tab.
 *
 * Trách nhiệm:
 *  - Gọi backend `GET /api/v1/places/directions` cho cặp toạ độ rider -> garage.
 *  - Bảo vệ khỏi race condition: response cũ KHÔNG được ghi đè kết quả mới.
 *  - Phân biệt "chưa chọn garage" / "đang tải" / "có tuyến" / "provider lỗi".
 *
 * Lỗi provider KHÔNG phải lỗi mạng: backend trả HTTP 200 với
 * `provider_status` khác `available` và `provider_message` tiếng Việt an toàn.
 * Hook expose `providerMessage` để UI hiển thị đúng, không tự chế thông điệp.
 */
import { useCallback, useMemo, useRef, useState } from 'react';

import { ApiError } from '@/lib/api';
import {
  fetchPlaceDirections,
  type PlaceDirectionsResult,
} from '@/lib/place-directions-service';

export interface UsePlaceDirectionsOptions {
  /** Toạ độ rider hiện tại. `null` khi chưa lấy được vị trí. */
  origin: { latitude: number; longitude: number } | null;
}

export interface UsePlaceDirectionsReturn {
  /** Tuyến đường hiện tại (null khi chưa có hoặc provider lỗi). */
  directions: PlaceDirectionsResult | null;
  /** Đang tải tuyến đường. */
  loading: boolean;
  /** Thông điệp lỗi (mạng hoặc provider) để hiển thị. */
  error: string | null;
  /** Thông điệp provider cụ thể, từ backend. */
  providerMessage: string | null;
  /** Xoá tuyến đường (khi rider bỏ chọn garage). */
  clear: () => void;
  /** Tải tuyến đường tới garage đã chọn. */
  load: (destination: { latitude: number; longitude: number }) => Promise<void>;
}

export function usePlaceDirections(
  options: UsePlaceDirectionsOptions,
): UsePlaceDirectionsReturn {
  const { origin } = options;
  const [directions, setDirections] = useState<PlaceDirectionsResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [providerMessage, setProviderMessage] = useState<string | null>(null);

  /**
   * Sequence guard: chỉ request mới nhất được commit kết quả. Rider có thể
   * bấm chọn garage A rồi garage B nhanh; response của A đến muộn không được
   * ghi đè tuyến đường của B.
   */
  const requestSeqRef = useRef(0);

  const clear = useCallback(() => {
    requestSeqRef.current += 1;
    setDirections(null);
    setError(null);
    setProviderMessage(null);
    setLoading(false);
  }, []);

  const load = useCallback(
    async (destination: { latitude: number; longitude: number }) => {
      if (!origin) return;
      const seq = ++requestSeqRef.current;
      setLoading(true);
      setError(null);
      setProviderMessage(null);
      try {
        const res = await fetchPlaceDirections({
          fromLatitude: origin.latitude,
          fromLongitude: origin.longitude,
          toLatitude: destination.latitude,
          toLongitude: destination.longitude,
        });
        if (seq !== requestSeqRef.current) return;
        setDirections(res);
        if (res.provider_status !== 'available') {
          setProviderMessage(res.provider_message);
        }
      } catch (e) {
        if (seq !== requestSeqRef.current) return;
        setDirections(null);
        setError(
          e instanceof ApiError
            ? e.message
            : e instanceof Error
              ? e.message
              : 'Không thể tải tuyến đường.',
        );
      } finally {
        if (seq === requestSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [origin],
  );

  return useMemo<UsePlaceDirectionsReturn>(
    () => ({ directions, loading, error, providerMessage, clear, load }),
    [directions, loading, error, providerMessage, clear, load],
  );
}
