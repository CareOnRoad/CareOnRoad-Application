/**
 * Audits the admin console's COLOUR CONTRAST (WCAG 2.1 AA).
 *
 * The console's real defect was not a missing class — every colour utility
 * compiled. The defect was that a token meant for a BORDER was used as a
 * TEXT colour on a light tint, which produced a 2.9:1 contrast that no
 * type checker and no ESLint rule can see.
 *
 * This script closes that gap. It reads `globals.css`, resolves the real
 * token values out of `:root`, composites translucent tints over their
 * backdrop, and computes the WCAG contrast ratio of every pair the console
 * actually renders.
 *
 * It runs fully offline and reads no network.
 *
 * BASELINE (before Ticket 1): 12 failing pairs.
 */

const {
  parseColor,
  composite,
  contrastRatio,
  readGlobalsCss,
  readRootTokens,
  printHeader,
  printFindings
} = require("./lib/admin-audit.cjs");

/** WCAG 2.1 AA for normal-size body text. */
const MIN_NORMAL_TEXT = 4.5;

/** WCAG 2.1 AA for large text (>= 24px, or >= 18.66px bold). */
const MIN_LARGE_TEXT = 3;

/**
 * The pairs the admin console renders.
 *
 * `foreground` / `background` are CSS variable names. `backdrop` is the
 * opaque surface the background is composited over — a tint is translucent,
 * so its effective colour depends on what sits behind it.
 *
 * `min` lets a pair opt into the large-text threshold, but ONLY when the
 * component renders it at large/bold size. Everything a reader has to read
 * as body text uses the 4.5 threshold.
 */
const CONTRAST_PAIRS = [
  // --- Status badges: text on a soft status background -------------
  {
    id: "badge/neutral",
    foreground: "--color-admin-ink",
    background: "--color-admin-surface-row",
    backdrop: "--color-surface"
  },
  {
    id: "badge/success",
    foreground: "--color-success-fg",
    background: "--color-success-tint-strong",
    backdrop: "--color-surface"
  },
  {
    id: "badge/warning",
    foreground: "--color-warning-fg",
    background: "--color-warning-tint-strong",
    backdrop: "--color-surface"
  },
  {
    id: "badge/danger",
    foreground: "--color-danger-fg",
    background: "--color-danger-tint-strong",
    backdrop: "--color-surface"
  },
  {
    id: "badge/info",
    foreground: "--color-info-fg",
    background: "--color-info-tint-strong",
    backdrop: "--color-surface"
  },

  // --- Dashboard metric chips: text on a soft status background -----
  {
    id: "chip/success",
    foreground: "--color-success-fg",
    background: "--color-success-tint",
    backdrop: "--color-surface"
  },
  {
    id: "chip/warning",
    foreground: "--color-warning-fg",
    background: "--color-warning-tint",
    backdrop: "--color-surface"
  },
  {
    id: "chip/info",
    foreground: "--color-info-fg",
    background: "--color-info-tint",
    backdrop: "--color-surface"
  },
  {
    id: "chip/danger",
    foreground: "--color-danger-fg",
    background: "--color-danger-tint-strong",
    backdrop: "--color-surface"
  },

  // --- The same chips, on the app background (not on a card) --------
  {
    id: "chip/success@admin-surface",
    foreground: "--color-success-fg",
    background: "--color-success-tint",
    backdrop: "--color-admin-surface"
  },
  {
    id: "chip/warning@admin-surface",
    foreground: "--color-warning-fg",
    background: "--color-warning-tint",
    backdrop: "--color-admin-surface"
  },
  {
    id: "chip/info@admin-surface",
    foreground: "--color-info-fg",
    background: "--color-info-tint",
    backdrop: "--color-admin-surface"
  },
  {
    id: "chip/danger@admin-surface",
    foreground: "--color-danger-fg",
    background: "--color-danger-tint-strong",
    backdrop: "--color-admin-surface"
  },

  // --- Inline callouts (a message box inside a card) ----------------
  {
    id: "callout/success",
    foreground: "--color-success-fg",
    background: "--color-success-tint",
    backdrop: "--color-surface"
  },
  {
    id: "callout/danger",
    foreground: "--color-danger-fg",
    background: "--color-danger-tint",
    backdrop: "--color-surface"
  },
  {
    id: "callout/danger-faint",
    foreground: "--color-danger-fg",
    background: "--color-danger-tint-faint",
    backdrop: "--color-surface"
  },

  // --- Body and secondary text -------------------------------------
  {
    id: "text/ink",
    foreground: "--color-admin-ink",
    background: "--color-surface",
    backdrop: "--color-surface"
  },
  {
    id: "text/ink-muted",
    foreground: "--color-admin-ink-muted",
    background: "--color-surface",
    backdrop: "--color-surface"
  },
  {
    id: "text/ink-subtle",
    foreground: "--color-admin-ink-tertiary",
    background: "--color-surface",
    backdrop: "--color-surface"
  },
  {
    id: "text/ink-subtle@admin-surface",
    foreground: "--color-admin-ink-tertiary",
    background: "--color-admin-surface",
    backdrop: "--color-admin-surface"
  },
  {
    id: "text/ink-quiet",
    foreground: "--color-admin-ink-quiet",
    background: "--color-surface",
    backdrop: "--color-surface"
  },
  {
    id: "text/ink-disabled",
    foreground: "--color-admin-ink-disabled",
    background: "--color-surface",
    backdrop: "--color-surface"
  },

  // --- Links -------------------------------------------------------
  {
    id: "link/info",
    foreground: "--color-info-fg",
    background: "--color-surface",
    backdrop: "--color-surface"
  },
  {
    id: "link/info@admin-surface",
    foreground: "--color-info-fg",
    background: "--color-admin-surface",
    backdrop: "--color-admin-surface"
  },

  // --- Text on a SOLID dark surface --------------------------------
  {
    id: "on-solid/ink",
    foreground: "--color-on-ink",
    background: "--color-admin-ink",
    backdrop: "--color-admin-ink"
  },
  {
    id: "on-solid/success",
    foreground: "--color-on-ink",
    background: "--color-success-strong",
    backdrop: "--color-success-strong"
  },
  {
    id: "on-solid/danger",
    foreground: "--color-on-ink",
    background: "--color-danger-strong",
    backdrop: "--color-danger-strong"
  },
  {
    id: "on-solid/info",
    foreground: "--color-on-ink",
    background: "--color-info-strong",
    backdrop: "--color-info-strong"
  },

  // --- Focus ring (WCAG 2.2 non-text contrast, 3:1) ----------------
  {
    id: "focus/ring",
    foreground: "--color-focus-ring",
    background: "--color-surface",
    backdrop: "--color-surface",
    min: MIN_LARGE_TEXT
  },
  {
    id: "focus/ring@admin-surface",
    foreground: "--color-focus-ring",
    background: "--color-admin-surface",
    backdrop: "--color-admin-surface",
    min: MIN_LARGE_TEXT
  }
];

const css = readGlobalsCss();
const tokens = readRootTokens(css);

/** Resolves a CSS variable to an opaque colour, or `null`. */
function resolve(variableName, backdropColor) {
  const raw = tokens.get(variableName);
  if (raw === undefined) {
    return null;
  }

  const parsed = parseColor(raw);
  if (!parsed) {
    return null;
  }

  return parsed.a < 1 ? composite(parsed, backdropColor) : parsed;
}

const WHITE = parseColor("#ffffff");
const findings = [];
const rows = [];

for (const pair of CONTRAST_PAIRS) {
  const threshold = pair.min ?? MIN_NORMAL_TEXT;

  const backdrop = resolve(pair.backdrop ?? "--color-surface", WHITE);
  const foreground = resolve(pair.foreground, backdrop ?? WHITE);
  const background = resolve(pair.background, backdrop ?? WHITE);

  if (!foreground || !background || !backdrop) {
    findings.push({
      file: "apps/web/src/app/globals.css",
      line: 0,
      text: `UNRESOLVED ${pair.id} (${pair.foreground} / ${pair.background} / ${pair.backdrop})`
    });
    continue;
  }

  const ratio = contrastRatio(foreground, background);
  const pass = ratio >= threshold;

  rows.push({
    id: pair.id,
    ratio,
    threshold,
    pass
  });

  if (!pass) {
    findings.push({
      file: "apps/web/src/app/globals.css",
      line: 0,
      text: `${pair.id.padEnd(30)} ${ratio.toFixed(2)}:1  (cần >= ${threshold}:1)`
    });
  }
}

printHeader("admin colour contrast audit (WCAG 2.1 AA)", CONTRAST_PAIRS.length);

console.log("id".padEnd(32) + "ratio".padEnd(10) + "min".padEnd(8) + "result");
for (const row of rows) {
  console.log(
    row.id.padEnd(32) +
      `${row.ratio.toFixed(2)}:1`.padEnd(10) +
      `${row.threshold}:1`.padEnd(8) +
      (row.pass ? "PASS" : "FAIL")
  );
}
console.log("");

printFindings("failing pairs", findings);

console.log(`total problems: ${findings.length}`);

process.exitCode = findings.length > 0 ? 1 : 0;
