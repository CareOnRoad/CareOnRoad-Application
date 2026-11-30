import React, { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Link } from 'expo-router';
import {
  Bike,
  Eye,
  EyeOff,
  Lock,
  LucideIcon,
  Mail,
  Phone,
  User as UserIcon,
  Wrench,
} from 'lucide-react-native';

import { useAuth } from '@/contexts/auth-context';
import { Banner } from '@/components/ui/banner';
import type { AuthRole } from '@/lib/auth-types';
import { isAccountAlreadyRegisteredError } from '@/lib/auth-errors';
import { cn } from '@/lib/utils';
import { useThemeColors } from '@/contexts/theme-context';

/**
 * Màn hình đăng ký.
 *
 * Design principles:
 *  - Role selector 2-card lớn, dùng icon + mô tả để user hiểu ngay.
 *  - Active state dùng màu nhấn của role: rider = brand-blue, mechanic = mint.
 *  - Form fields có icon, label uppercase tracking-wide để rõ vai trò.
 *  - Validation client-side hiển thị inline.
 */
export default function RegisterScreen() {
  const colors = useThemeColors();
  const { register, isBackendConfigured } = useAuth();
  // Backend đã hỗ trợ `account_type: 'rider' | 'mechanic'` trong POST
  // /api/v1/auth/profile. Người dùng có thể chọn role ngay khi đăng ký; nếu
  // chọn mechanic sẽ được gán role + tạo mechanic_profiles.pending (chờ admin duyệt).
  const [role, setRole] = useState<AuthRole>('rider');
  // Backend đã sẵn sàng nhận account_type nên luôn cho phép chọn cả 2 role.
  const allowMechanicRole = true;
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Tài khoản đã tồn tại → hiện nút chuyển sang màn Đăng nhập. */
  const [accountExists, setAccountExists] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const onSubmit = async () => {
    setError(null);
    setAccountExists(false);
    setNotice(null);

    if (!name.trim()) {
      setError('Vui lòng nhập họ và tên');
      return;
    }
    if (!email.trim()) {
      setError('Vui lòng nhập email');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Email không hợp lệ');
      return;
    }
    if (!phone.trim()) {
      setError('Vui lòng nhập số điện thoại');
      return;
    }
    if (password.length < 6) {
      setError('Mật khẩu cần ít nhất 6 ký tự');
      return;
    }

    setSubmitting(true);
    try {
      const result = await register({
        role,
        name: name.trim(),
        email: email.trim(),
        phone: phone.trim(),
        password,
      });
      // Thành công có session → (auth)/_layout tự chuyển sang app theo role.
      if (result.needsEmailConfirmation) {
        setNotice(
          `Đã gửi email xác nhận tới ${email.trim()}. Vui lòng mở email, xác nhận tài khoản rồi đăng nhập.`,
        );
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Đăng ký thất bại';
      // Tài khoản đã tồn tại: hướng dẫn user sang màn đăng nhập thay vì
      // để user bị kẹt ở màn đăng ký.
      if (isAccountAlreadyRegisteredError(e)) {
        setAccountExists(true);
        // `message` đã mô tả đúng nguyên nhân (email đã có + sai mật khẩu,
        // hoặc chưa xác nhận email) nên không nối thêm câu gợi ý chung chung
        // "dùng chính email và mật khẩu này" — câu đó sai khi mật khẩu đã khác.
        setError(message);
      } else {
        setError(message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-navy" edges={['top', 'bottom']}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        className="flex-1"
      >
        <ScrollView
          contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 24, paddingTop: 32, paddingBottom: 32 }}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Header */}
          <View className="items-center">
            <Text className="text-2xl font-bold text-on-navy">Tạo tài khoản</Text>
            <Text className="mt-1 text-sm text-on-navy/60">Tham gia CareOnRoad ngay hôm nay</Text>
          </View>

          {/* Role selector */}
          {allowMechanicRole ? (
            <View className="mt-6 flex-row gap-3">
              <RoleCard
                role="rider"
                active={role === 'rider'}
                icon={Bike}
                title="Rider"
                subtitle="Người dùng xe máy"
                onPress={() => setRole('rider')}
              />
              <RoleCard
                role="mechanic"
                active={role === 'mechanic'}
                icon={Wrench}
                title="Thợ sửa xe"
                subtitle="Mechanic"
                onPress={() => setRole('mechanic')}
              />
            </View>
          ) : null}

          {isBackendConfigured && (
            <View className="mt-5">
              <Banner
                tone="info"
                title={
                  role === 'mechanic'
                    ? 'Đăng ký tài khoản Thợ sửa xe'
                    : 'Đăng ký tài khoản Rider'
                }
                description={
                  role === 'mechanic'
                    ? 'Tài khoản Thợ sửa xe sẽ được tạo với trạng thái "chờ duyệt" và cần admin phê duyệt trước khi có thể nhận đơn cứu hộ.'
                    : 'Sau khi đăng ký, bạn có thể dùng chatbot AI để được tư vấn sự cố xe và gửi yêu cầu cứu hộ ngay.'
                }
              />
            </View>
          )}

          {error && (
            <View className="mt-5">
              <Banner tone="error" description={error} />
              {accountExists && (
                <Link href="/login" asChild>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Đi tới màn đăng nhập"
                    className="mt-3 items-center justify-center rounded-2xl border border-white/15 bg-white/5 py-3 active:scale-[0.98]"
                  >
                    <Text className="text-sm font-semibold text-primary">
                      Đi tới màn Đăng nhập
                    </Text>
                  </Pressable>
                </Link>
              )}
            </View>
          )}

          {notice && (
            <View className="mt-5">
              <Banner tone="success" title="Đăng ký thành công" description={notice} />
            </View>
          )}

          {!isBackendConfigured && (
            <View className="mt-5">
              <Banner
                tone="info"
                title="Chế độ Demo"
                description="Tài khoản sẽ được lưu local. Khi tích hợp backend, tài khoản sẽ đồng bộ lên server."
              />
            </View>
          )}

          {/* Form */}
          <View className="mt-6 gap-5">
            <View className="gap-1.5">
              <Text className="text-xs font-semibold uppercase tracking-wider text-on-navy/70">
                Họ và tên
              </Text>
              <View className="flex-row items-center gap-2 rounded-2xl border border-white/15 bg-white/5 px-4">
                <UserIcon size={18} color={colors.onNavy} />
                <TextInput
                  value={name}
                  onChangeText={setName}
                  placeholder="Nguyễn Văn A"
                  placeholderTextColor={colors.onNavy}
                  autoCapitalize="words"
                  accessibilityLabel="Họ và tên"
                  className="flex-1 py-3.5 text-sm text-on-navy"
                />
              </View>
            </View>

            <View className="gap-1.5">
              <Text className="text-xs font-semibold uppercase tracking-wider text-on-navy/70">
                Email
              </Text>
              <View className="flex-row items-center gap-2 rounded-2xl border border-white/15 bg-white/5 px-4">
                <Mail size={18} color={colors.onNavy} />
                <TextInput
                  value={email}
                  onChangeText={setEmail}
                  placeholder="email@example.com"
                  placeholderTextColor={colors.onNavy}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  accessibilityLabel="Email"
                  className="flex-1 py-3.5 text-sm text-on-navy"
                />
              </View>
            </View>

            <View className="gap-1.5">
              <Text className="text-xs font-semibold uppercase tracking-wider text-on-navy/70">
                Số điện thoại
              </Text>
              <View className="flex-row items-center gap-2 rounded-2xl border border-white/15 bg-white/5 px-4">
                <Phone size={18} color={colors.onNavy} />
                <TextInput
                  value={phone}
                  onChangeText={setPhone}
                  placeholder="+84 9x xxx xxxx"
                  placeholderTextColor={colors.onNavy}
                  keyboardType="phone-pad"
                  accessibilityLabel="Số điện thoại"
                  className="flex-1 py-3.5 text-sm text-on-navy"
                />
              </View>
            </View>

            <View className="gap-1.5">
              <Text className="text-xs font-semibold uppercase tracking-wider text-on-navy/70">
                Mật khẩu
              </Text>
              <View className="flex-row items-center gap-2 rounded-2xl border border-white/15 bg-white/5 px-4">
                <Lock size={18} color={colors.onNavy} />
                <TextInput
                  value={password}
                  onChangeText={setPassword}
                  placeholder="Ít nhất 6 ký tự"
                  placeholderTextColor={colors.onNavy}
                  secureTextEntry={!showPassword}
                  accessibilityLabel="Mật khẩu"
                  className="flex-1 py-3.5 text-sm text-on-navy"
                />
                <Pressable
                  onPress={() => setShowPassword((v) => !v)}
                  accessibilityRole="button"
                  accessibilityLabel={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                  className="p-1"
                  hitSlop={8}
                >
                  {showPassword ? (
                    <EyeOff size={18} color={colors.onNavy} />
                  ) : (
                    <Eye size={18} color={colors.onNavy} />
                  )}
                </Pressable>
              </View>
            </View>

            <Pressable
              onPress={onSubmit}
              disabled={submitting}
              accessibilityRole="button"
              accessibilityLabel="Tạo tài khoản"
              className={cn(
                'mt-2 items-center justify-center rounded-2xl py-4 active:scale-[0.98]',
                'bg-primary',
                submitting && 'opacity-70',
              )}
            >
              {submitting ? (
                <ActivityIndicator color={colors.onNavy} />
              ) : (
                <Text className="text-base font-semibold text-on-navy">
                  Tạo tài khoản {role === 'rider' ? 'Rider' : 'Thợ sửa xe'}
                </Text>
              )}
            </Pressable>
          </View>

          {/* Login link */}
          <View className="mt-6 flex-row items-center justify-center gap-1.5">
            <Text className="text-sm text-on-navy/60">Đã có tài khoản?</Text>
            <Link href="/login" asChild>
              <Pressable hitSlop={8}>
                <Text className="text-sm font-semibold text-primary">Đăng nhập</Text>
              </Pressable>
            </Link>
          </View>

          <Text className="mt-6 text-center text-[11px] text-on-navy/30">
            Bằng việc đăng ký, bạn đồng ý với{' '}
            <Text className="text-on-navy/40 underline">Điều khoản sử dụng</Text>
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function RoleCard({
  active,
  icon: Icon,
  title,
  subtitle,
  onPress,
}: {
  role: AuthRole;
  active: boolean;
  icon: LucideIcon;
  title: string;
  subtitle: string;
  onPress: () => void;
}) {
  const colors = useThemeColors();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      accessibilityLabel={`Đăng ký với vai trò ${title}`}
      className={cn(
        'flex-1 items-center rounded-2xl border bg-white/5 p-4 active:scale-[0.98]',
        active ? 'border-primary bg-primary/15' : 'border-white/10',
      )}
    >
      <View
        className={cn(
          'mb-2 size-12 items-center justify-center rounded-2xl',
          active ? 'bg-primary/20' : 'bg-white/10',
        )}
      >
        <Icon size={22} color={active ? colors.onNavy : colors.onNavy} />
      </View>
      <Text className="text-base font-bold text-on-navy">{title}</Text>
      <Text className="mt-0.5 text-xs text-on-navy/60">{subtitle}</Text>
    </Pressable>
  );
}
