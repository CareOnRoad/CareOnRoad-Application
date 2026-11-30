import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { router } from 'expo-router';
import { Calendar as CalIcon, ChevronLeft, ChevronRight } from 'lucide-react-native';

import { useMechanicApp } from '@/contexts/mechanic-app-context';
import { AppHeader } from '@/components/ui/app-header';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { useThemeColors } from '@/contexts/theme-context';

const WEEKDAY_LABELS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const BASE_WEEK_START = '2026-07-13';

function shiftDate(iso: string, days: number) {
  const d = new Date(iso);
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function getDayLabel(iso: string) {
  return new Date(iso).toLocaleDateString('vi-VN', { day: '2-digit', month: 'short' });
}

/**
 * MechanicScheduleScreen - lịch tuần của thợ (dạng grid).
 *
 * Mỗi ô là 1 slot thời gian × ngày. Status:
 *  - Working (primary blue) - đang trong ca làm việc.
 *  - Awaiting (amber) - đã có job nhưng chưa bắt đầu.
 *  - Off (slate dashed) - ngoài giờ làm.
 *  - Open (slate solid) - trống.
 */
export default function MechanicScheduleScreen() {
  const colors = useThemeColors();
  const { scheduleSlots, getJob } = useMechanicApp();
  const [weekOffset, setWeekOffset] = useState(0);

  const weekStart = useMemo(() => shiftDate(BASE_WEEK_START, weekOffset * 7), [weekOffset]);
  const weekDates = useMemo(
    () => Array.from({ length: 7 }, (_, i) => shiftDate(weekStart, i)),
    [weekStart],
  );

  const timeSlots = useMemo(() => {
    const set = new Set<string>();
    scheduleSlots.forEach((s) => set.add(s.time));
    return Array.from(set).sort();
  }, [scheduleSlots]);

  const slotsByDateTime = useMemo(() => {
    const map = new Map<string, (typeof scheduleSlots)[number]>();
    scheduleSlots.forEach((s) => {
      map.set(`${s.date}__${s.time}`, s);
    });
    return map;
  }, [scheduleSlots]);

  const weekRange = `${getDayLabel(weekDates[0])} – ${getDayLabel(weekDates[6])}`;

  return (
    <View className="flex-1 bg-background">
      <AppHeader
        title="Lịch tuần"
        subtitle={weekRange}
        right={
          <Pressable
            accessibilityLabel="Mở lịch tháng"
            className="size-9 items-center justify-center rounded-full bg-secondary active:opacity-60"
          >
            <CalIcon size={18} color={colors.foreground} />
          </Pressable>
        }
      />

      {/* Week navigation */}
      <View className="flex-row items-center justify-between px-5 py-3">
        <Pressable
          onPress={() => setWeekOffset((w) => w - 1)}
          accessibilityLabel="Tuần trước"
          className="size-9 items-center justify-center rounded-full bg-secondary active:opacity-60"
        >
          <ChevronLeft size={18} color={colors.foreground} />
        </Pressable>
        <View className="items-center">
          <Text className="text-sm font-bold text-foreground">
            {weekOffset === 0 ? 'Tuần này' : weekOffset > 0 ? `+${weekOffset} tuần` : `${weekOffset} tuần`}
          </Text>
          <Text className="text-[11px] text-muted-foreground">{weekRange}</Text>
        </View>
        <Pressable
          onPress={() => setWeekOffset((w) => w + 1)}
          accessibilityLabel="Tuần sau"
          className="size-9 items-center justify-center rounded-full bg-secondary active:opacity-60"
        >
          <ChevronRight size={18} color={colors.foreground} />
        </Pressable>
      </View>

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 32 }}
        showsVerticalScrollIndicator={false}
      >
        <Card className="overflow-hidden p-0">
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View>
              {/* Header row */}
              <View className="flex-row border-b border-border bg-secondary/40 px-2 py-2">
                <Text className="w-16 px-1 text-[11px] font-semibold text-muted-foreground">
                  Giờ
                </Text>
                {weekDates.map((d, i) => (
                  <View key={d} className="w-20 items-center px-1">
                    <Text className="text-[11px] font-semibold text-muted-foreground">
                      {WEEKDAY_LABELS[i]}
                    </Text>
                    <Text className="text-[10px] font-normal text-muted-foreground">
                      {getDayLabel(d)}
                    </Text>
                  </View>
                ))}
              </View>

              {/* Time rows */}
              {timeSlots.map((time) => (
                <View
                  key={time}
                  className="flex-row border-b border-border px-2 py-1.5 last:border-b-0"
                >
                  <View className="w-16 justify-start px-1">
                    <Text className="text-[11px] font-semibold text-muted-foreground">{time}</Text>
                  </View>
                  {weekDates.map((date) => {
                    const slot = slotsByDateTime.get(`${date}__${time}`);
                    const status = slot?.status ?? 'available';
                    const job = slot?.jobId ? getJob(slot.jobId) : undefined;

                    const isWorking = job && status === 'working';
                    const isAwaiting = job && status === 'available';
                    const isOffEmpty = !job && status === 'off';
                    const isAvailableEmpty = !job && status !== 'off';

                    return (
                      <View key={date} className="w-20 px-1">
                        {job ? (
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={`Mở chi tiết ${job.type}`}
                            onPress={() =>
                              router.push({ pathname: '/mechanic/jobs/detail', params: { id: job.id } })
                            }
                            className={cn(
                              'min-h-[44px] items-center justify-center rounded-xl border px-1 py-1 active:scale-95',
                              isWorking && 'border-primary bg-primary',
                              isAwaiting && 'border-warning/50 bg-warning/10',
                            )}
                          >
                            <Text
                              className={cn(
                                'truncate text-[10px] font-bold',
                                isWorking && 'text-primary-foreground',
                                isAwaiting && 'text-warning',
                              )}
                            >
                              {job.type}
                            </Text>
                            <Text
                              className={cn(
                                'truncate text-[10px] opacity-80',
                                isWorking && 'text-primary-foreground',
                                isAwaiting && 'text-warning',
                              )}
                            >
                              {job.vehicle.plate}
                            </Text>
                          </Pressable>
                        ) : (
                          <View
                            className={cn(
                              'min-h-[44px] items-center justify-center rounded-xl border border-dashed px-1 py-1',
                              isOffEmpty && 'border-border bg-secondary/30',
                              isAvailableEmpty && 'border-border bg-background',
                            )}
                          >
                            <Text className="text-[10px] text-muted-foreground">
                              {isOffEmpty ? 'Nghỉ' : 'Trống'}
                            </Text>
                          </View>
                        )}
                      </View>
                    );
                  })}
                </View>
              ))}
            </View>
          </ScrollView>
        </Card>

        {/* Legend */}
        <View className="mt-3 flex-row flex-wrap items-center gap-3 text-xs text-muted-foreground">
          <LegendDot className="bg-primary" label="Đang làm" />
          <LegendDot className="bg-warning/40 border border-warning/50" label="Chờ xử lý" />
          <LegendDot className="border border-dashed border-border bg-secondary/30" label="Trống / Nghỉ" />
        </View>

        <Card className="mt-4 border-primary/20 bg-primary/5 p-4">
          <Text className="text-xs leading-relaxed text-foreground">
            💡 <Text className="font-semibold">Mẹo:</Text> chạm vào ô job bất kỳ để mở chi tiết và cập nhật trạng thái.
          </Text>
        </Card>
      </ScrollView>
    </View>
  );
}

function LegendDot({ className, label }: { className: string; label: string }) {
  return (
    <View className="flex-row items-center gap-1.5">
      <View className={cn('size-3 rounded-full', className)} />
      <Text className="text-xs text-muted-foreground">{label}</Text>
    </View>
  );
}
