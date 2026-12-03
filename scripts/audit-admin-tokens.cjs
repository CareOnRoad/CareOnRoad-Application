const fs = require("fs");
const path = require("path");

/**
 * Audits the admin console for HARDCODED colours.
 *
 * The web app declares its palette in `apps/web/src/app/globals.css` as CSS
 * custom properties, bridged into Tailwind through `@theme inline`. A hex
 * literal in a component bypasses that system: changing a token then updates
 * only the components that read it, so the console drifts into a palette that
 * no longer has a single source of truth.
 *
 * This script reports every hardcoded colour in the admin surfaces. It runs
 * fully offline and reads no network.
 */

const root = process.cwd();
const webSrcDir = path.join(root, "apps/web/src");

/** The admin surfaces this audit covers. */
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
 * Colours that are allowed to stay literal.
 *
 * `#fff` / `#ffffff` is a common shorthand for "text on a dark surface".
 * It is listed here so the audit reports the real palette leaks instead of
 * burying them under an unavoidable shorthand.
 */
const ALLOWED = new Set(["#fff", "#ffffff"]);

/** Matches a hex colour: `#rgb`, `#rrggbb`, `#rrggbbaa`. */
const HEX_PATTERN = /#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/g;

/**
 * Counts the hex literals per file, ignoring the ones inside a comment.
 *
 * A commented-out colour is not a leak, but a naive scan cannot tell a
 * comment from code, so comments are stripped first.
 */
function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, (match) => match.replace(/[^\n]/g, " "))
    .replace(/\/\/[^\n]*/g, (match) => match.replace(/[^\n]/g, " "));
}

const files = AUDITED_DIRS.flatMap((dir) =>
  walk(dir, (name) => /\.tsx?$/.test(name))
);

const findings = [];

for (const file of files) {
  const source = fs.readFileSync(file, "utf8");
  const stripped = stripComments(source);
  const relative = path.relative(root, file).split(path.sep).join("/");

  const lines = stripped.split(/\r?\n/);
  lines.forEach((line, index) => {
    for (const match of line.matchAll(HEX_PATTERN)) {
      const value = match[0];
      if (ALLOWED.has(value.toLowerCase())) continue;
      findings.push({
        file: relative,
        line: index + 1,
        value,
        text: line.trim().slice(0, 110)
      });
    }
  });
}

console.log("=== admin design token audit ===");
console.log("files scanned:", files.length);
console.log("hardcoded colours:", findings.length);
console.log("");

if (findings.length > 0) {
  const byFile = new Map();
  for (const finding of findings) {
    if (!byFile.has(finding.file)) byFile.set(finding.file, []);
    byFile.get(finding.file).push(finding);
  }

  const sorted = [...byFile.entries()].sort((a, b) => b[1].length - a[1].length);
  for (const [file, entries] of sorted) {
    console.log(`${file} (${entries.length})`);
    for (const entry of entries) {
      console.log(`  ${String(entry.line).padStart(4)}  ${entry.value}  ${entry.text}`);
    }
  }
}

console.log("");
console.log(`total problems: ${findings.length}`);

process.exitCode = findings.length > 0 ? 1 : 0;
