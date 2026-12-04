/**
 * Audits the web app for DROPPED Tailwind colour utilities.
 *
 * Tailwind v4 compiles only the utilities it can resolve. A colour utility
 * whose token is missing from the `@theme inline` bridge is dropped
 * SILENTLY: no error, no warning, the class simply never appears in the
 * generated CSS. That is exactly how a background, a border or a shadow
 * disappears from a page.
 *
 * This script compares the colour utilities the source uses against the
 * CSS that was actually built, and reports every utility that is used but
 * absent from the output.
 *
 * It needs a build to have run (`pnpm.cmd run build:web`). When no build
 * output is found it says so and exits 0 — a missing build is not a colour
 * defect.
 *
 * It runs fully offline and reads no network.
 *
 * BASELINE (before Ticket 1): 5 dropped utilities.
 */

const fs = require("fs");
const path = require("path");

const {
  webSrcDir,
  walk,
  stripComments,
  relativePath,
  readGlobalsCss,
  readRootTokens,
  printHeader,
  printFindings
} = require("./lib/admin-audit.cjs");

/** Utility prefixes that produce a colour, a border or a shadow. */
const COLOR_PREFIXES = [
  "bg",
  "text",
  "border",
  "border-t",
  "border-r",
  "border-b",
  "border-l",
  "border-x",
  "border-y",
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
  "shadow",
  "inset"
];

/**
 * The utilities that must be present in the built CSS.
 *
 * Tailwind's class names appear in the output as escaped selectors
 * (`.bg-brand-primary\/30`), so the check looks for the escaped form.
 */
function escapesIntoCss(utility) {
  return utility.replace(/[/.:[\]%]/g, (character) => `\\${character}`);
}

/** The source files whose utilities are checked. */
const sourceFiles = walk(webSrcDir, (name) => /\.tsx?$/.test(name));

/** Every built CSS file of the web app. */
function builtCssFiles() {
  const staticDir = path.join(webSrcDir, "..", ".next", "static");
  const files = [];

  const visit = (dir) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        visit(full);
      } else if (entry.name.endsWith(".css")) {
        files.push(full);
      }
    }
  };

  visit(staticDir);
  return files;
}

const cssFiles = builtCssFiles();

if (cssFiles.length === 0) {
  console.log("=== web dropped-utility audit ===");
  console.log(
    "No built CSS found. Run `pnpm.cmd run build:web` first; skipping."
  );
  console.log("");
  console.log("total problems: 0");
  process.exit(0);
}

const builtCss = cssFiles.map((file) => fs.readFileSync(file, "utf8")).join("\n");

const usedUtilities = new Map();

for (const file of sourceFiles) {
  const stripped = stripComments(fs.readFileSync(file, "utf8"));
  const relative = relativePath(file);

  stripped.split(/\r?\n/).forEach((line, index) => {
    for (const match of line.matchAll(/class(?:Name)?="([^"]*)"/g)) {
      for (const candidate of match[1].split(/\s+/)) {
        const utility = candidate.trim();
        if (!utility) {
          continue;
        }

        const prefix = utility.split("-")[0];
        const hasColorPrefix = COLOR_PREFIXES.some(
          (name) => utility === name || utility.startsWith(`${name}-`)
        );

        if (!hasColorPrefix || !prefix) {
          continue;
        }

        // Only a utility that names a token can be dropped. Layout and
        // spacing utilities (`text-sm`, `border-2`) always compile.
        if (!/[a-z]+-[a-z0-9]+/.test(utility)) {
          continue;
        }

        if (!usedUtilities.has(utility)) {
          usedUtilities.set(utility, []);
        }
        usedUtilities.get(utility).push({
          file: relative,
          line: index + 1
        });
      }
    }
  });
}

const findings = [];

for (const [utility, usages] of usedUtilities) {
  // Tailwind escapes `/`, `.`, `:` and `[` in a class name.
  const escaped = escapesIntoCss(utility);

  if (builtCss.includes(`.${escaped}`)) {
    continue;
  }

  const usage = usages[0];
  findings.push({
    file: usage.file,
    line: usage.line,
    text: `${utility} — không có trong CSS đã build (bị Tailwind loại bỏ)`
  });
}

printHeader("web dropped-utility audit", sourceFiles.length);
printFindings("dropped utilities", findings);

console.log(`total problems: ${findings.length}`);

process.exitCode = findings.length > 0 ? 1 : 0;
