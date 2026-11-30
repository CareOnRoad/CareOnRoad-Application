import React from 'react';
import type { ColorValue } from 'react-native';
import { Tabs } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useThemeColors } from '@/contexts/theme-context';
import {
  AlarmClock,
  Bike,
  Bot,
  CalendarPlus,
  Home,
  LucideIcon,
  MapPinned,
  Siren,
  Activity,
  User as UserIcon,
} from 'lucide-react-native';

/**
 * Tabs của Rider - chỉ render Tabs, AppProvider được mount ở layout cha
 * (`app/rider/_layout.tsx`) để tránh nested Provider và đảm bảo state dùng
 * được xuyên suốt cả nhóm rider.
 *
 * - Mỗi tab có icon riêng (lucide) để người dùng nhận diện nhanh.
 * - paddingBottom của tab bar lấy theo bottom safe-area inset (gesture/nav bar),
 *   tránh icon bị che bởi system bar.
 *
 * ⚠️ UI rút gọn (mục 4.19 trong `apps/mobile/AGENTS.md`): rider chỉ có **6 tab**
 * — Trang chủ · Xe của tôi · Bản đồ · Chat AI · Nhắc nhở · Hồ sơ.
 *
 * Tab `map` (Bản đồ) đặt ở **vị trí giữa** để ngón tay chạm tự nhiên, và là
 * entry point cho luồng "tìm tiệm sửa xe gần nhất".
 *
 * Các tab cũ (`rescue`, `tracking`, `schedule`) dùng `options={{ href: null }}`
 * → bị ẩn khỏi tab bar NHƯNG route vẫn còn trong navigator nên deep-link
 * (notification / history) vẫn hoạt động. KHÔNG xoá file màn hình.
 *
 * Cơ chế: expo-router `TabsClient` đọc `options.href`; khi `href == null` nó
 * set `tabBarItemStyle: { display: 'none' }` và `tabBarButton` trả `null`
 * (xem `node_modules/expo-router/build/layouts/TabsClient.js`).
 */
const tabIcons: Record<string, LucideIcon> = {
  index: Home,
  vehicles: Bike,
  map: MapPinned,
  chat: Bot,
  reminders: AlarmClock,
  rescue: Siren,
  tracking: Activity,
  schedule: CalendarPlus,
  profile: UserIcon,
};

function makeTabBarIcon(iconName: keyof typeof tabIcons) {
  const Icon = tabIcons[iconName];
  const TabBarIcon = ({ color, size }: { color: ColorValue; size: number }) => (
    <Icon color={color} size={size} strokeWidth={2} />
  );
  TabBarIcon.displayName = `TabBarIcon_${iconName}`;
  return TabBarIcon;
}

export default function RiderTabsLayout() {
  const insets = useSafeAreaInsets();
  const bottomInset = Math.max(insets.bottom, 0);
  const colors = useThemeColors();

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.mutedForeground,
        tabBarStyle: {
          borderTopColor: colors.border,
          backgroundColor: colors.background,
          paddingTop: 6,
          paddingBottom: 6 + bottomInset,
          height: 60 + bottomInset,
        },
        tabBarLabelStyle: { fontSize: 11, fontWeight: '500', marginTop: 2 },
      }}
    >
      {/* ---- 6 tab chính (luôn hiện) ---- */}
      <Tabs.Screen
        name="index"
        options={{ title: 'Trang chủ', tabBarIcon: makeTabBarIcon('index') }}
      />
      <Tabs.Screen
        name="vehicles"
        options={{ title: 'Xe của tôi', tabBarIcon: makeTabBarIcon('vehicles') }}
      />
      <Tabs.Screen
        name="map"
        options={{ title: 'Bản đồ', tabBarIcon: makeTabBarIcon('map') }}
      />
      <Tabs.Screen
        name="chat"
        options={{ title: 'Chat AI', tabBarIcon: makeTabBarIcon('chat') }}
      />
      <Tabs.Screen
        name="reminders"
        options={{ title: 'Nhắc nhở', tabBarIcon: makeTabBarIcon('reminders') }}
      />
      <Tabs.Screen
        name="profile"
        options={{ title: 'Hồ sơ', tabBarIcon: makeTabBarIcon('profile') }}
      />

      {/* ---- Tab cũ: ẨN khỏi tab bar, route vẫn deep-link được ---- */}
      <Tabs.Screen
        name="rescue"
        options={{
          title: 'Cứu hộ',
          tabBarIcon: makeTabBarIcon('rescue'),
          href: null,
        }}
      />
      <Tabs.Screen
        name="tracking"
        options={{
          title: 'Theo dõi',
          tabBarIcon: makeTabBarIcon('tracking'),
          href: null,
        }}
      />
      <Tabs.Screen
        name="schedule"
        options={{
          title: 'Đặt lịch',
          tabBarIcon: makeTabBarIcon('schedule'),
          href: null,
        }}
      />
    </Tabs>
  );
}
