import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { router } from 'expo-router';
import {
  AlarmClock,
  Bell,
  Bike,
  CalendarCheck,
  CalendarClock,
  Check,
  LucideIcon,
  Plus,
  Sparkles,
  Wrench,
  XCircle,
  FileText,
  Pause,
  Play,
} from 'lucide-react-native';

import { useApp } from '@/contexts/app-context';
import { useServiceRequests } from '@/hooks/use-service-requests';
import { useAuth } from '@/contexts/auth-context';
import { ActionButton } from '@/components/ui/action-button';
import { AppHeader } from '@/components/ui/app-header';
import { Badge } from '@/components/ui/badge';
import { Banner } from '@/components/ui/banner';
import { CancelAppointmentModal } from '@/components/cancel-appointment-modal';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { DateTimePickerField } from '@/components/ui/datetime-picker-field';
import { ReminderPresetSheet } from '@/components/reminder-preset-sheet';
import { formatDdMmYyyy, formatDdMmYyyyHHmm, isPastDateTime, toIsoDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import { hasAdvancePlan, planRequiredMessageFor } from '@/lib/plan-gate';
import { updateReminder, snoozeReminder, markReminderDone } from '@/lib/reminders-service';
import type { Appointment } from '@/lib/types';
import type { ServiceRequestResponse } from '@/lib/service-requests-service';
import {
  deriveStatus,
  intervalDaysToRecurrence,
  recurrenceLabel,
  REMINDER_ITEM_LABELS,
  type Reminder,
  type ReminderRecurrence,
} from '@/lib/reminders-service';
import { useThemeColors } from '@/contexts/theme-context';

type HistoryTab = 'maintenance' | 'reminders' | 'emergency';
type MaintenanceFilter = 'upcoming';

const SERVICE_LABELS: Record<string, string> = {
  periodic_maintenance: 'Bảo dưỡng định kỳ',
  emergency_rescue: 'Cứu hộ khẩn cấp',
  mobile_repair: 'Sửa chữa lưu động',
  at_home_service: 'Dịch vụ tại nhà',
  other: 'Khác',
};

const UPCOMING_STATUSES = new Set([
  'submitted',
  'dispatching',
  'offered',
  'assigned',
  'mechanic_en_route',
  'in_service',
  'awaiting_quote_approval',
  'awaiting_payment',
]);

/**
 * Map BE ServiceRequestResponse → Appointment UI shape.
 * Dùng cho scheduled maintenance (periodic_maintenance + scheduled_visit).
 */
function requestToAppointment(
  req: ServiceRequestResponse,
  vehicleName: string,
): Appointment {
  const dt = req.scheduled_start_at ? new Date(req.scheduled_start_at) : new Date(req.created_at);
  const date = dt.toISOString().slice(0, 10);
  const time = dt.toTimeString().slice(0, 5);
  return {
    id: req.id,
    vehicleId: req.motorcycle_id,
    vehicleName,
    service: SERVICE_LABELS[req.service_type] ?? req.service_type,
    date,
    time,
    status: 'confirmed',
  };
}

/**
 * ScheduleScreen - đặt lịch bảo dưỡng + xem lịch sử + reminders.
 *
 * Layout 2 cấp:
 *  - Cấp 1: tab Maintenance / Reminders / Emergency với badge count.
 *  - Cấp 2 (chỉ Maintenance): filter Upcoming / Canceled / Completed.
 *  - Tab Reminders: list reminders BE (active/snoozed/disabled) + nút tạo mới.
 *
 * Mỗi filter có EmptyState riêng để hướng dẫn user.
 */
export default function ScheduleScreen() {
  const colors = useThemeColors();
  const { vehicles, reminders, remindersLoading, remindersError, reloadReminders } = useApp();
  const sr = useServiceRequests();
  const { status: authStatus, isBackendConfigured, user } = useAuth();
  const [tab, setTab] = useState<HistoryTab>('maintenance');
  const [maintenanceFilter, setMaintenanceFilter] = useState<MaintenanceFilter>('upcoming');
  const [cancelling, setCancelling] = useState<Appointment | null>(null);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [presetSheetOpen, setPresetSheetOpen] = useState(false);

  // Gói hiện tại quyết định có mở được mẫu nhắc bảo dưỡng (cần advance).
  const advanceActive = hasAdvancePlan(user?.planCode);

  // Guard: nếu chưa authenticated hoặc BE chưa cấu hình → render sớm.
  // Tránh flash EmptyState vì lý do auth.
  const authed = authStatus === 'authenticated' && isBackendConfigured;

  useEffect(() => {
    if (!authed) return;
    if (tab === 'reminders') {
      void reloadReminders();
    }
    if (tab === 'maintenance') {
      void sr.reloadList();
    }
    // Chỉ phụ thuộc vào `reloadReminders` + `sr.reloadList` (cả 2 là useCallback
    // với deps rỗng → ref ổn định). KHÔNG đặt cả object `sr` trong deps vì
    // `useServiceRequests` trả về useMemo; identity đổi mỗi khi `list` thay đổi
    // → sẽ khiến effect re-fire vô hạn, spam `GET /api/v1/service-requests`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, authed, sr.reloadList, reloadReminders]);

  // =========================================================
  // Maintenance từ BE: filter theo service_type === periodic_maintenance.
  // =========================================================
  const maintenanceFromBE = sr.list.filter(
    (r) => r.service_type === 'periodic_maintenance',
  );
  const vehicleNameById = useMemo(() => {
    const map = new Map<string, string>();
    vehicles.forEach((v) => map.set(v.id, v.name));
    return map;
  }, [vehicles]);

  const upcomingMaintenance: Appointment[] = maintenanceFromBE
    .filter((r) => UPCOMING_STATUSES.has(r.status))
    .map((r) => requestToAppointment(r, vehicleNameById.get(r.motorcycle_id) ?? 'Xe'))
    .sort((a, b) => `${a.date}T${a.time}`.localeCompare(`${b.date}T${b.time}`));

  const activeReminders = reminders.filter((r) => {
    const s = deriveStatus(r);
    return s === 'active' || s === 'snoozed';
  });
  const totalMaintenance = upcomingMaintenance.length;
  // Tab "Cứu hộ" lấy trực tiếp từ BE service-requests (service_type=emergency_rescue,
  // status=completed). Không dùng mock data.
  const completedEmergencyCount = sr.list.filter(
    (r) => r.service_type === 'emergency_rescue' && r.status === 'completed',
  ).length;

  const handleCancelMaintenance = async (reason: string) => {
    if (!cancelling) return;
    setCancelError(null);
    try {
      await sr.cancelById(cancelling.id, reason);
      setCancelling(null);
    } catch (e) {
      setCancelError(e instanceof Error ? e.message : 'Không thể huỷ lịch');
    }
  };

  return (
    <View className="flex-1 bg-background">
      <AppHeader title="Đặt lịch & Lịch sử" subtitle="Quản lý lịch bảo dưỡng và cứu hộ" />

      {/* Tab chính */}
      <View className="px-5 pb-3 pt-1">
        <View className="flex-row gap-2 rounded-2xl border border-border bg-secondary/40 p-1">
          <TabButton
            active={tab === 'maintenance'}
            icon={CalendarClock}
            label="Bảo dưỡng"
            count={totalMaintenance}
            tone="primary"
            onPress={() => setTab('maintenance')}
          />
          <TabButton
            active={tab === 'reminders'}
            icon={AlarmClock}
            label="Nhắc nhở"
            count={activeReminders.length}
            tone="primary"
            onPress={() => setTab('reminders')}
          />
          <TabButton
            active={tab === 'emergency'}
            icon={Wrench}
            label="Cứu hộ"
            count={completedEmergencyCount}
            tone="destructive"
            onPress={() => setTab('emergency')}
          />
        </View>
      </View>

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 32 }}
        showsVerticalScrollIndicator={false}
      >
        {!authed && (
          <View className="mb-3">
            <Banner
              tone="warning"
              title="Đang chờ đăng nhập"
              description="Lịch bảo dưỡng và nhắc nhở sẽ hiển thị sau khi bạn đăng nhập."
            />
          </View>
        )}

        {tab === 'maintenance' && (
          <>
            <ActionButton
              fullWidth
              className="mb-5 py-3"
              onPress={() => router.push('/rider/schedule/booking')}
              accessibilityLabel="Đặt lịch bảo dưỡng mới"
            >
              <CalendarCheck size={18} color={colors.foreground} />
              <Text className="text-base font-semibold text-primary-foreground">Đặt lịch bảo dưỡng mới</Text>
            </ActionButton>

            {sr.listError && (
              <View className="mb-3">
                <Banner
                  tone="error"
                  title="Không thể tải lịch bảo dưỡng"
                  description={sr.listError}
                />
              </View>
            )}

            {sr.listLoading && (
              <View className="items-center py-4">
                <ActivityIndicator color={colors.primary} />
              </View>
            )}

            {/* Filter cấp 2 — chỉ giữ 'Sắp tới' (đã loại bỏ 'Đã huỷ' + 'Hoàn tất' để chốt release). */}
            <View className="mb-3 flex-row gap-2 rounded-2xl bg-secondary/40 p-1">
              {(
                [
                  { id: 'upcoming', label: 'Sắp tới', count: upcomingMaintenance.length },
                ] as { id: MaintenanceFilter; label: string; count: number }[]
              ).map((f) => {
                const active = maintenanceFilter === f.id;
                return (
                  <Pressable
                    key={f.id}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: active }}
                    onPress={() => setMaintenanceFilter(f.id)}
                    className={cn(
                      'flex-1 flex-row items-center justify-center gap-1.5 rounded-xl py-2 active:opacity-70',
                      active && 'bg-card shadow-sm',
                    )}
                  >
                    <Text
                      className={cn(
                        'text-xs font-semibold',
                        active ? 'text-foreground' : 'text-muted-foreground',
                      )}
                    >
                      {f.label}
                    </Text>
                    <View className={cn('rounded-full px-1.5', active ? 'bg-primary/10' : 'bg-muted')}>
                      <Text
                        className={cn(
                          'text-[10px] font-bold',
                          active ? 'text-primary' : 'text-muted-foreground',
                        )}
                      >
                        {String(f.count ?? 0)}
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>

            {maintenanceFilter === 'upcoming' && (
              <View className="gap-3">
                {upcomingMaintenance.length === 0 ? (
                  <EmptyState
                    icon={CalendarClock}
                    tone="primary"
                    title="Chưa có lịch bảo dưỡng"
                    description="Đặt lịch bảo dưỡng và nó sẽ hiển thị tại đây."
                    action={
                      <ActionButton onPress={() => router.push('/rider/schedule/booking')}>
                        <CalendarCheck size={16} color={colors.foreground} />
                        <Text className="text-sm font-semibold text-primary-foreground">Đặt lịch ngay</Text>
                      </ActionButton>
                    }
                  />
                ) : (
                  upcomingMaintenance.map((a) => (
                    <UpcomingMaintenanceCard
                      key={a.id}
                      appointment={a}
                      onCancel={() => setCancelling(a)}
                    />
                  ))
                )}
              </View>
            )}

            {/* 
              Sub-tab 'Đã huỷ' và 'Hoàn tất' đã được loại bỏ để chốt release.
              Lịch sử canceled/completed vẫn xem được ở /rider/history.
            */}
          </>
        )}
        {tab === 'reminders' && (
          <View className="gap-3">
            {/* =========================================================
                Mẫu nhắc bảo dưỡng theo linh kiện (gói Advance / VIP)
                ========================================================= */}
            {advanceActive ? (
              <Card className="border-primary/30 bg-primary/5 p-4">
                <View className="flex-row items-center gap-2">
                  <Sparkles size={18} color={colors.primary} />
                  <Text className="flex-1 text-sm font-bold text-foreground">
                    Mẫu nhắc bảo dưỡng
                  </Text>
                </View>
                <Text className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                  Bật sẵn các mẫu nhắc thay nhớt, dầu phanh, nước làm mát và bảo
                  hiểm. Chu kỳ được tính tự động theo mức sử dụng xe của bạn.
                </Text>
                <ActionButton
                  fullWidth
                  className="mt-3"
                  onPress={() => setPresetSheetOpen(true)}
                  accessibilityLabel="Bật mẫu nhắc bảo dưỡng"
                >
                  <Sparkles size={16} color={colors.primaryForeground} />
                  <Text className="text-sm font-semibold text-primary-foreground">
                    Bật mẫu nhắc
                  </Text>
                </ActionButton>
              </Card>
            ) : (
              <View className="gap-2">
                <Banner
                  tone="info"
                  title="Mẫu nhắc bảo dưỡng là tính năng của gói Advance"
                  description="Nâng cấp để bật sẵn lịch nhắc thay nhớt, dầu phanh, nước làm mát và bảo hiểm theo mức sử dụng xe."
                />
                <ActionButton
                  fullWidth
                  variant="outline"
                  onPress={() => router.push('/rider/plans')}
                  accessibilityLabel="Nâng cấp lên gói Advance"
                >
                  <Sparkles size={16} color={colors.foreground} />
                  <Text className="text-sm font-semibold text-foreground">
                    Nâng cấp lên Advance
                  </Text>
                </ActionButton>
              </View>
            )}

            <ActionButton
              fullWidth
              className="mb-3 py-3"
              onPress={() => router.push('/rider/schedule/booking')}
              accessibilityLabel="Tạo nhắc nhở mới"
            >
              <Plus size={18} color={colors.foreground} />
              <Text className="text-base font-semibold text-primary-foreground">Tạo nhắc nhở mới</Text>
            </ActionButton>

            {remindersError && (
              <Banner tone="error" description={remindersError} />
            )}

            {remindersLoading ? (
              <View className="items-center py-8">
                <ActivityIndicator color={colors.primary} />
              </View>
            ) : reminders.length === 0 ? (
              <EmptyState
                icon={AlarmClock}
                tone="primary"
                title="Chưa có nhắc nhở"
                description="Tạo nhắc nhở để được thông báo khi đến hạn thay nhớt, kiểm tra lốp, bảo dưỡng định kỳ…"
                action={
                  <ActionButton onPress={() => router.push('/rider/schedule/booking')}>
                    <Plus size={16} color={colors.foreground} />
                    <Text className="text-sm font-semibold text-primary-foreground">Tạo nhắc nhở</Text>
                  </ActionButton>
                }
              />
            ) : (
              reminders.map((r) => (
                <ReminderCard key={r.id} reminder={r} onChanged={reloadReminders} />
              ))
            )}
          </View>
        )}

        {tab === 'emergency' && (
          <View className="gap-3">
            {completedEmergencyCount === 0 ? (
              <EmptyState
                icon={Wrench}
                tone="destructive"
                title="Chưa có lịch sử cứu hộ"
                description="Các yêu cầu cứu hộ đã hoàn thành sẽ hiển thị tại đây."
                action={
                  <ActionButton
                    variant="destructive"
                    onPress={() => router.push('/rider/(tabs)/rescue')}
                    accessibilityLabel="Yêu cầu cứu hộ ngay"
                  >
                    <Wrench size={16} color={colors.foreground} />
                    <Text className="text-sm font-semibold text-destructive-foreground">Yêu cầu cứu hộ</Text>
                  </ActionButton>
                }
              />
            ) : (
              sr.list
                .filter((r) => r.service_type === 'emergency_rescue' && r.status === 'completed')
                .map((req) => (
                  <EmergencyHistoryCard
                    key={req.id}
                    request={req}
                    vehicleName={vehicleNameById.get(req.motorcycle_id) ?? 'Xe'}
                  />
                ))
            )}
            <Card className="border-dashed bg-secondary/40 p-4">
              <Text className="text-center text-xs text-muted-foreground">
                Cần hỗ trợ khẩn cấp? Mở tab{' '}
                <Text className="font-semibold text-foreground">Cứu hộ</Text> để gửi yêu cầu.
              </Text>
            </Card>
          </View>
        )}
      </ScrollView>

      <CancelAppointmentModal
        open={!!cancelling}
        appointmentLabel={
          cancelling
            ? `${cancelling.service} · ${cancelling.vehicleName} · ${cancelling.time}`
            : undefined
        }
        onClose={() => {
          setCancelling(null);
          setCancelError(null);
        }}
        onConfirm={handleCancelMaintenance}
      />

      <ReminderPresetSheet
        visible={presetSheetOpen}
        vehicles={vehicles}
        onClose={() => setPresetSheetOpen(false)}
        onApplied={reloadReminders}
      />
      {cancelError && (
        <View className="px-5 pb-3">
          <Banner tone="error" description={cancelError} />
        </View>
      )}
    </View>
  );
}

function TabButton({
  active,
  icon: Icon,
  label,
  count,
  tone,
  onPress,
}: {
  active: boolean;
  icon: LucideIcon;
  label: string;
  count: number;
  tone: 'primary' | 'destructive';
  onPress: () => void;
}) {
  const colors = useThemeColors();
  const activeColor = tone === 'primary' ? colors.primary : colors.destructive;
  const inactiveColor = colors.mutedForeground;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      className={cn(
        'flex-1 flex-row items-center justify-center gap-1.5 rounded-xl py-2.5 active:scale-[0.97]',
        active && 'bg-card shadow-sm',
      )}
    >
      <Icon size={16} color={active ? activeColor : inactiveColor} />
      <Text
        className={cn(
          'text-sm font-semibold',
          active ? 'text-foreground' : 'text-muted-foreground',
        )}
      >
        {label ?? ''}
      </Text>
      <View
        className={cn(
          'rounded-full px-1.5 py-0.5',
          active ? (tone === 'primary' ? 'bg-primary/10' : 'bg-destructive/10') : 'bg-muted',
        )}
      >
        <Text
          className={cn(
            'text-[10px] font-bold',
            active
              ? tone === 'primary'
                  ? 'text-primary'
                  : 'text-destructive'
              : 'text-muted-foreground',
          )}
        >
          {String(count ?? 0)}
        </Text>
      </View>
    </Pressable>
  );
}

function UpcomingMaintenanceCard({
  appointment,
  onCancel,
}: {
  appointment: Appointment;
  onCancel: () => void;
}) {
  const colors = useThemeColors();
  const isUpcomingSoon = isWithinDays(appointment.date, 14);
  return (
    <Card className="overflow-hidden">
      <View className="flex-row items-center justify-between bg-navy px-4 py-3">
        <View className="flex-row items-center gap-2">
          <CalendarClock size={16} color={colors.onNavy} />
          <Text className="text-sm font-semibold text-on-navy">{appointment.service}</Text>
        </View>
        <View className="rounded-full bg-white/15 px-2.5 py-1">
          <Text className="text-xs font-semibold text-on-navy">
            {appointment.status === 'confirmed' ? 'Đã đặt' : 'Chờ xác nhận'}
          </Text>
        </View>
      </View>
      <View className="flex-row gap-2 p-4">
        <View className="flex-1 gap-1">
          <View className="flex-row items-center gap-1">
            <Bike size={14} color={colors.mutedForeground} />
            <Text className="text-xs text-muted-foreground">Xe</Text>
          </View>
          <Text className="text-sm font-semibold leading-tight text-foreground" numberOfLines={1}>
            {appointment.vehicleName}
          </Text>
        </View>
        <View className="flex-1 gap-1">
          <View className="flex-row items-center gap-1">
            <CalendarClock size={14} color={colors.mutedForeground} />
            <Text className="text-xs text-muted-foreground">Ngày</Text>
          </View>
          <Text className="text-sm font-semibold text-foreground">
            {appointment.date} · {appointment.time}
          </Text>
        </View>
        <View className="flex-1 gap-1">
          <View className="flex-row items-center gap-1">
            <FileText size={14} color={colors.mutedForeground} />
            <Text className="text-xs text-muted-foreground">Trạng thái</Text>
          </View>
          <Text
            className={cn(
              'text-xs font-semibold',
              isUpcomingSoon ? 'text-warning' : 'text-foreground',
            )}
          >
            {isUpcomingSoon ? 'Sắp đến hạn' : 'Đang chờ'}
          </Text>
        </View>
      </View>
      <View className="flex-row gap-2 border-t border-border px-4 py-3">
        <ActionButton
          variant="destructive"
          fullWidth
          onPress={onCancel}
          accessibilityLabel="Huỷ lịch bảo dưỡng"
        >
          <XCircle size={16} color={colors.foreground} />
          <Text className="text-xs font-semibold text-destructive-foreground">Huỷ lịch</Text>
        </ActionButton>
      </View>
    </Card>
  );
}

function isWithinDays(isoDate: string, days: number): boolean {
  const target = new Date(isoDate);
  if (Number.isNaN(target.getTime())) return false;
  // Normalize về đầu ngày để so sánh công bằng với hôm nay.
  const targetStart = new Date(
    target.getFullYear(),
    target.getMonth(),
    target.getDate(),
  ).getTime();
  const now = new Date();
  const todayStart = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
  ).getTime();
  const diffDays = (targetStart - todayStart) / (1000 * 60 * 60 * 24);
  return diffDays >= 0 && diffDays <= days;
}

function EmergencyHistoryCard({
  request,
  vehicleName,
}: {
  request: ServiceRequestResponse;
  vehicleName: string;
}) {
  const colors = useThemeColors();
  const dt = request.scheduled_start_at
    ? new Date(request.scheduled_start_at)
    : new Date(request.created_at);
  const date = dt.toISOString().slice(0, 10);
  const time = dt.toTimeString().slice(0, 5);
  return (
    <Card className="p-4">
      <View className="flex-row items-center gap-3">
        <View className="size-11 shrink-0 items-center justify-center rounded-2xl bg-destructive/10">
          <Wrench size={20} color={colors.destructive} />
        </View>
        <View className="min-w-0 flex-1">
          <View className="flex-row items-center justify-between gap-2">
            <Text className="flex-1 truncate font-semibold leading-tight text-foreground">
              {request.request_code}
            </Text>
            <View className="flex-row items-center gap-1 rounded-full bg-success/10 px-2.5 py-1">
              <Check size={12} color={colors.success} />
              <Text className="text-xs font-semibold text-success">Hoàn tất</Text>
            </View>
          </View>
          <Text className="truncate text-xs text-muted-foreground">
            {vehicleName}
          </Text>
          <View className="mt-1.5 flex-row items-center gap-2">
            <View className="flex-row items-center gap-1 rounded-full bg-secondary px-2.5 py-1">
              <CalendarClock size={12} color={colors.mutedForeground} />
              <Text className="text-xs font-semibold text-secondary-foreground">
                {date} · {time}
              </Text>
            </View>
          </View>
          {request.problem_description && (
            <View className="mt-2 rounded-xl bg-secondary px-3 py-2">
              <Text className="text-xs text-muted-foreground" numberOfLines={2}>
                {request.problem_description}
              </Text>
            </View>
          )}
        </View>
      </View>
    </Card>
  );
}

function ReminderCard({
  reminder,
  onChanged,
}: {
  reminder: Reminder;
  onChanged: () => Promise<void>;
}) {
  const colors = useThemeColors();
  const [busy, setBusy] = useState(false);
  const status = deriveStatus(reminder);
  const togglePause = async () => {
    setBusy(true);
    try {
      await updateReminder(reminder.id, {
        enabled: status === 'disabled',
      });
      await onChanged();
    } finally {
      setBusy(false);
    }
  };
  /**
   * Mở modal mini chọn 1 trong 5 mốc: +15 phút / +1 giờ / tới sáng mai / +1 ngày / Tuỳ chỉnh.
   * BE nhận ISO datetime, mình set offset tương ứng từ now().
   */
  const [snoozeOpen, setSnoozeOpen] = useState(false);
  const [customUntil, setCustomUntil] = useState<Date | null>(null);
  const handleSnooze = () => {
    setCustomUntil(new Date(Date.now() + 60 * 60 * 1000));
    setSnoozeOpen(true);
  };
  const confirmSnooze = async (until: Date) => {
    if (isPastDateTime(until)) return;
    setBusy(true);
    setSnoozeOpen(false);
    try {
      await snoozeReminder(reminder.id, until.toISOString());
      await onChanged();
    } finally {
      setBusy(false);
    }
  };
  const buildUntil = (ms: number): Date => new Date(Date.now() + ms);
  const buildTomorrowMorning = (): Date => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    d.setHours(8, 0, 0, 0);
    return d;
  };
  const fireDate = new Date(reminder.next_due_at);
  const recurrence = intervalDaysToRecurrence(reminder.interval_days);
  const isPreset = !!reminder.item_code;
  const [doneOpen, setDoneOpen] = useState(false);
  const [doneDate, setDoneDate] = useState<Date | null>(new Date());
  const [doneError, setDoneError] = useState<string | null>(null);

  const handleMarkDone = async (date: Date) => {
    setBusy(true);
    setDoneError(null);
    try {
      await markReminderDone(reminder.id, toIsoDate(date));
      setDoneOpen(false);
      await onChanged();
    } catch (e) {
      const planMessage = planRequiredMessageFor(e);
      setDoneError(
        planMessage ?? (e instanceof Error ? e.message : 'Không thể đánh dấu đã làm'),
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
    <Card className="p-4">
      <View className="flex-row items-center justify-between">
        <View className="flex-1 pr-2">
          <Text className="text-sm font-bold text-foreground" numberOfLines={2}>
            {reminder.title}
          </Text>
          {reminder.description && (
            <Text className="mt-1 text-xs text-muted-foreground" numberOfLines={2}>
              {reminder.description}
            </Text>
          )}
        </View>
        <View className="items-end gap-1.5">
          <Badge tone={status === 'active' ? 'blue' : status === 'snoozed' ? 'amber' : 'neutral'}>
            <Text className="text-xs font-semibold">
              {status === 'active'
                ? 'Đang bật'
                : status === 'snoozed'
                  ? 'Tạm hoãn'
                  : 'Tắt'}
            </Text>
          </Badge>
          {isPreset ? (
            <Badge tone="blue">
              <Text className="text-[10px] font-semibold text-primary">
                {REMINDER_ITEM_LABELS[reminder.item_code!] ?? 'Mẫu bảo dưỡng'}
              </Text>
            </Badge>
          ) : null}
        </View>
      </View>
      <View className="mt-2 flex-row items-center gap-2">
        <View className="flex-row items-center gap-1 rounded-full bg-secondary px-2.5 py-1">
          <CalendarClock size={12} color={colors.mutedForeground} />
          <Text className="text-xs font-semibold text-secondary-foreground">
            {formatDdMmYyyyHHmm(fireDate)}
          </Text>
        </View>
        <View className="flex-row items-center gap-1 rounded-full bg-primary/10 px-2.5 py-1">
          <Text className="text-xs font-semibold text-primary">
            {recurrenceLabel(recurrence as ReminderRecurrence)}
          </Text>
        </View>
        {reminder.last_done_on ? (
          <View className="flex-row items-center gap-1 rounded-full bg-success/10 px-2.5 py-1">
            <Check size={12} color={colors.success} />
            <Text className="text-xs font-semibold text-success">
              Đã làm {formatDdMmYyyy(`${reminder.last_done_on}T00:00:00`)}
            </Text>
          </View>
        ) : null}
      </View>
      {doneError ? (
        <View className="mt-3">
          <Banner tone="error" description={doneError} />
        </View>
      ) : null}
      <View className="mt-3 flex-row gap-2">
        {isPreset ? (
          <ActionButton
            variant="primary"
            fullWidth
            onPress={() => {
              setDoneDate(new Date());
              setDoneOpen(true);
            }}
            disabled={busy}
            accessibilityLabel="Đánh dấu đã làm"
          >
            <Check size={14} color={colors.foreground} />
            <Text className="text-sm font-semibold text-primary-foreground">Đã làm</Text>
          </ActionButton>
        ) : null}
        {status !== 'disabled' && (
          <ActionButton
            variant="secondary"
            fullWidth
            onPress={handleSnooze}
            disabled={busy}
            accessibilityLabel="Tạm hoãn nhắc nhở"
          >
            <Bell size={14} color={colors.foreground} />
            <Text className="text-sm font-semibold text-foreground">Snooze</Text>
          </ActionButton>
        )}
        <ActionButton
          variant="outline"
          fullWidth
          onPress={togglePause}
          disabled={busy}
          accessibilityLabel={status === 'disabled' ? 'Bật nhắc nhở' : 'Tắt nhắc nhở'}
        >
          {status === 'disabled' ? (
            <>
              <Play size={14} color={colors.foreground} />
              <Text className="text-sm font-semibold text-foreground">Bật</Text>
            </>
          ) : (
            <>
              <Pause size={14} color={colors.foreground} />
              <Text className="text-sm font-semibold text-foreground">Tắt</Text>
            </>
          )}
        </ActionButton>
      </View>
    </Card>
    {/* Modal đánh dấu đã làm */}
    <Modal
      visible={doneOpen}
      transparent
      animationType="fade"
      onRequestClose={() => setDoneOpen(false)}
    >
      <View className="flex-1 items-center justify-center bg-black/40 px-5">
        <Pressable
          className="absolute inset-0"
          onPress={() => setDoneOpen(false)}
        />
        <View className="w-full max-w-sm rounded-3xl bg-card p-5">
          <View className="mb-1 flex-row items-center gap-2">
            <Check size={18} color={colors.success} />
            <Text className="text-base font-bold text-foreground">
              Đánh dấu đã làm
            </Text>
          </View>
          <Text className="mb-3 text-xs text-muted-foreground">
            Chọn ngày bạn vừa thực hiện. Lịch nhắc sẽ được tính lại từ ngày này.
          </Text>
          <DateTimePickerField
            mode="date"
            value={doneDate}
            onChange={setDoneDate}
            maximumDate={new Date()}
            placeholder="Chọn ngày"
            accessibilityLabel="Ngày đã làm"
          />
          <Pressable
            accessibilityRole="button"
            disabled={!doneDate || busy}
            onPress={() => doneDate && handleMarkDone(doneDate)}
            className={cn(
              'mt-3 items-center rounded-xl py-2.5',
              !doneDate || busy ? 'bg-secondary' : 'bg-primary active:scale-95',
            )}
          >
            <Text
              className={cn(
                'text-sm font-semibold',
                !doneDate || busy ? 'text-muted-foreground' : 'text-primary-foreground',
              )}
            >
              {busy ? 'Đang lưu...' : 'Xác nhận đã làm'}
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => setDoneOpen(false)}
            className="mt-2 items-center rounded-xl border border-border py-2.5 active:scale-95"
          >
            <Text className="text-sm font-semibold text-foreground">Đóng</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
    {/* Snooze modal */}
    <Modal
      visible={snoozeOpen}
      transparent
      animationType="fade"
      onRequestClose={() => setSnoozeOpen(false)}
    >
      <View className="flex-1 items-center justify-center bg-black/40 px-5">
        <Pressable
          className="absolute inset-0"
          onPress={() => setSnoozeOpen(false)}
        />
        <View className="w-full max-w-sm rounded-3xl bg-card p-5">
          <View className="mb-1 flex-row items-center gap-2">
            <Bell size={18} color={colors.primary} />
            <Text className="text-base font-bold text-foreground">
              Tạm hoãn nhắc nhở
            </Text>
          </View>
          <Text className="mb-3 text-xs text-muted-foreground">
            Chọn khoảng thời gian bạn muốn nhắc lại.
          </Text>
          <View className="gap-2">
            <SnoozeOption
              label="+15 phút"
              until={buildUntil(15 * 60 * 1000)}
              onPress={confirmSnooze}
            />
            <SnoozeOption
              label="+1 giờ"
              until={buildUntil(60 * 60 * 1000)}
              onPress={confirmSnooze}
            />
            <SnoozeOption
              label="Tới sáng mai (08:00)"
              until={buildTomorrowMorning()}
              onPress={confirmSnooze}
            />
            <SnoozeOption
              label="+1 ngày"
              until={buildUntil(24 * 60 * 60 * 1000)}
              onPress={confirmSnooze}
            />
            <View className="mt-2 rounded-2xl border border-dashed border-border p-3">
              <Text className="mb-1 text-xs font-semibold text-foreground">
                Tuỳ chỉnh
              </Text>
              <DateTimePickerField
                mode="datetime"
                value={customUntil}
                onChange={setCustomUntil}
                minimumDate={new Date()}
                placeholder="Chọn ngày giờ cụ thể"
                minuteInterval={5}
                accessibilityLabel="Chọn ngày giờ tuỳ chỉnh để tạm hoãn"
              />
              <Pressable
                accessibilityRole="button"
                disabled={
                  !customUntil ||
                  isPastDateTime(customUntil) ||
                  busy
                }
                onPress={() => customUntil && confirmSnooze(customUntil)}
                className={cn(
                  'mt-2 items-center rounded-xl py-2.5',
                  !customUntil || isPastDateTime(customUntil) || busy
                    ? 'bg-secondary'
                    : 'bg-primary active:scale-95',
                )}
              >
                <Text
                  className={cn(
                    'text-sm font-semibold',
                    !customUntil || isPastDateTime(customUntil) || busy
                      ? 'text-muted-foreground'
                      : 'text-primary-foreground',
                  )}
                >
                  Xác nhận tạm hoãn
                </Text>
              </Pressable>
            </View>
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={() => setSnoozeOpen(false)}
            className="mt-4 items-center rounded-xl border border-border py-2.5 active:scale-95"
          >
            <Text className="text-sm font-semibold text-foreground">Đóng</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
    </>
  );
}

function SnoozeOption({
  label,
  until,
  onPress,
}: {
  label: string;
  until: Date;
  onPress: (d: Date) => void | Promise<void>;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}, đến ${formatDdMmYyyyHHmm(until)}`}
      onPress={() => onPress(until)}
      className="flex-row items-center justify-between rounded-xl border border-border bg-background px-4 py-2.5 active:scale-[0.98]"
    >
      <Text className="text-sm font-semibold text-foreground">{label}</Text>
      <Text className="text-xs text-muted-foreground">
        {formatDdMmYyyyHHmm(until)}
      </Text>
    </Pressable>
  );
}
