/**
 * Theme tokens — runtime hex cho các thành phần KHÔNG dùng được CSS variables.
 *
 * Vì sao cần file này?
 *  - NativeWind / `react-native-css-interop` giải quyết màu qua CSS variables cho
 *    `className` (`bg-primary`, `text-foreground`, ...).
 *  - Nhưng `lucide-react-native` nhận màu qua prop `color` (string hex), và
 *    `react-native-svg` KHÔNG kế thừa `currentColor` từ parent `Text`.
 *  - Vì vậy icon vẫn cần một giá trị hex runtime.
 *
 * File này là "nguồn sự thật" thứ hai cho màu: giá trị light/dark ở đây PHẢI
 * khớp với `app/global.css` (biến `--color-*`). Nếu sửa một chỗ thì sửa cả hai.
 *
 * Quy ước đặt tên:
 *  - Key trong file này dùng camelCase (`mutedForeground`) cho tiện trong JSX.
 *  - Biến CSS tương ứng dùng kebab-case (`--color-muted-foreground`).
 *  - Bảng ánh xạ nằm ở `CSS_VARIABLE_BY_TOKEN`.
 *
 * Cách dùng:
 *   const { colors } = useTheme();
 *   <Icon size={16} color={colors.primary} />
 */

/** Scheme đang hiệu lực. */
export type ThemeScheme = 'light' | 'dark';

/**
 * Token semantic — khớp 1-1 với `theme.colors` trong `nativewind.config.ts`.
 *
 * - `background` / `card`: nền bề mặt.
 * - `foreground` / `mutedForeground`: màu chữ.
 * - `primary` / `success` / `warning` / `destructive`: màu trạng thái.
 * - `*Foreground`: màu chữ ĐỌNG TRÊN nền tương ứng (dùng cho icon trong nút).
 * - `onNavy` / `onMint`: chữ trên nền brand cố định.
 * - `star` / `starEmpty` / `accent`: màu trang trí cố định (không đổi theo theme
 *   vì chúng là màu nhận diện, không phải màu bề mặt).
 */
export type ThemeTokenName =
  | 'background'
  | 'foreground'
  | 'card'
  | 'cardForeground'
  | 'secondary'
  | 'secondaryForeground'
  | 'muted'
  | 'mutedForeground'
  | 'border'
  | 'input'
  | 'ring'
  | 'primary'
  | 'primaryForeground'
  | 'destructive'
  | 'destructiveForeground'
  | 'success'
  | 'successForeground'
  | 'warning'
  | 'warningForeground'
  | 'navy'
  | 'onNavy'
  | 'onBrand'
  | 'mint'
  | 'onMint'
  | 'star'
  | 'starEmpty'
  | 'accent'
  | 'purple';

/** Tên biến CSS tương ứng (kebab-case) trong `app/global.css`. */
export const CSS_VARIABLE_BY_TOKEN: Record<ThemeTokenName, string> = {
  background: '--color-background',
  foreground: '--color-foreground',
  card: '--color-card',
  cardForeground: '--color-card-foreground',
  secondary: '--color-secondary',
  secondaryForeground: '--color-secondary-foreground',
  muted: '--color-muted',
  mutedForeground: '--color-muted-foreground',
  border: '--color-border',
  input: '--color-input',
  ring: '--color-ring',
  primary: '--color-primary',
  primaryForeground: '--color-primary-foreground',
  destructive: '--color-destructive',
  destructiveForeground: '--color-destructive-foreground',
  success: '--color-success',
  successForeground: '--color-success-foreground',
  warning: '--color-warning',
  warningForeground: '--color-warning-foreground',
  navy: '--color-navy',
  onNavy: '--color-on-navy',
  onBrand: '--color-on-brand',
  mint: '--color-mint',
  onMint: '--color-on-mint',
  star: '--color-star',
  starEmpty: '--color-star-empty',
  accent: '--color-accent',
  purple: '--color-purple',
};

/**
 * Bảng màu hex runtime, khớp 1-1 với `app/global.css`.
 *
 * Các màu trang trí (`star`, `starEmpty`, `accent`, `navy`, `mint`) giữ nguyên
 * ở cả hai mode vì chúng là màu nhận diện thương hiệu.
 */
export const themePalettes = {
  light: {
    background: '#ffffff',
    foreground: '#16202f',
    card: '#ffffff',
    cardForeground: '#16202f',
    secondary: '#f1f5f9',
    secondaryForeground: '#16202f',
    muted: '#f1f5f9',
    mutedForeground: '#64748b',
    border: '#e2e8f0',
    input: '#e2e8f0',
    ring: '#1974f7',
    primary: '#1974f7',
    primaryForeground: '#ffffff',
    destructive: '#ed3f3a',
    destructiveForeground: '#ffffff',
    success: '#145413',
    successForeground: '#ffffff',
    warning: '#b45309',
    warningForeground: '#ffffff',
    navy: '#16202f',
    onNavy: '#ffffff',
    onBrand: '#ffffff',
    mint: '#a9ffad',
    onMint: '#145413',
    star: '#fbbf24',
    starEmpty: '#cbd5e1',
    accent: '#f59e0b',
    purple: '#7c3aed',
  },
  dark: {
    background: '#0b1220',
    foreground: '#e2e8f0',
    card: '#131d30',
    cardForeground: '#e2e8f0',
    secondary: '#1e293b',
    secondaryForeground: '#e2e8f0',
    muted: '#1a2436',
    mutedForeground: '#94a3b8',
    border: '#27344a',
    input: '#334155',
    ring: '#60a5fa',
    primary: '#60a5fa',
    primaryForeground: '#0b1220',
    destructive: '#f87171',
    destructiveForeground: '#450a0a',
    success: '#4ade80',
    successForeground: '#052e16',
    warning: '#fbbf24',
    warningForeground: '#431a03',
    navy: '#16202f',
    onNavy: '#ffffff',
    onBrand: '#ffffff',
    mint: '#a9ffad',
    onMint: '#145413',
    star: '#fbbf24',
    starEmpty: '#475569',
    accent: '#fbbf24',
    purple: '#a78bfa',
  },
} as const satisfies Record<ThemeScheme, Record<ThemeTokenName, string>>;

export type ThemeColors = Record<ThemeTokenName, string>;

/**
 * Lấy màu hex theo token + scheme.
 *
 * Dùng ngoài React (hàm thuần) hoặc khi chưa có context.
 */
export function themeColor(
  token: ThemeTokenName,
  scheme: ThemeScheme = 'light',
): string {
  return themePalettes[scheme][token];
}
