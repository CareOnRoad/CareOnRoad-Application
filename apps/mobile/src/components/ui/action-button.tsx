import React from 'react';
import { Pressable, Text, type PressableProps } from 'react-native';
import { cn } from '@/lib/utils';

type Variant = 'primary' | 'secondary' | 'destructive' | 'ghost' | 'outline' | 'mint';
type Size = 'sm' | 'md';

const variantStyles: Record<Variant, string> = {
  primary: 'bg-primary text-primary-foreground',
  secondary: 'bg-secondary text-secondary-foreground',
  destructive: 'bg-destructive text-destructive-foreground',
  ghost: 'bg-transparent text-foreground',
  outline: 'border border-border bg-transparent text-foreground',
  mint: 'bg-mint text-on-mint',
};

/**
 * MÃ u chá»¯ theo variant.
 *
 * `variantStyles` Ä‘áº·t `text-*` trÃªn container â€” nhÆ°ng React Native KHÃ”NG káº¿
 * thá»«a `color` tá»« View/Pressable xuá»‘ng Text. NÃªn khi children lÃ  chuá»—i,
 * `<Text>` pháº£i tá»± mang class mÃ u chá»¯, náº¿u khÃ´ng sáº½ ra chá»¯ mÃ u máº·c Ä‘á»‹nh
 * (Ä‘en) â€” dá»… bá»‹ chÃ¬m hoáº·c máº¥t tÆ°Æ¡ng pháº£n trÃªn ná»n trÃ¹ng mÃ u.
 */
const variantTextStyles: Record<Variant, string> = {
  primary: 'text-primary-foreground',
  secondary: 'text-secondary-foreground',
  destructive: 'text-destructive-foreground',
  ghost: 'text-foreground',
  outline: 'text-foreground',
  mint: 'text-on-mint',
};

const sizeStyles: Record<Size, string> = {
  sm: 'rounded-xl px-3 py-2',
  md: 'rounded-2xl px-5 py-3',
};

const sizeText: Record<Size, string> = {
  sm: 'text-xs',
  md: 'text-sm',
};

/**
 * ActionButton - nÃºt hÃ nh Ä‘á»™ng chÃ­nh vá»›i 6 variant vÃ  2 size.
 *
 * Variants:
 *  - `primary`: CTA chÃ­nh (Submit, Save, Request Assistance...)
 *  - `destructive`: hÃ nh Ä‘á»™ng phÃ¡ huá»· (Delete, Cancel request...)
 *  - `outline`: CTA phá»¥ / neutral action.
 *  - `mint`: CTA nháº¥n máº¡nh trÃªn ná»n primary (CTA trÃªn hero card).
 *  - `secondary`: hÃ nh Ä‘á»™ng táº¡m (Filter, Sort...).
 *  - `ghost`: hÃ nh Ä‘á»™ng cá»±c nháº¹ (Close icon, link).
 *
 * Sizes:
 *  - `md` (máº·c Ä‘á»‹nh): padding Ä‘áº§y Ä‘á»§ `px-5 py-3`, dÃ¹ng cho form / hero CTA.
 *  - `sm`: padding nhá» `px-3 py-2`, dÃ¹ng cho CTA inline (trong card, in-row button).
 *
 * âš ï¸ Layout contract (sá»­a bug "nÃºt chá»‰ hiá»‡n pill mÃ u, khÃ´ng cÃ³ chá»¯"):
 *  - `className` cá»§a caller pháº£i Ã¡p lÃªn `<Pressable>` Gá»C â€” chÃ­nh Pressable
 *    má»›i lÃ  flex item cá»§a container cha (vÃ­ dá»¥ `flex-row gap-3`).
 *    Náº¿u bá»c thÃªm má»™t `<View>` bÃªn trong vÃ  Ä‘áº·t `flex-1` lÃªn View con,
 *    thÃ¬ `flex-1` = `flexBasis: 0%` khiáº¿n **chiá»u cao content box = 0**
 *    (padding váº«n cÃ²n) â†’ chá»¯ bá»‹ clip hoÃ n toÃ n, chá»‰ cÃ²n má»™t "pill" mÃ u.
 *  - KhÃ´ng dÃ¹ng `inline-flex`: React Native khÃ´ng há»— trá»£ `display:inline-flex`,
 *    NativeWind bá» qua class nÃ y (kÃ¨m cáº£nh bÃ¡o) â†’ pháº£i dÃ¹ng `flex-row` rÃµ rÃ ng.
 *  - KhÃ´ng dÃ¹ng `style={({ pressed }) => ...}` cÃ¹ng lÃºc vá»›i `className`:
 *    NativeWind ghi Ä‘Ã¨ `style` báº±ng style tá»« className. DÃ¹ng variant
 *    `active:` cá»§a Tailwind Ä‘á»ƒ cÃ³ feedback cáº£m á»©ng.
 */
export function ActionButton({
  children,
  variant = 'primary',
  size = 'md',
  className,
  fullWidth,
  disabled,
  ...props
}: ActionButtonProps) {
  const isDisabled = Boolean(disabled);
  return (
    <Pressable
      disabled={isDisabled}
      accessibilityRole="button"
      accessibilityState={{ disabled: isDisabled }}
      className={cn(
        'flex-row items-center justify-center gap-2 active:scale-[0.97] active:opacity-80',
        sizeStyles[size],
        variantStyles[variant],
        // `w-full` cho chiá»u rá»™ng; `shrink` Ä‘á»ƒ nhiá»u nÃºt trong `flex-row`
        // khÃ´ng trÃ n (RN máº·c Ä‘á»‹nh flexShrink = 0).
        fullWidth && 'w-full self-stretch shrink',
        isDisabled && 'opacity-50',
        className,
      )}
      {...props}
    >
      {typeof children === 'string' ? (
        <Text className={cn('font-semibold', sizeText[size], variantTextStyles[variant])}>
          {children}
        </Text>
      ) : (
        children
      )}
    </Pressable>
  );
}

interface ActionButtonProps extends Omit<PressableProps, 'children'> {
  variant?: Variant;
  size?: Size;
  fullWidth?: boolean;
  className?: string;
  children: React.ReactNode;
}
