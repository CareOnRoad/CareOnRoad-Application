import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import {
  AlarmClock,
  Bell,
  CalendarClock,
  Check,
  Pause,
  Play,
  Plus,
  Sparkles,
} from 'lucide-react-native';

import { useApp } from '@/contexts/app-context';
import { useAuth } from '@/contexts/auth-context';
import { ActionButton } from '@/components/ui/action-button';
import { AppHeader } from '@/components/ui/app-header';
import { Badge } from '@/components/ui/badge';
import { Banner } from '@/components/ui/banner';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { DateTimePickerField } from '@/components/ui/datetime-picker-field';
import { ReminderPresetSheet } from '@/components/reminder-preset-sheet';
import { ScreenScroll } from '@/components/ui/screen-scroll';
import { formatDdMmYyyy, formatDdMmYyyyHHmm, isPastDateTime, toIsoDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import { hasAdvancePlan, planRequiredMessageFor } from '@/lib/plan-gate';
import { updateReminder, snoozeReminder, markReminderDone } from '@/lib/reminders-service';
import {
  deriveStatus,
  intervalDaysToRecurrence,
  recurrenceLabel,
  REMINDER_ITEM_LABELS,
  type Reminder,
  type ReminderRecurrence,
} from '@/lib/reminders-service';
import { useThemeColors } from '@/contexts/theme-context';

/**
 * RemindersScreen - tab "Nhắc nhở".
 *
 * 2 nhóm nội dung:
 *  1. Mẫu nhắc bảo dưỡng theo linh kiện (gói Advance/VIP): chu kỳ do BE
 *     quy định theo `usage_level`, người dùng chỉ chọn mức sử dụng + mẫu.
 *  2. Lịch nhắc của tôi: tạo tự do (tiêu đề / mô tả / ngày giờ / lặp lại),
 *     snooze, bật-tắt, và đánh dấu "Đã làm" cho nhắc theo mẫu.
 *
 * Không còn nhánh "Bảo dưỡng" / "Cứu hộ" (các luồng đó đã ẩn khỏi rider).
 */
export default function RemindersScreen() {
  const colors = useThemeColors();
  const { vehicles, reminders, remindersLoading, remindersError, reloadReminders } = useApp();
  const { status: authStatus, isBackendConfigured, user } = useAuth();
  const [presetSheetOpen, setPresetSheetOpen] = useState(false);

  // Deep-link từ notification: `/rider/(tabs)/reminders?reminderId=...`.
  const { reminderId } = useLocalSearchParams<{ reminderId?: string }>();

  // Gói hiện tại quyết định có mở được mẫu nhắc bảo dưỡng (cần advance).
  const advanceActive = hasAdvancePlan(user?.planCode);

  // Guard: nếu chưa authenticated hoặc BE chưa cấu hình → render sớm.
  const authed = authStatus === 'authenticated' && isBackendConfigured;

  // Lưu ý: `AppProvider` đã reload reminders khi auth sẵn sàng (và sau khi
  // tạo/sửa nhắc nhở), nên màn này không cần effect riêng.

  const activeReminders = reminders.filter((r) => {
    const s = deriveStatus(r);
    return s === 'active' || s === 'snoozed';
  });

  /**
   * Nhắc được deep-link sẽ được ưu tiên lên đầu danh sách để người dùng
   * thấy ngay nhắc đó, không phải cuộn tìm.
   */
  const orderedReminders = useMemo(() => {
    if (!reminderId) return reminders;
    const idx = reminders.findIndex((r) => r.id === reminderId);
    if (idx <= 0) return reminders;
    return [reminders[idx], ...reminders.slice(0, idx), ...reminders.slice(idx + 1)];
  }, [reminders, reminderId]);

  return (
    <View className="flex-1 bg-background">
      <AppHeader
        title="Nhắc nhở"
        subtitle="Thời hạn bảo dưỡng các bộ phận"
        right={
          <Pressable
            onPress={() => router.push('/rider/reminders/create')}
            accessibilityRole="button"
            accessibilityLabel="Tạo nhắc nhở mới"
            className="size-9 items-center justify-center rounded-full bg-primary active:scale-95"
          >
            <Plus size={18} color={colors.primaryForeground} />
          </Pressable>
        }
      />

      <ScreenScroll>
        {!authed && (
          <View className="mb-3">
            <Banner
              tone="warning"
              title="Đang chờ đăng nhập"
              description="Lịch nhắc sẽ hiển thị sau khi bạn đăng nhập."
            />
          </View>
        )}

        {/* ── Mẫu nhắc bảo dưỡng theo linh kiện (gói Advance / VIP) ── */}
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
          className="mt-5 py-3"
          onPress={() => router.push('/rider/reminders/create')}
          accessibilityLabel="Tạo nhắc nhở mới"
        >
          <Plus size={18} color={colors.foreground} />
          <Text className="text-base font-semibold text-primary-foreground">
            Tạo nhắc nhở mới
          </Text>
        </ActionButton>

        {remindersError && (
          <View className="mt-3">
            <Banner tone="error" description={remindersError} />
          </View>
        )}

        {remindersLoading ? (
          <View className="items-center py-8">
            <ActivityIndicator color={colors.primary} />
          </View>
        ) : reminders.length === 0 ? (
          <View className="mt-3">
            <EmptyState
              icon={AlarmClock}
              tone="primary"
              title="Chưa có nhắc nhở"
              description="Tạo nhắc nhở để được thông báo khi đến hạn thay nhớt, kiểm tra lốp, bảo dưỡng định kỳ…"
              action={
                <ActionButton
                  onPress={() => router.push('/rider/reminders/create')}
                >
                  <Plus size={16} color={colors.foreground} />
                  <Text className="text-sm font-semibold text-primary-foreground">
                    Tạo nhắc nhở
                  </Text>
                </ActionButton>
              }
            />
          </View>
        ) : (
          <View className="mt-4 gap-3">
            {orderedReminders.map((r) => (
              <ReminderCard key={r.id} reminder={r} onChanged={reloadReminders} />
            ))}
          </View>
        )}

        {activeReminders.length === 0 && reminders.length > 0 ? (
          <Card className="mt-4 border-dashed bg-secondary/40 p-4">
            <Text className="text-center text-xs text-muted-foreground">
              Không có lịch nhắc nào đang bật. Bật lại để không bỏ lỡ hạn bảo dưỡng.
            </Text>
          </Card>
        ) : null}
      </ScreenScroll>

      <ReminderPresetSheet
        visible={presetSheetOpen}
        vehicles={vehicles}
        onClose={() => setPresetSheetOpen(false)}
        onApplied={reloadReminders}
      />
    </View>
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
   * Modal mini chọn 1 trong 5 mốc: +15 phút / +1 giờ / tới sáng mai / +1 ngày /
   * Tuỳ chỉnh. BE nhận ISO datetime, mình set offset tương ứng từ now().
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
                <Text className="text-xs font-semibold text-primary">
                  {REMINDER_ITEM_LABELS[reminder.item_code!] ?? 'Mẫu bảo dưỡng'}
                </Text>
              </Badge>
            ) : null}
          </View>
        </View>
        <View className="mt-2 flex-row flex-wrap items-center gap-2">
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
          {status !== 'disabled' ? (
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
          ) : null}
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
                buildUntil={() => new Date(Date.now() + 15 * 60 * 1000)}
                onPress={confirmSnooze}
              />
              <SnoozeOption
                label="+1 giờ"
                buildUntil={() => new Date(Date.now() + 60 * 60 * 1000)}
                onPress={confirmSnooze}
              />
              <SnoozeOption
                label="Tới sáng mai (08:00)"
                buildUntil={() => {
                  const d = new Date();
                  d.setDate(d.getDate() + 1);
                  d.setHours(8, 0, 0, 0);
                  return d;
                }}
                onPress={confirmSnooze}
              />
              <SnoozeOption
                label="+1 ngày"
                buildUntil={() => new Date(Date.now() + 24 * 60 * 60 * 1000)}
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
  buildUntil,
  onPress,
}: {
  label: string;
  /** Tính mốc đến tại thời điểm bấm (tránh `Date.now()` trong render). */
  buildUntil: () => Date;
  onPress: (d: Date) => void | Promise<void>;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => onPress(buildUntil())}
      className="flex-row items-center justify-between rounded-xl border border-border bg-background px-4 py-2.5 active:scale-[0.98]"
    >
      <Text className="text-sm font-semibold text-foreground">{label}</Text>
      <Text className="text-xs text-muted-foreground">
        {formatDdMmYyyyHHmm(buildUntil())}
      </Text>
    </Pressable>
  );
}
