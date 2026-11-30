import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { Phone, MapPin } from 'lucide-react-native';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import type { MechanicCustomer } from '@/lib/mechanic-types';
import { useThemeColors } from '@/contexts/theme-context';

export function CustomerCard({ customer }: { customer: MechanicCustomer }) {
  const colors = useThemeColors();
  return (
    <Card className="p-4">
      <View className="flex-row items-center gap-3">
        <View className="size-12 shrink-0 items-center justify-center rounded-full bg-secondary">
          <Text className="text-base font-bold text-foreground">{customer.name.charAt(0)}</Text>
        </View>
        <View className="min-w-0 flex-1">
          <Text className="truncate font-semibold text-foreground">{customer.name}</Text>
          <View className="mt-0.5 flex-row items-center gap-1">
            <Phone size={14} color={colors.mutedForeground} />
            <Text className="text-xs text-muted-foreground">{customer.phone}</Text>
          </View>
        </View>
        <Pressable
          accessibilityLabel={`Gọi ${customer.name}`}
          className="size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 active:opacity-60"
        >
          <Phone size={16} color={colors.primary} />
        </Pressable>
      </View>
      <View className="mt-3 flex-row items-center gap-2">
        <MapPin size={14} color={colors.mutedForeground} />
        <Text className="text-xs text-muted-foreground">Khách hàng thân thiết</Text>
        <Badge tone="green" className="ml-auto">
          <Text className="text-xs font-semibold text-success">Đã xác thực</Text>
        </Badge>
      </View>
    </Card>
  );
}
