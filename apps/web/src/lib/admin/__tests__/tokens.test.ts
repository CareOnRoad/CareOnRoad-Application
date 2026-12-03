import { describe, expect, it } from "vitest";

import { ADMIN_TOKEN_VARS } from "@/lib/admin/tokens";

/**
 * Guards the admin console's colour tokens.
 *
 * FR-014 requires every hardcoded hex in the admin surfaces to become a
 * token. The mapping below is the CONTRACT between the codemod and the
 * palette: it says which CSS variable replaces which literal.
 *
 * Two rules make this map safe to assert:
 *
 *  1. **No colour may change.** Every token resolves to the exact hex the
 *     console used before, so replacing a literal with a token is a pure
 *     refactor. FR-019 also forbids a palette change.
 *  2. **The map must be exhaustive.** If a hex appears in the admin surfaces
 *     and has no token, the codemod cannot replace it — and a future hex
 *     would silently bypass the audit.
 *
 * The "exhaustive" half is enforced by `scripts/audit-admin-tokens.cjs`,
 * which fails on any hex the console still hardcodes.
 */
describe("ADMIN_TOKEN_VARS", () => {
  it("maps the primary ink colours", () => {
    expect(ADMIN_TOKEN_VARS["#162130"]).toBe("var(--color-admin-ink)");
    expect(ADMIN_TOKEN_VARS["#3d4d63"]).toBe("var(--color-admin-ink-muted)");
    expect(ADMIN_TOKEN_VARS["#6b7a8d"]).toBe("var(--color-admin-ink-subtle)");
    expect(ADMIN_TOKEN_VARS["#6b7280"]).toBe("var(--color-admin-ink-quiet)");
  });

  it("maps the borders and surfaces", () => {
    expect(ADMIN_TOKEN_VARS["#e5e9ef"]).toBe("var(--color-admin-border)");
    expect(ADMIN_TOKEN_VARS["#f3f5f8"]).toBe("var(--color-admin-surface)");
    expect(ADMIN_TOKEN_VARS["#f8fafc"]).toBe("var(--color-admin-surface-row)");
    expect(ADMIN_TOKEN_VARS["#f1f4f8"]).toBe("var(--color-admin-surface-inset)");
  });

  it("maps the status colours", () => {
    expect(ADMIN_TOKEN_VARS["#3d6dcc"]).toBe("var(--color-info-strong)");
    expect(ADMIN_TOKEN_VARS["#b3131d"]).toBe("var(--color-danger-text)");
    expect(ADMIN_TOKEN_VARS["#93000a"]).toBe("var(--color-danger-strong)");
    expect(ADMIN_TOKEN_VARS["#fc555f"]).toBe("var(--color-danger-border)");
    expect(ADMIN_TOKEN_VARS["#00a23a"]).toBe("var(--color-success-border)");
    expect(ADMIN_TOKEN_VARS["#007a2b"]).toBe("var(--color-success-strong)");
    expect(ADMIN_TOKEN_VARS["#d97706"]).toBe("var(--color-warning-border)");
    expect(ADMIN_TOKEN_VARS["#9a5b00"]).toBe("var(--color-warning-strong)");
  });

  it("maps the disabled ink", () => {
    expect(ADMIN_TOKEN_VARS["#9aa7b6"]).toBe("var(--color-ink-disabled)");
  });

  it("never maps a colour to itself", () => {
    for (const [hex, token] of Object.entries(ADMIN_TOKEN_VARS)) {
      expect(token).not.toBe(hex);
      expect(token.startsWith("var(--color-")).toBe(true);
    }
  });

  it("covers every colour the admin console used", () => {
    // The 17 literals the console actually contained. A new one must be
    // added here deliberately, with a token, or the audit fails.
    expect(Object.keys(ADMIN_TOKEN_VARS).sort()).toEqual(
      [
        "#007a2b",
        "#00a23a",
        "#162130",
        "#3d4d63",
        "#3d6dcc",
        "#6b7280",
        "#6b7a8d",
        "#9a5b00",
        "#9aa7b6",
        "#b3131d",
        "#d97706",
        "#e5e9ef",
        "#f1f4f8",
        "#f3f5f8",
        "#f8fafc",
        "#fc555f",
        "#93000a"
      ].sort()
    );
  });
});
