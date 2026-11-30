import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { CalendarClock, Repeat } from 'lucide-react-native';

import { useApp } from '@/contexts/app-context';
import { ActionButton } from '@/components/ui/action-button';
import { AppHeader } from '@/components/ui/app-header';
import { Banner } from '@/components/ui/banner';
import { Card } from '@/components/ui/card';
import { DateTimePickerField } from '@/components/ui/datetime-picker-field';
import { Field, FormTextInput, SectionHeader } from '@/components/ui/form';
import { ScreenScroll } from '@/components/ui/screen-scroll';
import { cn } from '@/lib/utils';
import { isPastDateTime } from '@/lib/format';
import {
  createReminder,
  recurrenceLabel,
  type ReminderRecurrence,
} from '@/lib/reminders-service';
import { useThemeColors } from '@/contexts/theme-context';

/**
 * CreateReminderScreen - tạo lịch nhắc tự do của rider.
 *
 * Route: `/rider/reminders/create`
 *
 * Khác với `ReminderPresetSheet` (mẫu nhắc bảo dưỡng theo linh kiện, chu kỳ do
 * BE quy định), màn này cho rider tự đặt tiêu đề / mô tả / ngày giờ / chu kỳ lặp.
 *
 * Backend: `POST /api/v1/reminders` (cần `X-Idempotency-Key` — service tự thêm).
 */
const RECURRENCES: ReminderRecurrence[] = ['none', 'weekly', 'monthly', 'quarterly'];

export default function CreateReminderScreen() {
  const colors = useThemeColors();
  const { vehicles, reloadReminders } = useApp();
  const [vehicleId, setVehicleId] = useState<string>('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [recurrence, setRecurrence] = useState<ReminderRecurrence>('none');
  const [dueAt, setDueAt] = useState<Date | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedVehicle = useMemo(
    () => vehicles.find((v) => v.id === vehicleId),
    [vehicles, vehicleId],
  );

  const canSubmit =
    vehicles.length > 0 &&
    title.trim().length > 0 &&
    dueAt !== null &&
    !isPastDateTime(dueAt);

  const handleSubmit = async () => {
    if (!vehicleId) {
      setError('Vui lòng chọn xe.');
      return;
    }
    if (!title.trim()) {
      setError('Vui lòng nhập nội dung nhắc nhở.');
      return;
    }
    if (!dueAt) {
      setError('Vui lòng chọn thời hạn nhắc.');
      return;
    }
    if (isPastDateTime(dueAt)) {
      setError('Thời hạn nhắc phải nằm trong tương lai.');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await createReminder({
        motorcycle_id: vehicleId,
        title: title.trim(),
        description: description.trim() || undefined,
        recurrence,
        next_due_at: dueAt.toISOString(),
      });
      await reloadReminders();
      router.replace('/rider/reminders');
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'Không thể tạo nhắc nhở. Vui lòng thử lại.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View className="flex-1 bg-background">
      <AppHeader
        title="Tạo nhắc nhở"
        subtitle="Lịch nhắc tự do theo ý bạn"
        onBack={() => router.back()}
      />

      <ScreenScroll>
        {vehicles.length === 0 ? (
          <View className="mb-4">
            <Banner
              tone="warning"
              title="Chưa có xe trong hồ sơ"
              description="Hãy thêm ít nhất một xe trước khi tạo lịch nhắc."
            />
          </View>
        ) : null}

        {error ? (
          <View className="mb-4">
            <Banner tone="error" description={error} />
          </View>
        ) : null}

        {/* Chọn xe */}
        <SectionHeader
          title="Áp cho xe"
          subtitle="Lịch nhắc sẽ gắn với xe này"
        />
        <View className="gap-2">
          {vehicles.map((v) => {
            const active = vehicleId === v.id;
            return (
              <Pressable
                key={v.id}
                accessibilityRole="radio"
                accessibilityState={{ selected: active }}
                accessibilityLabel={v.name}
                onPress={() => setVehicleId(v.id)}
                className={cn(
                  'flex-row items-center gap-3 rounded-2xl border px-4 py-3 active:opacity-80',
                  active
                    ? 'border-primary bg-primary/5'
                    : 'border-border bg-card',
                )}
              >
                <View
                  className={cn(
                    'size-5 items-center justify-center rounded-full border',
                    active ? 'border-primary bg-primary' : 'border-border bg-card',
                  )}
                >
                  {active ? (
                    <Text className="text-xs font-bold text-primary-foreground">✓</Text>
                  ) : null}
                </View>
                <View className="flex-1">
                  <Text className="text-sm font-semibold text-foreground">{v.name}</Text>
                  <Text className="text-xs text-muted-foreground">{v.plate}</Text>
                </View>
              </Pressable>
            );
          })}
        </View>

        {/* Nội dung */}
        <View className="mt-5 gap-4">
          <Field label="Nội dung nhắc" required>
            <FormTextInput
              value={title}
              onChangeText={setTitle}
              placeholder="Ví dụ: Thay nhớt máy"
              error={!!error && !title.trim()}
              accessibilityLabel="Nội dung nhắc nhở"
            />
          </Field>

          <Field
            label="Ghi chú"
            hint="Không bắt buộc — thêm chi tiết để bạn nhớ rõ việc cần làm."
          >
            <FormTextInput
              value={description}
              onChangeText={setDescription}
              placeholder="Ví dụ: Dùng nhớt 10W-40, kiểm tra sau 500km"
              multiline
              numberOfLines={3}
              className="min-h-[80px]"
              accessibilityLabel="Ghi chú cho nhắc nhở"
            />
          </Field>

          <Field label="Thời hạn" required>
            <DateTimePickerField
              mode="datetime"
              value={dueAt}
              onChange={setDueAt}
              minimumDate={new Date()}
              placeholder="Chọn ngày và giờ nhắc"
              accessibilityLabel="Thời hạn nhắc nhở"
            />
          </Field>

          <Field
            label="Lặp lại"
            hint="Nhắc nhở sẽ tự tính lại mốc tiếp theo sau mỗi lần hoàn thành."
          >
            <View className="flex-row flex-wrap gap-2">
              {RECURRENCES.map((r) => {
                const active = recurrence === r;
                return (
                  <Pressable
                    key={r}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={recurrenceLabel(r)}
                    onPress={() => setRecurrence(r)}
                    className={cn(
                      'flex-row items-center gap-1.5 rounded-xl border px-3.5 py-2.5 active:opacity-80',
                      active
                        ? 'border-primary bg-primary/5'
                        : 'border-border bg-card',
                    )}
                  >
                    <Repeat size={14} color={active ? colors.primary : colors.mutedForeground} />
                    <Text
                      className={cn(
                        'text-sm font-semibold',
                        active ? 'text-primary' : 'text-foreground',
                      )}
                    >
                      {recurrenceLabel(r)}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </Field>
        </View>

        {/* Tóm tắt */}
        {dueAt ? (
          <Card className="mt-5 border-primary/30 bg-primary/5 p-4">
            <View className="flex-row items-center gap-2">
              <CalendarClock size={16} color={colors.primary} />
              <Text className="text-sm font-bold text-foreground">Tóm tắt</Text>
            </View>
            <Text className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
              {selectedVehicle ? `${selectedVehicle.name} · ` : ''}
              {title.trim() || 'Chưa nhập nội dung'} ·{' '}
              {dueAt.toLocaleDateString('vi-VN')} · {recurrenceLabel(recurrence)}
            </Text>
          </Card>
        ) : null}

        <ActionButton
          fullWidth
          className="mt-5"
          onPress={handleSubmit}
          disabled={!canSubmit || submitting}
          accessibilityLabel="Lưu nhắc nhở"
        >
          {submitting ? (
            <ActivityIndicator color={colors.foreground} />
          ) : (
            <Text className="text-sm font-semibold text-primary-foreground">
              Lưu nhắc nhở
            </Text>
          )}
        </ActionButton>

        <Pressable
          accessibilityRole="button"
          onPress={() => router.back()}
          className="mt-3 items-center py-2 active:opacity-70"
        >
          <Text className="text-sm font-semibold text-muted-foreground">Huỷ</Text>
        </Pressable>
      </ScreenScroll>
    </View>
  );
}
