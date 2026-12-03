const fs = require("fs");
const path = require("path");

/**
 * One-shot codemod: makes the admin filter forms stack on a narrow viewport.
 *
 * FR-016/T7.3.3: a filter row built with `flex flex-wrap items-end` keeps
 * its items on one line as long as they fit, but the individual fields have
 * no width constraint, so a long `<select>` pushes the row past the
 * viewport on a 375px phone.
 *
 * The row becomes a column on a narrow viewport and keeps its current
 * behaviour from `sm` upwards. The script is idempotent.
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

/** The old filter-row classes → the new responsive ones. */
const ROW_REPLACEMENTS = [
  {
    from: "flex flex-wrap items-end gap-3",
    to: "flex flex-col items-stretch gap-3 sm:flex-row sm:flex-wrap sm:items-end"
  },
  {
    from: "flex flex-wrap items-end gap-2",
    to: "flex flex-col items-stretch gap-2 sm:flex-row sm:flex-wrap sm:items-end"
  }
];

/**
 * The old filter-label classes → the new responsive ones.
 *
 * The pattern is scoped to a `<label>` element, because the filter field IS
 * a label. A generic `flex flex-col gap-1` would also match unrelated
 * elements — headers, `<ul>` lists, layout wrappers — and stretch them.
 */
const LABEL_REPLACEMENTS = [
  {
    from: '<label className="flex flex-col gap-1">',
    to: '<label className="flex min-w-0 flex-1 flex-col gap-1 sm:max-w-xs">'
  }
];

/**
 * The old control classes → the new responsive ones.
 *
 * A control that is not full width can push the filter row past the
 * viewport, so the input and select inside a filter field fill it.
 */
const CONTROL_REPLACEMENTS = [
  {
    from: "rounded-lg px-3 py-2 text-sm",
    to: "w-full min-w-0 rounded-lg px-3 py-2 text-sm"
  }
];

const files = AUDITED_DIRS.flatMap((dir) =>
  walk(dir, (name) => /\.tsx?$/.test(name))
);

let changedFiles = 0;
let replacements = 0;

for (const file of files) {
  const source = fs.readFileSync(file, "utf8");
  let next = source;

  next = next.replace(/className="([^"]*)"/g, (match, className) => {
    let updated = className;

    for (const { from, to } of [
      ...ROW_REPLACEMENTS,
      ...LABEL_REPLACEMENTS,
      ...CONTROL_REPLACEMENTS
    ]) {
      if (!updated.includes(from)) continue;
      updated = updated.split(from).join(to);
      replacements += 1;
    }

    if (updated === className) return match;

    return `className="${updated}"`;
  });

  if (next === source) continue;

  fs.writeFileSync(file, next, "utf8");
  changedFiles += 1;
}

console.log("=== admin filter responsive codemod ===");
console.log("files scanned:", files.length);
console.log("files changed:", changedFiles);
console.log("class rewrites:", replacements);
