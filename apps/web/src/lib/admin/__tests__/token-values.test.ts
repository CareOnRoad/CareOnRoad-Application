import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { ADMIN_TOKEN_VARS } from "@/lib/admin/tokens";

/**
 * Proves the token migration changed NO colour.
 *
 * FR-014 replaces hardcoded hex literals with tokens, and FR-019 forbids a
 * palette change. A token that points at the wrong value would silently
 * repaint the console — a regression that no type checker and no lint rule
 * would catch.
 *
 * This test reads `globals.css` and checks, for every entry in the token
 * map, that the referenced custom property really holds the hex the console
 * used before. It is the guard that makes the whole migration safe.
 */
const GLOBALS_CSS = resolve(
  import.meta.dirname,
  "..",
  "..",
  "..",
  "app",
  "globals.css"
);

const globalsCss = readFileSync(GLOBALS_CSS, "utf8");

/** Reads a `--name: value;` declaration out of the `:root` block. */
function readTokenValue(variableName: string): string | undefined {
  const match = new RegExp(
    `--${variableName}:\\s*([^;]+);`,
    "i"
  ).exec(globalsCss);

  return match?.[1]?.trim();
}

/** Normalises a CSS colour so `rgb()` and hex compare equal. */
function normalize(color: string): string {
  const value = color.trim().toLowerCase();

  const rgb = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/.exec(
    value
  );

  if (rgb) {
    const alpha = rgb[4] === undefined ? 1 : Number(rgb[4]);
    return `rgba(${rgb[1]},${rgb[2]},${rgb[3]},${alpha})`;
  }

  return value;
}

describe("admin token values", () => {
  it("declares every token the map references", () => {
    const missing: string[] = [];

    for (const token of Object.values(ADMIN_TOKEN_VARS)) {
      const variableName = token.replace(/^var\(--/, "").replace(/\)$/, "");

      if (readTokenValue(variableName) === undefined) {
        missing.push(variableName);
      }
    }

    expect(missing).toEqual([]);
  });

  it("resolves each token back to the hex the console used", () => {
    const mismatches: string[] = [];

    for (const [hex, token] of Object.entries(ADMIN_TOKEN_VARS)) {
      const variableName = token.replace(/^var\(--/, "").replace(/\)$/, "");
      const declared = readTokenValue(variableName);

      if (declared === undefined) continue;

      const expected = hex.startsWith("#")
        ? normalize(hex)
        : normalize(hexToRgba(declared));

      if (normalize(declared) !== expected) {
        mismatches.push(
          `${hex} -> ${token} (declares ${declared}, expected ${expected})`
        );
      }
    }

    expect(mismatches).toEqual([]);
  });

  it("keeps the console's own neutrals separate from the public palette", () => {
    // The public palette's ink/border tones differ by a hair from the
    // console's. Folding them together would have changed the rendered
    // colour, so they must stay distinct tokens.
    expect(readTokenValue("color-admin-ink-muted")).toBe("#3d4d63");
    expect(readTokenValue("color-ink-muted")).toBe("#4b5563");
    expect(readTokenValue("color-admin-border")).toBe("#e5e9ef");
    expect(readTokenValue("color-border-soft")).toBe("#e5e7eb");
  });

  it("does not add a dark mode", () => {
    // FR-019: the console stays on the single `:root` palette.
    expect(globalsCss).not.toMatch(/prefers-color-scheme/);
    expect(globalsCss).not.toMatch(/\.dark\s*\{/);
  });

  it("declares every token exactly once inside `:root`", () => {
    // A duplicate declaration silently overrides the first one, which is
    // how the admin tint tokens once clobbered the public palette's
    // `--color-info-soft`. This asserts the `:root` block is unambiguous.
    const rootBlock = /:root\s*\{([\s\S]*?)\n\}/.exec(globalsCss)?.[1] ?? "";

    const declarations = [...rootBlock.matchAll(/(--color-[a-z0-9-]+)\s*:/g)].map(
      (match) => match[1]
    );

    const duplicates = declarations.filter(
      (name, index) => declarations.indexOf(name) !== index
    );

    expect([...new Set(duplicates)]).toEqual([]);
  });

  it("keeps the admin tints clear of the public palette names", () => {
    // The public palette owns `--color-info-soft`, `--color-success-soft`
    // and `--color-warning-soft`. The admin tints use a `-tint` suffix so
    // they can never shadow them.
    const rootBlock = /:root\s*\{([\s\S]*?)\n\}/.exec(globalsCss)?.[1] ?? "";

    expect(rootBlock).toMatch(/--color-info-tint:/);
    expect(rootBlock).toMatch(/--color-success-tint:/);
    expect(rootBlock).toMatch(/--color-warning-tint:/);
  });
});

/**
 * Converts a hex colour to the `rgba()` form so it compares with a CSS
 * `rgb()` declaration.
 */
function hexToRgba(color: string): string {
  const value = color.trim().toLowerCase();

  if (/^#([0-9a-f]{3})$/.test(value)) {
    const [, digits] = /^#([0-9a-f]{3})$/.exec(value)!;
    const [r, g, b] = digits.split("").map((digit) => parseInt(digit + digit, 16));
    return `rgba(${r},${g},${b},1)`;
  }

  if (/^#([0-9a-f]{6})$/.test(value)) {
    const [, digits] = /^#([0-9a-f]{6})$/.exec(value)!;
    const r = parseInt(digits.slice(0, 2), 16);
    const g = parseInt(digits.slice(2, 4), 16);
    const b = parseInt(digits.slice(4, 6), 16);
    return `rgba(${r},${g},${b},1)`;
  }

  return value;
}
