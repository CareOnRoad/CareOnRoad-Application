import React from 'react';
import type { ColorValue } from 'react-native';
import { Tabs } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useThemeColors } from '@/contexts/theme-context';
import {
  Briefcase,
  CalendarCheck,
  Home,
  Inbox,
  LucideIcon,
  TrendingUp,
  User as UserIcon,
} from 'lucide-react-native';

/**
 * Tabs của Mechanic - chỉ render Tabs, MechanicAppProvider được mount ở layout
 * cha (`app/mechanic/_layout.tsx`).
 *
 * - Mỗi tab có icon riêng (lucide) để người dùng nhận diện nhanh.
 * - paddingBottom của tab bar lấy theo bottom safe-area inset (gesture/nav bar),
 *   tránh icon bị che bởi system bar.
 */
const tabIcons: Record<string, LucideIcon> = {
  index: Home,
  offers: Inbox,
  jobs: Briefcase,
  schedule: CalendarCheck,
  performance: TrendingUp,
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

export default function MechanicTabsLayout() {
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
      <Tabs.Screen
        name="index"
        options={{ title: 'Tổng quan', tabBarIcon: makeTabBarIcon('index') }}
      />
      <Tabs.Screen
        name="offers"
        options={{ title: 'Yêu cầu nhận', tabBarIcon: makeTabBarIcon('offers') }}
      />
      <Tabs.Screen
        name="jobs"
        options={{ title: 'Công việc', tabBarIcon: makeTabBarIcon('jobs') }}
      />
      <Tabs.Screen
        name="performance"
        options={{ title: 'Hiệu suất', tabBarIcon: makeTabBarIcon('performance') }}
      />
      <Tabs.Screen
        name="schedule"
        options={{ title: 'Lịch làm việc', tabBarIcon: makeTabBarIcon('schedule') }}
      />
      <Tabs.Screen
        name="profile"
        options={{ title: 'Hồ sơ', tabBarIcon: makeTabBarIcon('profile') }}
      />
    </Tabs>
  );
}
