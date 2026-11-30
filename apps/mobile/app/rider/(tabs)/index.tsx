import React from 'react';
import { Image, Pressable, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import {
  ArrowRight,
  Bike,
  Bot,
  CalendarPlus,
  ChevronRight,
  LucideIcon,
  ShieldCheck,
  Wrench,
} from 'lucide-react-native';

import { useApp } from '@/contexts/app-context';
import { useAuth } from '@/contexts/auth-context';
import { AppHeader } from '@/components/ui/app-header';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { HeroCard } from '@/components/ui/hero-card';
import { NotificationBell } from '@/components/ui/notification-bell';
import { ScreenScroll } from '@/components/ui/screen-scroll';
import { SectionHeader } from '@/components/ui/form';
import { StatTile } from '@/components/ui/stat-tile';
import { formatDdMmYyyyHHmm } from '@/lib/format';
import { deriveStatus } from '@/lib/reminders-service';
import { planLabel } from '@/lib/subscriptions-service';
import { useThemeColors } from '@/contexts/theme-context';

type QuickAction = {
  id: string;
  label: string;
  icon: LucideIcon;
  tone: 'primary' | 'success' | 'warning';
  href: string;
};

/**
 * Quick actions của Home (UI rút gọn — mục 4.19 trong `apps/mobile/AGENTS.md`).
 *
 * Cứu hộ / theo dõi / đặt lịch KHÔNG còn entry point trong UI rider → chỉ còn
 * 4 ô: Xe của tôi · Chat AI · Nhắc nhở · Gói của tôi.
 */
const quickActions: QuickAction[] = [
  {
    id: 'vehicles',
    label: 'Xe của tôi',
    icon: Bike,
    tone: 'success',
    href: '/rider/(tabs)/vehicles',
  },
  {
    id: 'chat',
    label: 'Chat AI',
    icon: Bot,
    tone: 'primary',
    href: '/rider/(tabs)/chat',
  },
  {
    id: 'reminders',
    label: 'Nhắc nhở',
    icon: CalendarPlus,
    tone: 'warning',
    href: '/rider/(tabs)/reminders',
  },
  {
    id: 'plans',
    label: 'Gói của tôi',
    icon: ShieldCheck,
    tone: 'primary',
    href: '/rider/plans',
  },
];

/** `fg` là TÊN TOKEN — giá trị hex lấy runtime từ `useThemeColors()`. */
const toneStyles: Record<QuickAction['tone'], { bg: string; fg: string }> = {
  primary: { bg: 'bg-primary/10', fg: 'primary' },
  success: { bg: 'bg-success/10', fg: 'success' },
  warning: { bg: 'bg-warning/15', fg: 'warning' },
};

/**
 * HomeScreen - dashboard cho rider (UI rút gọn).
 *
 * Layout:
 *  1. AppHeader: "Trang chủ" + greeting theo giờ.
 *  2. Hero card: lời chào + CTA nâng cấp gói.
 *  3. Stats cards tổng quan: tổng xe, dịch vụ đã làm, nhắc nhở bật.
 *  4. Quick actions grid 2x2 - 4 chức năng chính.
 *  5. Maintenance reminder card - lấy xe sắp đến hạn bảo dưỡng gần nhất.
 *
 * KHÔNG có: banner "yêu cầu đang chạy", section "Dịch vụ gần đây", promo CARE30.
 */
export default function HomeScreen() {
  const colors = useThemeColors();
  const {
    user: appUser,
    vehicles,
    services,
    reminders,
    unreadCount: unread,
    reloadNotifications,
    reloadReminders,
  } = useApp();
  const { user: authUser, refreshActor } = useAuth();

  // Khi Home được focus lại (sau khi đọc notification, đổi gói, v.v.) → reload.
  useFocusEffect(
    React.useCallback(() => {
      void reloadNotifications();
      void reloadReminders();
      // Gói có thể đổi ở màn "Gói của tôi" (thanh toán) → đồng bộ lại
      // để badge ở hero card hiện đúng gói hiện tại.
      void refreshActor();
    }, [reloadNotifications, reloadReminders, refreshActor]),
  );

  // Ưu tiên tên từ auth session, fallback empty.
  const displayName = authUser?.name ?? appUser.name;
  const displayAvatar = authUser?.avatar ?? appUser.avatar;
  // Gói hiện tại — dùng cho CTA nâng cấp ở hero card.
  const currentPlan = authUser?.planCode ?? 'free';

  // Reminder gần nhất (chưa hoàn thành và enabled) – sắp theo next_due_at.
  const upcomingReminder = reminders
    .filter((r) => deriveStatus(r) !== 'disabled')
    .sort(
      (a, b) =>
        new Date(a.next_due_at).getTime() - new Date(b.next_due_at).getTime(),
    )[0];
  const upcomingVehicle = upcomingReminder
    ? vehicles.find((v) => v.id === upcomingReminder.motorcycle_id)
    : null;

  return (
    <View className="flex-1 bg-background">
      <AppHeader
        title="Trang chủ"
        subtitle={greeting()}
        right={
          <View className="flex-row items-center gap-2">
            <NotificationBell
              count={unread}
              onPress={() => router.push('/rider/notifications')}
            />
            <Pressable
              onPress={() => router.push('/rider/(tabs)/profile')}
              accessibilityLabel="Mở hồ sơ"
              className="size-9 overflow-hidden rounded-full bg-secondary"
            >
              {displayAvatar ? (
                <Image source={{ uri: displayAvatar }} className="size-full" resizeMode="cover" />
              ) : (
                <View className="size-full items-center justify-center">
                  <Text className="text-sm font-bold text-foreground">
                    {displayName.charAt(0).toUpperCase()}
                  </Text>
                </View>
              )}
            </Pressable>
          </View>
        }
      />
      <ScreenScroll>
        {/* Hero greeting card */}
        <HeroCard>
          <View className="flex-row items-center justify-between">
            <View className="flex-1">
              <Text className="text-sm text-on-navy/70">Xin chào,</Text>
              <Text className="mt-0.5 text-2xl font-bold text-on-navy">{displayName}</Text>
              <Text className="mt-1 text-xs text-on-navy/60">Sẵn sàng cho hành trình hôm nay?</Text>
            </View>
            <View className="size-14 items-center justify-center rounded-2xl bg-brand-blue">
              <Bike size={28} color={colors.primaryForeground} />
            </View>
          </View>
          <Pressable
            onPress={() => router.push('/rider/plans')}
            accessibilityRole="button"
            accessibilityLabel="Xem và nâng cấp gói của bạn"
            className="mt-4 flex-row items-center gap-2 rounded-2xl bg-white/10 px-3 py-2.5 active:bg-white/20"
          >
            <ShieldCheck size={16} color={colors.mint} />
            <Text className="flex-1 text-xs font-medium text-on-navy">
              CareOnRoad Plus · hỗ trợ 24/7
            </Text>
            <Text className="text-xs font-semibold text-on-navy">
              {currentPlan === 'free' ? 'Nâng cấp' : planLabel(currentPlan)}
            </Text>
            <ChevronRight size={14} color={colors.mint} />
          </Pressable>
        </HeroCard>

        {/* Quick stats */}
        <View className="mt-5">
          <SectionHeader title="Tổng quan" />
          <View className="flex-row gap-3">
            <StatTile
              icon={Bike}
              tone="blue"
              label="Xe đã đăng ký"
              value={vehicles.length.toString()}
            />
            <StatTile
              icon={Wrench}
              tone="green"
              label="Dịch vụ hoàn thành"
              value={services.length.toString()}
            />
            <StatTile
              icon={CalendarPlus}
              tone="amber"
              label="Nhắc nhở bật"
              value={reminders.filter((r) => deriveStatus(r) === 'active').length.toString()}
            />
          </View>
        </View>

        {/* Quick actions */}
        <View className="mt-6">
          <SectionHeader title="Hành động nhanh" subtitle="Bắt đầu yêu cầu chỉ với 1 chạm" />
          <View className="flex-row flex-wrap gap-3">
            {quickActions.map((a) => {
              const Icon = a.icon;
              const tone = toneStyles[a.tone];
              const toneColor = colors[tone.fg as keyof typeof colors];
              return (
                <Pressable
                  key={a.id}
                  accessibilityRole="button"
                  accessibilityLabel={a.label}
                  onPress={() => router.push(a.href as never)}
                  className="w-[48%] active:scale-[0.97]"
                >
                  <Card className="p-4">
                    <View
                      className="mb-3 size-12 items-center justify-center rounded-2xl"
                      style={{ backgroundColor: `${toneColor}1a` }}
                    >
                      <Icon size={22} color={toneColor} />
                    </View>
                    <Text className="text-sm font-semibold leading-tight text-foreground">
                      {a.label}
                    </Text>
                    <View className="mt-2 flex-row items-center gap-1">
                      <Text className="text-xs font-medium" style={{ color: toneColor }}>
                        Mở
                      </Text>
                      <ArrowRight size={12} color={toneColor} />
                    </View>
                  </Card>
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* Maintenance reminder */}
        {upcomingReminder && (
          <View className="mt-6">
            <SectionHeader
              title="Nhắc bảo dưỡng"
              action="Quản lý"
              onAction={() => router.push('/rider/(tabs)/reminders')}
            />
            <Card>
              <View className="flex-row items-center gap-3 p-4">
                <View className="size-12 shrink-0 items-center justify-center rounded-2xl bg-warning/15">
                  <Wrench size={24} color={colors.warning} />
                </View>
                <View className="min-w-0 flex-1">
                  <Text className="font-semibold leading-tight text-foreground">
                    {upcomingReminder.title}
                  </Text>
                  <Text className="mt-0.5 text-xs text-muted-foreground">
                    {formatDdMmYyyyHHmm(upcomingReminder.next_due_at)}
                    {upcomingVehicle ? ` · ${upcomingVehicle.name}` : ''}
                  </Text>
                </View>
                <Badge tone="amber">
                  <Text className="text-xs font-semibold text-warning">Sắp đến</Text>
                </Badge>
              </View>
            </Card>
          </View>
        )}
      </ScreenScroll>
    </View>
  );
}

function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 5) return 'Chúc bạn ngủ ngon';
  if (hour < 12) return 'Chào buổi sáng';
  if (hour < 18) return 'Chào buổi chiều';
  return 'Chào buổi tối';
}
