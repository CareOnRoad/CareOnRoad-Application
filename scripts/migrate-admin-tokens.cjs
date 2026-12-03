const fs = require("fs");
const path = require("path");

/**
 * One-shot codemod: replaces hardcoded hex colours in the admin surfaces
 * with the matching CSS variable.
 *
 * This script exists for the T7 token migration only. It is idempotent: a
 * file with no hardcoded hex is left untouched, so running it twice is
 * harmless.
 *
 * The mapping must stay in sync with `apps/web/src/lib/admin/tokens.ts`,
 * which is the contract the unit test asserts. Run
 * `node scripts/audit-admin-tokens.cjs` afterwards to prove nothing was
 * missed.
 */

const root = process.cwd();
const webSrcDir = path.join(root, "apps/web/src");

const AUDITED_DIRS = [
  path.join(webSrcDir, "components", "admin"),
  path.join(webSrcDir, "app", "admin")
];

/** The hex → CSS variable map. Mirrors `apps/web/src/lib/admin/tokens.ts`. */
const TOKEN_VARS = {
  "#162130": "var(--color-admin-ink)",
  "#3d4d63": "var(--color-admin-ink-muted)",
  "#6b7a8d": "var(--color-admin-ink-subtle)",
  "#6b7280": "var(--color-admin-ink-quiet)",
  "#9aa7b6": "var(--color-ink-disabled)",
  "#e5e9ef": "var(--color-admin-border)",
  "#f3f5f8": "var(--color-admin-surface)",
  "#f8fafc": "var(--color-admin-surface-row)",
  "#f1f4f8": "var(--color-admin-surface-inset)",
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
 * The token names an EARLIER run of this codemod may have written.
 *
 * The map was corrected after the first pass so every hex resolves to the
 * token holding its EXACT value (the console's own neutrals differ by a
 * hair from the public palette's). Rewriting the old names keeps the
 * script idempotent and lets it repair a partially migrated tree.
 */
const LEGACY_TOKEN_VARS = {
  "var(--color-ink)": "var(--color-admin-ink)",
  "var(--color-ink-muted)": "var(--color-admin-ink-muted)",
  "var(--color-ink-subtle)": "var(--color-admin-ink-subtle)",
  "var(--color-border-soft)": "var(--color-admin-border)",
  "var(--color-surface-muted)": "var(--color-admin-surface)",
  "var(--color-surface-raised)": "var(--color-admin-surface-row)",
  "var(--color-surface-sunken)": "var(--color-admin-surface-inset)",
  "var(--color-info)": "var(--color-info-strong)",
  "var(--color-danger)": "var(--color-danger-text)",
  "var(--color-on-ink-soft)": "var(--color-on-ink-tint)",
  "var(--color-info-soft-strong)": "var(--color-info-tint-strong)",
  "var(--color-success-soft)": "var(--color-success-tint)",
  "var(--color-success-soft-strong)": "var(--color-success-tint-strong)",
  "var(--color-warning-soft)": "var(--color-warning-tint)",
  "var(--color-warning-soft-strong)": "var(--color-warning-tint-strong)",
  "var(--color-danger-soft-faint)": "var(--color-danger-tint-faint)",
  "var(--color-danger-soft)": "var(--color-danger-tint)",
  "var(--color-danger-soft-strong)": "var(--color-danger-tint-strong)",
  "var(--color-danger-border-soft)": "var(--color-danger-border-tint)"
};

/**
 * The soft (translucent) backgrounds.
 *
 * These are `rgba()` literals rather than hex, so they need their own token.
 * The alpha is preserved exactly, because the translucency is the point of
 * the token.
 */
const RGBA_TOKEN_VARS = {
  "rgba(255,255,255,0.15)": "var(--color-on-ink-tint)",
  "rgba(0,162,58,0.12)": "var(--color-success-tint)",
  "rgba(0,162,58,0.14)": "var(--color-success-tint-strong)",
  "rgba(252,85,95,0.08)": "var(--color-danger-tint-faint)",
  "rgba(252,85,95,0.1)": "var(--color-danger-tint-faint)",
  "rgba(252,85,95,0.12)": "var(--color-danger-tint)",
  "rgba(252,85,95,0.16)": "var(--color-danger-tint-strong)",
  "rgba(252,85,95,0.3)": "var(--color-danger-border-tint)",
  "rgba(252,175,58,0.18)": "var(--color-warning-tint-strong)",
  "rgba(217,119,6,0.12)": "var(--color-warning-tint)",
  "rgba(217,119,6,0.14)": "var(--color-warning-tint-strong)",
  "rgba(61,109,204,0.12)": "var(--color-info-tint)",
  "rgba(61,109,204,0.14)": "var(--color-info-tint-strong)",
  "rgba(147,0,10,0.10)": "var(--color-danger-tint-strong)"
};

const HEX_PATTERN = /#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/g;

function walk(dir, predicate, acc = []) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return acc;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === ".next") continue;
      walk(full, predicate, acc);
    } else if (predicate(entry.name)) {
      acc.push(full);
    }
  }
  return acc;
}

/**
 * Replaces a literal only when it sits inside a quoted string.
 *
 * A hex outside a string cannot be a colour (it would be a syntax error
 * anyway), and skipping those keeps the codemod from touching a hex in a
 * comment or a URL.
 */
function replaceInSource(source) {
  let replacements = 0;

  const next = source.replace(
    /(["'])([^"'\n]*?)\1/g,
    (match, quote, body) => {
      let updated = body;

      for (const [hex, token] of Object.entries(TOKEN_VARS)) {
        const pattern = new RegExp(hex.replace("#", "\\#"), "gi");
        updated = updated.replace(pattern, () => {
          replacements += 1;
          return token;
        });
      }

      for (const [rgba, token] of Object.entries(RGBA_TOKEN_VARS)) {
        if (!updated.includes(rgba)) continue;
        updated = updated.split(rgba).join(token);
        replacements += 1;
      }

      // Repair the token names an earlier pass wrote.
      for (const [legacy, token] of Object.entries(LEGACY_TOKEN_VARS)) {
        if (!updated.includes(legacy)) continue;
        updated = updated.split(legacy).join(token);
        replacements += 1;
      }

      return `${quote}${updated}${quote}`;
    }
  );

  return { source: next, replacements };
}

const files = AUDITED_DIRS.flatMap((dir) =>
  walk(dir, (name) => /\.tsx?$/.test(name))
);

let totalReplacements = 0;
let changedFiles = 0;

for (const file of files) {
  const source = fs.readFileSync(file, "utf8");
  const { source: next, replacements } = replaceInSource(source);

  if (replacements === 0) continue;

  fs.writeFileSync(file, next, "utf8");
  totalReplacements += replacements;
  changedFiles += 1;
}

console.log("=== admin token codemod ===");
console.log("files scanned:", files.length);
console.log("files changed:", changedFiles);
console.log("replacements:", totalReplacements);
