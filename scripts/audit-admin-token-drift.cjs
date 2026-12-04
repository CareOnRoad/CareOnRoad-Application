/**
 * Audits the admin console for TOKEN DRIFT.
 *
 * The console has its own palette (`--color-admin-*` and the status tones)
 * and the marketing pages have theirs (`--color-ink`, `--color-surface`, …).
 * Mixing the two is what made the console look unfinished: a heading in the
 * public ink next to a table in the console ink reads as a colour change
 * that nobody intended, and a hardcoded `#fff` background cannot follow the
 * token system at all.
 *
 * This script fails when the admin surfaces:
 *  - use a PUBLIC palette token (utility class or `var(--color-…)`);
 *  - hardcode white (`#fff`, `#ffffff`, `bg-white`, `text-white`);
 *  - reference a CSS variable that is not declared in `globals.css`.
 *
 * It runs fully offline and reads no network.
 *
 * BASELINE (before Ticket 1): 99 violations.
 */

const fs = require("fs");
const path = require("path");

const {
  ADMIN_AUDITED_FILES,
  stripComments,
  relativePath,
  readGlobalsCss,
  readRootTokens,
  printHeader,
  printFindings
} = require("./lib/admin-audit.cjs");

/**
 * The PUBLIC palette tokens, which must not appear inside the admin
 * console. These are the marketing pages' colours.
 */
const PUBLIC_TOKENS = [
  "ink",
  "ink-muted",
  "ink-subtle",
  "ink-subtle-alt",
  "ink-disabled",
  "surface",
  "surface-muted",
  "surface-raised",
  "surface-sunken",
  "border",
  "border-soft",
  "brand-primary",
  "brand-primary-soft",
  "brand-deep",
  "brand-accent",
  "info-soft"
];

/**
 * Tailwind colour-ish utility prefixes.
 *
 * A utility whose name matches `prefix-public-token` resolves to a colour
 * from the PUBLIC palette, which is exactly what must not happen inside
 * the console.
 */
const COLOR_PREFIXES = [
  "bg",
  "text",
  "border",
  "ring",
  "ring-offset",
  "fill",
  "stroke",
  "from",
  "via",
  "to",
  "divide",
  "outline",
  "placeholder",
  "decoration",
  "accent",
  "caret",
  "shadow"
];

/** Utilities that mean "pure white / pure black", not a token. */
const LITERAL_WHITE_UTILITIES = new Set([
  "bg-white",
  "text-white",
  "border-white",
  "ring-white",
  "fill-white",
  "stroke-white",
  "divide-white",
  "outline-white",
  "placeholder-white",
  "decoration-white",
  "bg-black",
  "text-black",
  "border-black"
]);

/** Literal white/black hex values. */
const LITERAL_HEX = /#(?:fff|ffffff|000|000000)\b/gi;

const css = readGlobalsCss();
const declaredTokens = readRootTokens(css);

const files = ADMIN_AUDITED_FILES();
const findings = [];

for (const file of files) {
  const source = fs.readFileSync(file, "utf8");
  const stripped = stripComments(source);
  const relative = relativePath(file);

  const lines = stripped.split(/\r?\n/);

  lines.forEach((line, index) => {
    const report = (text) => {
      findings.push({
        file: relative,
        line: index + 1,
        text
      });
    };

    // 1. `var(--color-…)` referencing a public token.
    for (const match of line.matchAll(/var\(--color-([a-z0-9-]+)\)/g)) {
      const name = match[1];
      if (PUBLIC_TOKENS.includes(name)) {
        report(`var(--color-${name}) — token bảng màu public`);
      } else if (!declaredTokens.has(`--color-${name}`)) {
        report(`var(--color-${name}) — token chưa khai báo trong globals.css`);
      }
    }

    // 2. Literal white / black.
    for (const match of line.matchAll(LITERAL_HEX)) {
      report(`${match[0]} — màu trắng/đen viết cứng`);
    }

    // 3. Tailwind utilities. The class list is split on whitespace first:
    // a regex over the raw line would let `text-ink-subtle` be parsed as
    // `text-ink` + `subtle` and miss the drift entirely.
    for (const match of line.matchAll(/class(?:Name)?="([^"]*)"/g)) {
      for (const candidate of match[1].split(/\s+/)) {
        const utility = candidate.trim();
        if (!utility) {
          continue;
        }

        // Strip the variant prefix (`hover:`, `focus-within:`, …).
        const bare = utility.includes(":")
          ? utility.slice(utility.lastIndexOf(":") + 1)
          : utility;

        const separator = bare.indexOf("-");
        if (separator === -1) {
          continue;
        }

        const prefix = bare.slice(0, separator);
        const name = bare.slice(separator + 1);

        if (!COLOR_PREFIXES.includes(prefix)) {
          continue;
        }

        if (LITERAL_WHITE_UTILITIES.has(bare)) {
          report(`${utility} — màu trắng/đen viết cứng`);
          continue;
        }

        if (PUBLIC_TOKENS.includes(name)) {
          report(`${utility} — utility bảng màu public`);
        }
      }
    }
  });
}

printHeader("admin token drift audit", files.length);
printFindings("violations", findings);

console.log(`total problems: ${findings.length}`);

process.exitCode = findings.length > 0 ? 1 : 0;
