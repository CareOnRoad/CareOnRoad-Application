import type { Config } from 'tailwindcss';

/**
 * NativeWind config cho CareOnRoad mobile.
 *
 * Design principles (giữ nhất quán với backend):
 *  - Primary action: brand-blue (#1974f7)
 *  - Background chính: navy (#16202f) cho dark hero, trắng cho content area
 *  - Success: green (#145413) + mint (#a9ffad) cho highlight
 *  - Destructive / alerts: brand-red (#ed3f3a) / red-500
 *  - Warning: amber-500 (cảnh báo thân thiện)
 *  - Neutrals: tailwind slate/gray (foreground, muted-foreground, border, ...)
 *
 * ─────────────────────────────────────────────────────────────────────────
 * DARK MODE
 * ─────────────────────────────────────────────────────────────────────────
 * Mọi màu semantic đi qua CSS variables khai báo trong `app/global.css`:
 *   :root        → giá trị light
 *   .dark:root   → giá trị dark
 *
 * `react-native-css-interop` tự resolve biến theo color scheme hiệu lực và
 * tự re-render component khi hệ điều hành (hoặc app) đổi sáng/tối.
 *
 * ⚠️ Bắt buộc dùng `rgb(var(--x) / <alpha-value>)`:
 *   - Dạng này cho phép opacity modifier (`bg-primary/10`, `text-primary/80`).
 *   - Native preset tắt core plugin `backgroundOpacity`, nên `--tw-bg-opacity`
 *     không hoạt động → phải dùng `<alpha-value>`.
 *   - Giá trị biến phải là "<r> <g> <b>" (khoảng cách phân tách), không phải hex.
 *
 * NativeWind compile các className xuất hiện trong code. Vì một số class được
 * sinh ra linh động (tone variants, opacity modifiers), ta khai báo safelist
 * để đảm bảo chúng không bị strip trong production bundle.
 */

/** Màu semantic gắn với CSS variable trong `app/global.css`. */
const token = (name: string) => `rgb(var(--color-${name}) / <alpha-value>)`;

export default {
  content: ['./src/**/*.{ts,tsx}', './app/**/*.{ts,tsx}'],
  presets: [require('nativewind/preset')],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        // Brand cố định — KHÔNG đổi theo theme (nhận diện thương hiệu).
        navy: '#16202f',
        green: '#145413',
        mint: '#a9ffad',
        'brand-blue': '#1974f7',
        'brand-red': '#ed3f3a',

        // Semantic (tương thích class `bg-primary`, `text-foreground`, ...)
        primary: token('primary'),
        'primary-foreground': token('primary-foreground'),
        destructive: token('destructive'),
        'destructive-foreground': token('destructive-foreground'),
        success: token('success'),
        'success-foreground': token('success-foreground'),
        warning: token('warning'),
        'warning-foreground': token('warning-foreground'),
        foreground: token('foreground'),
        background: token('background'),
        muted: token('muted'),
        'muted-foreground': token('muted-foreground'),
        secondary: token('secondary'),
        'secondary-foreground': token('secondary-foreground'),
        card: token('card'),
        'card-foreground': token('card-foreground'),
        border: token('border'),
        input: token('input'),
        ring: token('ring'),

        // Chữ trên nền brand cố định (navy / mint).
        'on-navy': token('on-navy'),
        'on-mint': token('on-mint'),

        // Màu trang trí cố định.
        star: token('star'),
        'star-empty': token('star-empty'),
        accent: token('accent'),
        purple: token('purple'),
      },
      borderRadius: {
        xs: '8px',
        sm: '12px',
        md: '16px',
        lg: '20px',
        xl: '24px',
        '2xl': '32px',
        '3xl': '40px',
      },
      fontSize: {
        '2xs': ['10px', { lineHeight: '14px' }],
      },
    },
  },
  safelist: [
    // === Brand semantic colors ===
    'bg-primary',
    'text-primary',
    'bg-primary-foreground',
    'text-primary-foreground',
    'bg-destructive',
    'text-destructive',
    'text-destructive-foreground',
    'border-destructive',
    'bg-destructive/10',
    'bg-success',
    'text-success',
    'text-success-foreground',
    'bg-success/10',
    'bg-success/15',
    'bg-success/20',
    'text-success/15',
    'bg-warning',
    'text-warning',
    'text-warning-foreground',
    'bg-warning/10',
    'bg-warning/15',
    'bg-warning/20',
    'bg-warning/40',
    'border-warning/30',
    'border-warning/40',
    'border-warning/50',
    'border-warning/60',
    'bg-purple/15',
    'text-purple',
    'text-on-navy',
    'text-on-mint',
    'bg-on-mint',
    'text-primary-foreground',
    'text-primary-foreground/70',
    'text-primary-foreground/80',
    'bg-primary-foreground/20',
    'text-destructive-foreground',
    'text-destructive-foreground/85',
    'text-success-foreground',
    'text-success-foreground/85',
    'text-on-navy',
    'text-on-navy/60',
    'text-on-navy/70',
    'text-on-navy/80',

    // === Red palette (alerts / errors) ===
    'bg-red-500',
    'bg-red-500/15',
    'bg-red-500/10',
    'text-red-500',
    'text-red-400',
    'text-red-400/80',
    'border-red-500/40',
    'border-red-500/30',

    // === Amber palette (warnings) ===
    'bg-amber-500/15',
    'bg-amber-500/10',
    'text-amber-500',
    'text-amber-600',
    'text-amber-400',
    'text-amber-400/80',
    'text-amber-700',
    'text-amber-700/80',
    'border-amber-500/40',
    'border-amber-500/30',

    // === Green palette (success / mint) ===
    'bg-green',
    'bg-green/15',
    'bg-green/10',
    'text-green',
    'bg-mint',
    'bg-mint/20',
    'text-mint',
    'border-mint/30',

    // === Navy (hero / dark header) ===
    'bg-navy',
    'bg-navy/10',
    'text-navy',
    'border-navy/20',

    // === Surfaces ===
    'bg-card',
    'text-card-foreground',
    'bg-background',
    'text-foreground',
    'text-muted-foreground',
    'bg-muted',
    'bg-secondary',
    'text-secondary-foreground',
    'border-border',
    'border-input',
    'ring-primary/30',
    'ring-primary/20',
    'ring-white/20',

    // === Overlays ===
    'bg-white/5',
    'bg-white/10',
    'bg-white/15',
    'bg-white/20',
    'bg-black/30',
    'bg-black/40',
    'bg-black/50',
    'bg-navy/30',
    'bg-navy/40',
    'bg-navy/50',

    // === Variant opacities ===
    'bg-primary/5',
    'bg-primary/10',
    'border-primary',
    'border-primary/30',
    'bg-primary/15',
    'bg-primary/20',
    'bg-green/20',
    'bg-destructive/5',
    'bg-destructive/15',
    'bg-amber-500/20',
    'bg-amber-500/40',
    'bg-secondary/30',
    'bg-secondary/40',

    // === Translation utilities (toggle switch) ===
    'translate-x-0.5',
    'translate-x-5',

    // === Active state for clickable list rows ===
    'active:bg-secondary/40',
    'active:bg-secondary/30',
    'active:opacity-60',
  ],
} satisfies Config;
