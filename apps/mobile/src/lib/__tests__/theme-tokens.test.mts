import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

/**
 * Theme tokens — hai nguồn màu phải luôn KHỚP NHAU:
 *
 *  1. `app/global.css` → biến CSS `--color-*` (dùng cho `className`).
 *  2. `src/lib/theme-tokens.ts` → `themePalettes` hex runtime (dùng cho icon
 *     lucide, vì `react-native-svg` không kế thừa `currentColor`).
 *
 * Nếu lệch, icon sẽ màu khác với nền/chữ xung quanh → test này chặn điều đó.
 */
const { themePalettes, CSS_VARIABLE_BY_TOKEN } = await import("@/lib/theme-tokens");
type ThemeTokenName = keyof typeof CSS_VARIABLE_BY_TOKEN;

const HERE = dirname(fileURLToPath(import.meta.url));
const GLOBAL_CSS = join(HERE, "..", "..", "..", "app", "global.css");
const CSS_TEXT = readFileSync(GLOBAL_CSS, "utf8");

/** Trích giá trị "r g b" của một biến trong một khối CSS. */
function cssVarValue(block: string, variable: string): string | null {
  const match = new RegExp(
    `${variable.replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&")}\\s*:\\s*([^;]+);`,
  ).exec(block);
  return match ? match[1].trim() : null;
}

/** Cắt `:root { ... }` và `.dark:root { ... }` ra khỏi global.css. */
function extractBlock(selector: string): string {
  const start = CSS_TEXT.indexOf(`${selector} {`);
  assert.notEqual(start, -1, `global.css phải có khối "${selector} { ... }"`);
  const open = CSS_TEXT.indexOf("{", start);
  const close = CSS_TEXT.indexOf("}", open);
  return CSS_TEXT.slice(open + 1, close);
}

const LIGHT_BLOCK = extractBlock(":root");
const DARK_BLOCK = extractBlock(".dark:root");

function hexToRgbTriplet(hex: string): string {
  const normalized = hex.replace("#", "").trim();
  const full =
    normalized.length === 3
      ? normalized
          .split("")
          .map((c) => c + c)
          .join("")
      : normalized;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  return `${r} ${g} ${b}`;
}

test("mọi token đều có biến CSS tương ứng", () => {
  const tokens = Object.keys(CSS_VARIABLE_BY_TOKEN) as ThemeTokenName[];
  assert.ok(tokens.length > 0);
  for (const token of tokens) {
    const variable = CSS_VARIABLE_BY_TOKEN[token];
    assert.ok(
      cssVarValue(LIGHT_BLOCK, variable) !== null,
      `global.css thiếu ${variable} trong :root`,
    );
    assert.ok(
      cssVarValue(DARK_BLOCK, variable) !== null,
      `global.css thiếu ${variable} trong .dark:root`,
    );
  }
});

test("bảng màu runtime khớp biến CSS ở cả light và dark", () => {
  for (const token of Object.keys(CSS_VARIABLE_BY_TOKEN) as ThemeTokenName[]) {
    const variable = CSS_VARIABLE_BY_TOKEN[token];
    const light = cssVarValue(LIGHT_BLOCK, variable);
    const dark = cssVarValue(DARK_BLOCK, variable);
    assert.ok(light && dark);

    assert.equal(
      hexToRgbTriplet(themePalettes.light[token]),
      light,
      `token "${token}" lệch giữa theme-tokens.ts (light) và global.css`,
    );
    assert.equal(
      hexToRgbTriplet(themePalettes.dark[token]),
      dark,
      `token "${token}" lệch giữa theme-tokens.ts (dark) và global.css`,
    );
  }
});

test("mọi token có đủ giá trị light và dark", () => {
  for (const token of Object.keys(CSS_VARIABLE_BY_TOKEN) as ThemeTokenName[]) {
    assert.match(
      themePalettes.light[token],
      /^#[0-9a-f]{6}$/i,
      `light.${token} phải là hex 6 ký tự`,
    );
    assert.match(
      themePalettes.dark[token],
      /^#[0-9a-f]{6}$/i,
      `dark.${token} phải là hex 6 ký tự`,
    );
  }
});

test("nền light không phải màu tối và ngược lại", () => {
  const luminance = (hex: string) => {
    const n = hex.replace("#", "");
    const r = parseInt(n.slice(0, 2), 16) / 255;
    const g = parseInt(n.slice(2, 4), 16) / 255;
    const b = parseInt(n.slice(4, 6), 16) / 255;
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  assert.ok(
    luminance(themePalettes.light.background) > 0.8,
    "nền light phải sáng",
  );
  assert.ok(
    luminance(themePalettes.dark.background) < 0.2,
    "nền dark phải tối",
  );
});
