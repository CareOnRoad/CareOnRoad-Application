const fs = require("fs");
const path = require("path");

/**
 * One-shot codemod: makes the admin grids responsive on a narrow viewport.
 *
 * FR-016/T7.3.4: a grid that starts at `grid-cols-2` squeezes two columns
 * into a 375px phone, which is where the horizontal overflow comes from.
 * The base column count becomes 1 and the existing breakpoint classes keep
 * their existing behaviour from `md`/`lg`/`xl` upwards.
 *
 * The script is idempotent: a grid that already starts at `grid-cols-1` is
 * left alone.
 */

const root = process.cwd();
const webSrcDir = path.join(root, "apps/web/src");

const AUDITED_DIRS = [
  path.join(webSrcDir, "components", "admin"),
  path.join(webSrcDir, "app", "admin")
];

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
 * The responsive grid bases.
 *
 * `grid-cols-2` becomes `grid-cols-1` and the existing `md:`/`lg:`/`xl:`
 * variants are kept, so the layout only changes on a narrow viewport.
 */
const GRID_BASES = [
  { from: "grid-cols-2", to: "grid-cols-1" },
  { from: "grid-cols-3", to: "grid-cols-1" },
  { from: "grid-cols-4", to: "grid-cols-1" }
];

/**
 * Rewrites the base column count of a `className` string.
 *
 * Only the FIRST `grid-cols-*` in the string is the base; the rest are
 * breakpoint variants (`md:grid-cols-4`) and must not be touched.
 */
function rewriteClassName(className) {
  // Matches the first `grid-cols-N` that is NOT preceded by a `:` (which
  // would make it a breakpoint variant).
  const pattern = /(^|[\s"])grid-cols-([234])(?=$|[\s"])/;

  if (!pattern.test(className)) return null;

  return className.replace(
    pattern,
    (match, prefix, columns) => `${prefix}grid-cols-1`
  );
}

const files = AUDITED_DIRS.flatMap((dir) =>
  walk(dir, (name) => /\.tsx?$/.test(name))
);

let changedFiles = 0;
let replacements = 0;

for (const file of files) {
  const source = fs.readFileSync(file, "utf8");
  let next = source;

  // Only the `className="..."` attributes are rewritten.
  next = next.replace(
    /className="([^"]*)"/g,
    (match, className) => {
      const rewritten = rewriteClassName(className);
      if (rewritten === null) return match;

      replacements += 1;
      return `className="${rewritten}"`;
    }
  );

  if (next === source) continue;

  fs.writeFileSync(file, next, "utf8");
  changedFiles += 1;
}

console.log("=== admin responsive grid codemod ===");
console.log("files scanned:", files.length);
console.log("files changed:", changedFiles);
console.log("grids rewritten:", replacements);
