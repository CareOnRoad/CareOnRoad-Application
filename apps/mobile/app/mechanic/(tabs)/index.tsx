import React from 'react';
import { Image, Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import {
  ArrowRight,
  Bell,
  CheckCircle2,
  Circle,
  Clock,
  Star,
  Wrench,
} from 'lucide-react-native';

import { useMechanicApp } from '@/contexts/mechanic-app-context';
import { useAuth } from '@/contexts/auth-context';
import { useNotifications } from '@/hooks/use-notifications';
import { ActionButton } from '@/components/ui/action-button';
import { AppHeader } from '@/components/ui/app-header';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { HeroCard } from '@/components/ui/hero-card';
import { NotificationBell } from '@/components/ui/notification-bell';
import { ScreenScroll } from '@/components/ui/screen-scroll';
import { SectionHeader } from '@/components/ui/form';
import { StatTile } from '@/components/ui/stat-tile';
import { EarningsCard } from '@/components/mechanic/cards/earnings-card';
import { JobCard } from '@/components/mechanic/cards/job-card';
import { useThemeColors } from '@/contexts/theme-context';
/**
 * MechanicDashboardScreen - dashboard cho thợ sửa xe.
 *
 * Layout:
 *  1. AppHeader với avatar.
 *  2. Hero card navy: greeting + garage + rating + active job counter.
 *  3. Stats 3 cột (Pending / In progress / Completed) với tone color semantic.
 *  4. Earnings card (this week vs last week).
 *  5. "Up next" card (CTA lên job tiếp theo).
 *  6. Danh sách upcoming jobs (3 đầu).
 */
export default function MechanicDashboardScreen() {
  const colors = useThemeColors();
  const { mechanic, garage, todayJobs, upcomingTodayJobs, updateJobStatus, earnings, dashboard } = useMechanicApp();
  const { user: authUser } = useAuth();
  const { unreadCount: unread } = useNotifications();

  const displayName = authUser?.name ?? mechanic.name;
  const displayAvatar = authUser?.avatar ?? mechanic.avatar;

  // BE `dashboard.today_counts` đếm theo `accepted_at` trong ngày — semantic
  // chính xác hơn `todayJobs.filter()` (chỉ filter theo scheduledDate). Khi
  // BE chưa có data → fallback về filter local để UI không bị trống.
  const todayCounts = dashboard?.today_counts;
  const pendingCount = todayCounts?.accepted_jobs ?? todayJobs.filter((j) => j.status === 'pending').length;
  const inProgressCount =
    todayCounts?.accepted_jobs ??
    todayJobs.filter((j) => j.status === 'in_progress' || j.status === 'pending').length;
  const completedCount = todayCounts?.completed_jobs ?? todayJobs.filter((j) => j.status === 'completed').length;
  const canceledCount = todayCounts?.canceled_jobs ?? 0;
  const nextJob = upcomingTodayJobs[0];

  const handleStartNext = () => {
    if (!nextJob) return;
    if (nextJob.status === 'pending') {
      // Fire-and-forget; context sẽ optimistic update rồi rollback nếu BE lỗi.
      void updateJobStatus(nextJob.id, 'in_progress');
    }
    router.push({ pathname: '/mechanic/jobs/detail', params: { id: nextJob.id } });
  };

  return (
    <View className="flex-1 bg-background">
      <AppHeader
        title="Tổng quan"
        subtitle={greeting()}
        right={
          <View className="flex-row items-center gap-2">
            <NotificationBell
              count={unread}
              onPress={() => router.push('/mechanic/notifications' as never)}
            />
            <View className="size-9 overflow-hidden rounded-full bg-secondary">
              {displayAvatar ? (
                <Image source={{ uri: displayAvatar }} className="size-full" resizeMode="cover" />
              ) : (
                <View className="size-full items-center justify-center">
                  <Text className="text-sm font-bold text-foreground">
                    {displayName.charAt(0).toUpperCase()}
                  </Text>
                </View>
              )}
            </View>
          </View>
        }
      />
      <ScreenScroll>
        {/* Hero */}
        <HeroCard>
          <View className="flex-row items-center justify-between">
            <View className="flex-1">
              <Text className="text-sm text-on-navy/70">Xin chào,</Text>
              <Text className="mt-0.5 text-2xl font-bold text-on-navy">{displayName}</Text>
              <View className="mt-1 flex-row items-center gap-1.5">
                <Wrench size={12} color={colors.mint} />
                <Text className="text-xs text-on-navy/70">{garage.name}</Text>
              </View>
            </View>
            <View className="items-end gap-2">
              <View className="flex-row items-center gap-1 rounded-full bg-white/10 px-2.5 py-1">
                <Star size={12} color={colors.mint} fill={colors.mint} />
                <Text className="text-xs font-bold text-on-navy">{mechanic.rating}</Text>
              </View>
              <View className="flex-row items-center gap-1.5 rounded-full bg-success/20 px-2.5 py-1">
                <View className="size-1.5 rounded-full bg-success" />
                <Text className="text-xs font-semibold text-on-navy">Đang nhận việc</Text>
              </View>
            </View>
          </View>
          <View className="mt-4 flex-row items-center gap-2 rounded-2xl bg-white/10 px-3 py-2.5">
            <Bell size={16} color={colors.mint} />
            <Text className="text-xs font-medium text-on-navy">
              {pendingCount} công việc đang hoạt động hôm nay
              {canceledCount > 0 ? ` · ${canceledCount} đã huỷ` : ''}
            </Text>
          </View>
        </HeroCard>

        {/* Today stats */}
        <View className="mt-5">
          <SectionHeader title="Hôm nay" subtitle="Tổng quan trong ngày" />
          <View className="flex-row gap-3">
            <StatTile icon={Circle} tone="amber" label="Chờ xử lý" value={pendingCount} />
            <StatTile icon={Clock} tone="blue" label="Đang làm" value={inProgressCount} />
            <StatTile icon={CheckCircle2} tone="green" label="Hoàn tất" value={completedCount} />
          </View>
          {canceledCount > 0 ? (
            <View className="mt-3 flex-row items-center gap-2 rounded-2xl bg-secondary px-3 py-2">
              <View className="size-1.5 rounded-full bg-muted-foreground" />
              <Text className="text-xs text-muted-foreground">
                {canceledCount} yêu cầu đã bị huỷ hôm nay
              </Text>
            </View>
          ) : null}
        </View>

        {/* Earnings */}
        <View className="mt-6">
          <EarningsCard
            thisWeek={earnings.thisWeek}
            lastWeek={earnings.lastWeek}
            label="Thu nhập tuần này"
          />
        </View>

        {/* Up next */}
        {nextJob && (
          <Card className="mt-5 overflow-hidden border-0 bg-success">
            <View className="flex-row items-center gap-3 p-5">
              <View className="size-12 shrink-0 items-center justify-center rounded-2xl bg-white/20">
                <Wrench size={24} color={colors.successForeground} />
              </View>
              <View className="min-w-0 flex-1">
                <Text className="text-xs text-success-foreground/80">Tiếp theo</Text>
                <Text className="truncate font-bold leading-tight text-success-foreground" numberOfLines={1}>
                  {nextJob.type} · {nextJob.vehicle.plate}
                </Text>
                <Text className="text-xs text-success-foreground/80">
                  {nextJob.scheduledTime} · {nextJob.customer.name}
                </Text>
              </View>
              <ActionButton
                variant="mint"
                size="sm"
                onPress={handleStartNext}
                accessibilityLabel={`Bắt đầu công việc ${nextJob.type}`}
              >
                <Text className="text-xs font-semibold text-on-mint">Bắt đầu</Text>
                <ArrowRight size={16} color={colors.onMint} />
              </ActionButton>
            </View>
          </Card>
        )}

        {/* Upcoming jobs */}
        <View className="mt-6">
          <SectionHeader
            title="Lịch hôm nay"
            action="Xem tất cả"
            onAction={() => router.push('/mechanic/(tabs)/jobs')}
          />
          {upcomingTodayJobs.length === 0 ? (
            <EmptyState
              icon={CheckCircle2}
              tone="success"
              title="Đã xong việc hôm nay!"
              description="Không còn công việc nào đang chờ. Nghỉ ngơi và chuẩn bị cho ngày mai."
            />
          ) : (
            <View className="gap-3">
              {upcomingTodayJobs.slice(0, 3).map((j) => (
                <Pressable
                  key={j.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Mở chi tiết công việc ${j.type}`}
                  onPress={() => router.push({ pathname: '/mechanic/jobs/detail', params: { id: j.id } })}
                >
                  <JobCard job={j} />
                </Pressable>
              ))}
            </View>
          )}
        </View>
      </ScreenScroll>
    </View>
  );
}

function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Chào buổi sáng';
  if (hour < 18) return 'Chào buổi chiều';
  return 'Chào buổi tối';
}
