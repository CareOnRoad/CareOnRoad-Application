import React, { useCallback, useEffect, useState } from 'react';
import { Image, Linking, Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import {
  Award,
  Bell,
  Languages,
  LifeBuoy,
  LogOut,
  LucideIcon,
  Mail,
  MapPin,
  Pencil,
  Phone,
  ShieldCheck,
  Star,
  TrendingUp,
  Wrench,
} from 'lucide-react-native';

import { useMechanicApp } from '@/contexts/mechanic-app-context';
import { useAuth } from '@/contexts/auth-context';
import { ActionButton } from '@/components/ui/action-button';
import { AppHeader } from '@/components/ui/app-header';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { EditProfileSheet } from '@/components/ui/edit-profile-sheet';
import { HeroCard } from '@/components/ui/hero-card';
import { NavRow, RowIcon, ToggleRow } from '@/components/ui/toggle-row';
import { ThemeModeRow } from '@/components/ui/theme-mode-row';
import { ScreenScroll } from '@/components/ui/screen-scroll';
import { SectionHeader } from '@/components/ui/form';
import { StatTile } from '@/components/ui/stat-tile';
import { Banner } from '@/components/ui/banner';
import { cn } from '@/lib/utils';
import { formatVND } from '@/lib/format';
import { loadProfile, type LocalProfile } from '@/lib/profile-service';
import { useThemeColors } from '@/contexts/theme-context';

const languageCopy = { EN: 'English', VI: 'Tiếng Việt' } as const;

/**
 * MechanicProfileScreen - hồ sơ cá nhân + thống kê + cài đặt.
 *
 * Hero card navy có avatar, rating, garage info.
 * Stats cards: total jobs, rating, this month earnings.
 * Các phần: Garage, Certifications, Settings, Logout.
 */
export default function MechanicProfileScreen() {
  const colors = useThemeColors();
  const {
    mechanic,
    garage,
    earnings,
    autoTrackingEnabled,
    setAutoTrackingEnabled,
    locationPermissionGranted,
  } = useMechanicApp();
  const {
    user: authUser,
    logout,
  } = useAuth();
  const [notifications, setNotifications] = useState(true);
  const [language, setLanguage] = useState<'EN' | 'VI'>('VI');
  const [logoutDialogOpen, setLogoutDialogOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);
  const [editProfileOpen, setEditProfileOpen] = useState(false);
  const [localProfile, setLocalProfile] = useState<LocalProfile | null>(null);

  // Load profile local (sửa được từ EditProfileSheet)
  const reloadLocalProfile = useCallback(async () => {
    if (!authUser?.id) {
      setLocalProfile(null);
      return;
    }
    const stored = await loadProfile(authUser.id);
    setLocalProfile(stored);
  }, [authUser?.id]);

  useEffect(() => {
    reloadLocalProfile();
  }, [reloadLocalProfile]);

  const handleConfirmLogout = async () => {
    setLogoutError(null);
    setLoggingOut(true);
    try {
      await logout();
      setLogoutDialogOpen(false);
      setLoggingOut(false);
      router.replace('/login');
    } catch (err) {
      setLogoutError(
        err instanceof Error ? err.message : 'Đăng xuất thất bại. Vui lòng thử lại.',
      );
      setLoggingOut(false);
    }
  };

  const openLogoutDialog = () => {
    setLogoutError(null);
    setLogoutDialogOpen(true);
  };

  const cancelLogout = () => {
    if (loggingOut) return;
    setLogoutDialogOpen(false);
    setLogoutError(null);
  };

  const displayName = localProfile?.name ?? authUser?.name ?? mechanic.name;
  const displayAvatar =
    localProfile?.avatar ?? authUser?.avatar ?? mechanic.avatar;
  const displayPhone = localProfile?.phone ?? authUser?.phone ?? garage.phone;
  const displayEmail =
    localProfile?.email ?? authUser?.email ?? 'quan@quansgarage.vn';
  const displayAddress = localProfile?.address ?? authUser?.address ?? '';
  const handleProfileSaved = (profile: LocalProfile) => {
    setLocalProfile(profile);
  };
  const delta = earnings.lastWeek > 0
    ? ((earnings.thisWeek - earnings.lastWeek) / earnings.lastWeek) * 100
    : 0;
  const isUp = delta >= 0;

  return (
    <View className="flex-1 bg-background">
      <AppHeader title="Hồ sơ" />
      <ScreenScroll>
        {/* Hero */}
        <HeroCard>
          <View className="flex-row items-center gap-4">
            <View className="size-16 overflow-hidden rounded-full border-2 border-white/20">
              {displayAvatar ? (
                <Image
                  source={{ uri: displayAvatar }}
                  className="size-full"
                  resizeMode="cover"
                />
              ) : (
                <View className="size-full items-center justify-center bg-white/15">
                  <Text className="text-xl font-bold text-on-navy">
                    {displayName.charAt(0).toUpperCase()}
                  </Text>
                </View>
              )}
            </View>
            <View className="flex-1">
              <Text className="text-lg font-bold text-on-navy">{displayName}</Text>
              <Text className="text-xs text-on-navy/70">{mechanic.specialty}</Text>
              <View className="mt-1.5 flex-row items-center gap-1.5">
                <Badge tone="green">
                  <Text className="text-[10px] font-semibold text-on-navy">Mechanic</Text>
                </Badge>
              </View>
              <View className="mt-1 flex-row items-center gap-1">
                <Star size={14} color={colors.mint} fill={colors.mint} />
                <Text className="text-xs font-bold text-on-navy">{mechanic.rating}</Text>
                <Text className="text-xs text-on-navy/60">· {mechanic.totalJobs} công việc</Text>
              </View>
              <View className="mt-1 flex-row items-center gap-1">
                <Phone size={11} color={colors.onNavy} className="opacity-70" />
                <Text className="text-[11px] text-on-navy/70">{displayPhone}</Text>
              </View>
            </View>
            <Pressable
              onPress={() => setEditProfileOpen(true)}
              accessibilityLabel="Sửa hồ sơ"
              accessibilityRole="button"
              className="size-9 items-center justify-center rounded-full bg-white/10 active:scale-95"
            >
              <Pencil size={14} color={colors.onNavy} />
            </Pressable>
          </View>
          <View className="mt-4 flex-row items-center gap-2 rounded-2xl bg-white/10 px-3 py-2">
            <ShieldCheck size={16} color={colors.mint} />
            <Text className="text-xs text-on-navy">
              {garage.name} · {mechanic.experienceYears} năm kinh nghiệm
            </Text>
          </View>
        </HeroCard>

        {/* Stats */}
        <View className="mt-5 flex-row gap-3">
          <StatTile
            icon={Wrench}
            tone="blue"
            label="Tổng công việc"
            value={mechanic.totalJobs.toString()}
          />
          <StatTile
            icon={Star}
            tone="green"
            label="Đánh giá"
            value={mechanic.rating.toString()}
          />
          <StatTile
            icon={TrendingUp}
            tone="amber"
            label="Tháng này"
            value={formatVND(earnings.thisMonth)}
            small
          />
        </View>

        {/* Earnings trend */}
        <Card className="mt-5 p-4">
          <View className="flex-row items-center gap-3">
            <View className="size-10 shrink-0 items-center justify-center rounded-2xl bg-success/10">
              <TrendingUp size={20} color={colors.success} />
            </View>
            <View className="min-w-0 flex-1">
              <Text className="text-xs text-muted-foreground">Tuần này so với tuần trước</Text>
              <Text className="font-bold text-foreground">
                {isUp ? '+' : ''}
                {formatVND(earnings.thisWeek - earnings.lastWeek)}
              </Text>
            </View>
            <Badge tone={isUp ? 'green' : 'red'}>
              <Text className={cn('text-xs font-semibold', isUp ? 'text-success' : 'text-destructive')}>
                {isUp ? '+' : ''}
                {delta.toFixed(1)}%
              </Text>
            </Badge>
          </View>
        </Card>

        {/* Garage info */}
        <View className="mt-6">
          <SectionHeader title="Thông tin garage" />
          <Card className="divide-y divide-border">
            <Row
              icon={MapPin}
              label="Địa chỉ"
              value={displayAddress || garage.address || 'Chưa cập nhật'}
            />
            <Row icon={Phone} label="Hotline" value={garage.phone || displayPhone} />
            <Row icon={Mail} label="Email liên hệ" value={displayEmail} />
          </Card>
        </View>

        {/* Certifications */}
        <View className="mt-6">
          <SectionHeader title="Chứng chỉ" />
          <View className="gap-2">
            {mechanic.certifications.map((c) => (
              <Card key={c} className="flex-row items-center gap-3 p-3">
                <RowIcon icon={Award} tone="blue" />
                <Text className="flex-1 text-sm font-medium text-foreground">{c}</Text>
              </Card>
            ))}
          </View>
        </View>

        {/* Settings */}
        <View className="mt-6">
          <SectionHeader title="Cài đặt" />
          <Card className="divide-y divide-border">
            <ToggleRow
              icon={Bell}
              label="Thông báo công việc"
              description="Báo khi có offer mới hoặc việc được ghép"
              checked={notifications}
              onChange={() => setNotifications((v) => !v)}
            />
            <View className="px-4 py-3">
              <ToggleRow
                icon={MapPin}
                label="Tự động chia sẻ vị trí"
                description={
                  autoTrackingEnabled
                    ? 'Hệ thống tự gửi vị trí khi có assignment đang chạy.'
                    : 'Bạn cần bật thủ công cho từng job.'
                }
                checked={autoTrackingEnabled}
                onChange={() => setAutoTrackingEnabled(!autoTrackingEnabled)}
              />
              {!locationPermissionGranted && (
                <Pressable
                  onPress={() => {
                    Linking.openSettings().catch(() => undefined);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Mở cài đặt vị trí"
                  className="mt-2 self-start rounded-full bg-warning/10 px-3 py-1.5 active:opacity-70"
                >
                  <Text className="text-xs font-semibold text-warning">
                    Mở cài đặt vị trí (chưa cấp quyền)
                  </Text>
                </Pressable>
              )}
            </View>
            <LanguageRow
              language={language}
              onPress={() => setLanguage((l) => (l === 'EN' ? 'VI' : 'EN'))}
            />
            <ThemeModeRow />
            <NavRow
              icon={LifeBuoy}
              label="Trung tâm hỗ trợ"
              right={<Text className="text-xs text-muted-foreground">›</Text>}
            />
          </Card>
        </View>

        {!locationPermissionGranted && (
          <View className="mt-4">
            <Banner
              tone="warning"
              title="Quyền vị trí chưa được cấp"
              description="Cấp quyền vị trí trong cài đặt hệ thống để auto-tracking hoạt động."
            />
          </View>
        )}

        <ActionButton
          fullWidth
          variant="outline"
          className="mt-3 border-destructive/30"
          onPress={openLogoutDialog}
          accessibilityLabel="Đăng xuất"
        >
          <LogOut size={16} color={colors.destructive} />
          <Text className="text-sm font-semibold text-destructive">Đăng xuất</Text>
        </ActionButton>

        <Text className="mt-6 text-center text-xs text-muted-foreground">
          CareOnRoad Mechanic · Prototype v1.0
        </Text>
      </ScreenScroll>

      <ConfirmDialog
        visible={logoutDialogOpen}
        title="Đăng xuất khỏi CareOnRoad?"
        description={
          logoutError
            ? logoutError
            : 'Bạn sẽ cần đăng nhập lại để tiếp tục sử dụng ứng dụng.'
        }
        confirmLabel="Đăng xuất"
        cancelLabel="Huỷ"
        tone="destructive"
        loading={loggingOut}
        onConfirm={handleConfirmLogout}
        onCancel={cancelLogout}
      />

      <EditProfileSheet
        visible={editProfileOpen}
        initialName={displayName}
        initialEmail={displayEmail}
        initialPhone={displayPhone}
        initialAddress={displayAddress}
        initialAvatar={displayAvatar}
        onClose={() => setEditProfileOpen(false)}
        onSaved={handleProfileSaved}
      />
    </View>
  );
}

function LanguageRow({ language, onPress }: { language: 'EN' | 'VI'; onPress: () => void }) {
  return (
    <NavRow
      icon={Languages}
      label="Ngôn ngữ"
      description={languageCopy[language]}
      onPress={onPress}
      right={
        <Badge tone="blue">
          <Text className="text-xs font-semibold text-primary">
            {language === 'EN' ? 'EN' : 'VI'}
          </Text>
        </Badge>
      }
    />
  );
}

function Row({
  icon,
  label,
  value,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
}) {
  return (
    <View className="flex-row items-center gap-3 p-4">
      <RowIcon icon={icon} />
      <View className="min-w-0 flex-1">
        <Text className="text-xs text-muted-foreground">{label}</Text>
        <Text className="truncate text-sm font-medium text-foreground">{value}</Text>
      </View>
    </View>
  );
}
