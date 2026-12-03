/**
 * The admin console's colour tokens.
 *
 * FR-014 replaces every hardcoded hex in `apps/web/src/components/admin/**`
 * and `apps/web/src/app/admin/**` with a token. This map is the CONTRACT
 * that says which CSS variable replaces which literal.
 *
 * Two properties make the replacement safe:
 *
 *  1. **No colour changes.** Every token resolves to the EXACT hex the
 *     console used before, so swapping a literal for a token is a pure
 *     refactor with no visual difference. FR-019 also forbids a palette
 *     change, so the token values in `globals.css` are the ones already in
 *     use. This is why the console has its OWN `--color-admin-*` neutrals:
 *     the public palette's ink/border tones differ by a hair, and folding
 *     them together would have changed the rendered colour.
 *  2. **The map is exhaustive.** `scripts/audit-admin-tokens.cjs` fails on
 *     any hex the console still hardcodes, so a new colour cannot slip past
 *     the audit — it has to be given a token here first.
 *
 * The variable names match the `--color-*` custom properties declared in
 * `apps/web/src/app/globals.css`, which Tailwind picks up through
 * `@theme inline`.
 */

/**
 * The hex → CSS variable map.
 *
 * Keys are lowercase hex literals, exactly as they appear in the source.
 */
export const ADMIN_TOKEN_VARS: Record<string, string> = {
  // Ink — text on light surfaces.
  "#162130": "var(--color-admin-ink)",
  "#3d4d63": "var(--color-admin-ink-muted)",
  "#6b7a8d": "var(--color-admin-ink-subtle)",
  "#6b7280": "var(--color-admin-ink-quiet)",
  "#9aa7b6": "var(--color-ink-disabled)",

  // Surfaces and borders.
  "#e5e9ef": "var(--color-admin-border)",
  "#f3f5f8": "var(--color-admin-surface)",
  "#f8fafc": "var(--color-admin-surface-row)",
  "#f1f4f8": "var(--color-admin-surface-inset)",

  // Status colours. The `-strong` variants are the darker text/border tones
  // the console used for the "solid" versions of a status.
  "#3d6dcc": "var(--color-info-strong)",
  "#b3131d": "var(--color-danger-text)",
  "#93000a": "var(--color-danger-strong)",
  "#fc555f": "var(--color-danger-border)",
  "#00a23a": "var(--color-success-border)",
  "#007a2b": "var(--color-success-strong)",
  "#d97706": "var(--color-warning-border)",
  "#9a5b00": "var(--color-warning-strong)"
};

/**
 * The token for a hex literal, or `undefined` when the colour has no token.
 *
 * The lookup is case-insensitive so `#FFF` and `#fff` resolve alike, but the
 * map itself keeps the lowercase keys it was written with.
 */
export function tokenForHex(hex: string): string | undefined {
  return ADMIN_TOKEN_VARS[hex.toLowerCase()];
}
