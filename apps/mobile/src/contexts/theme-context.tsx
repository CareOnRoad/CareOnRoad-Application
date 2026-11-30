import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';

import AsyncStorage from '@react-native-async-storage/async-storage';
import { useColorScheme } from 'nativewind';

import { themePalettes, type ThemeColors, type ThemeScheme } from '@/lib/theme-tokens';

/**
 * Theme context — quản lý chế độ sáng/tối của app.
 *
 * Ba chế độ:
 *  - `system`: theo hệ điều hành (mặc định).
 *  - `light`: ép sáng.
 *  - `dark`: ép tối.
 *
 * Cơ chế hoạt động:
 *  1. Lựa chọn được lưu vào AsyncStorage (`careonroad.theme.mode`).
 *  2. Khi mount, đọc lựa chọn và áp dụng qua `useColorScheme().setColorScheme()`.
 *     NativeWind yêu cầu `darkMode: 'class'` mới cho phép set thủ công.
 *  3. `setColorScheme` gọi xuống `Appearance.setColorScheme()` của React Native →
 *     Android `AppCompatDelegate.setDefaultNightMode(...)` → activity nhận
 *     `onConfigurationChanged` → native phát event `appearanceChanged` →
 *     `react-native-css-interop` đổi giá trị CSS variables và re-render.
 *
 * Vì vậy đổi theme KHÔNG cần restart app.
 *
 * ⚠️ Android bắt buộc dùng theme `DayNight` (xem `android/app/src/main/res/
 * values/styles.xml`) — nếu theme là `Light` cố định thì hệ thống không đổi
 * configuration nên event không được phát và app không chuyển màu.
 */

export type ThemePreference = 'system' | 'light' | 'dark';

const THEME_STORAGE_KEY = 'careonroad.theme.mode';

interface ThemeContextValue {
  /** Lựa chọn của user (system / light / dark). */
  preference: ThemePreference;
  /** Scheme đang hiệu lực sau khi áp dụng lựa chọn. */
  scheme: ThemeScheme;
  /** true khi scheme đang hiệu lực là dark. */
  isDark: boolean;
  /** Bảng màu hex runtime (khớp `app/global.css`). Dùng cho icon lucide. */
  colors: ThemeColors;
  /** Đổi lựa chọn và lưu lại. */
  setPreference: (next: ThemePreference) => void;
  /** Đảo giữa light/dark (dùng cho nút bật/tắt nhanh). */
  toggle: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function isThemePreference(value: unknown): value is ThemePreference {
  return value === 'system' || value === 'light' || value === 'dark';
}

/**
 * Hook lấy bảng màu hex runtime theo scheme ĐANG HIỆU LỰC.
 *
 * Không cần `ThemeProvider` — nó đọc trực tiếp color scheme của NativeWind nên
 * dùng được ở bất kỳ component nào, kể cả component nằm ngoài provider.
 *
 * Dùng cho màu KHÔNG thể dùng className:
 *   const colors = useThemeColors();
 *   <Bell size={18} color={colors.foreground} />
 */
export function useThemeColors(): ThemeColors {
  const { colorScheme } = useColorScheme();
  const scheme: ThemeScheme = colorScheme === 'dark' ? 'dark' : 'light';
  return themePalettes[scheme];
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [preference, setPreferenceState] = useState<ThemePreference>('system');
  const [hydrated, setHydrated] = useState(false);

  // `useColorScheme` của NativeWind trả về scheme ĐANG HIỆU LỰC (đã áp dụng
  // lựa chọn của user + hệ thống) và cũng cung cấp `setColorScheme`.
  const { colorScheme, setColorScheme } = useColorScheme();
  const scheme: ThemeScheme = colorScheme === 'dark' ? 'dark' : 'light';
  const isDark = scheme === 'dark';

  // =========================================================
  // Hydrate lựa chọn đã lưu
  // =========================================================
  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const stored = await AsyncStorage.getItem(THEME_STORAGE_KEY);
        if (!cancelled && isThemePreference(stored)) {
          setPreferenceState(stored);
        }
      } catch {
        // Storage lỗi → giữ 'system'.
      } finally {
        if (!cancelled) setHydrated(true);
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  // =========================================================
  // Áp dụng lựa chọn lên hệ thống
  //
  // Chỉ chạy SAU khi hydrate xong, nếu không app sẽ nháy về `system` trước
  // khi đọc được lựa chọn đã lưu (với user chọn dark thì thấy flash sáng).
  // =========================================================
  useEffect(() => {
    if (!hydrated) return;
    setColorScheme(preference);
  }, [hydrated, preference, setColorScheme]);

  const setPreference = useCallback((next: ThemePreference) => {
    setPreferenceState(next);
    void AsyncStorage.setItem(THEME_STORAGE_KEY, next).catch(() => {
      // Không lưu được cũng không chặn việc đổi theme trong phiên hiện tại.
    });
  }, []);

  const toggle = useCallback(() => {
    setPreference(scheme === 'dark' ? 'light' : 'dark');
  }, [scheme, setPreference]);

  const value = useMemo<ThemeContextValue>(
    () => ({
      preference,
      scheme,
      isDark,
      colors: themePalettes[scheme],
      setPreference,
      toggle,
    }),
    [preference, scheme, isDark, setPreference, toggle],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

/**
 * Hook đầy đủ (preference + toggle + màu).
 *
 * Yêu cầu `ThemeProvider` ở trên. Dùng trong màn hình Settings/profile.
 */
export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used within ThemeProvider');
  return ctx;
}
