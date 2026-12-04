/**
 * Shared helpers for the offline admin design-token audits.
 *
 * Every script in this folder runs fully offline: it reads the repository
 * from disk and never touches the network. They are the "tests" for the
 * admin console's colour system, because the console's real defects
 * (dropped Tailwind utilities, unreadable contrast, tokens from the wrong
 * palette) are all invisible to the type checker and to ESLint.
 */

const fs = require("fs");
const path = require("path");

const root = process.cwd();
const webSrcDir = path.join(root, "apps/web/src");

/** The admin surfaces the audits cover. */
const ADMIN_AUDITED_DIRS = [
  path.join(webSrcDir, "components", "admin"),
  path.join(webSrcDir, "app", "admin")
];

/** Every source file the audits read. */
const ADMIN_AUDITED_FILES = (extraDirs = []) =>
  [...ADMIN_AUDITED_DIRS, ...extraDirs].flatMap((dir) =>
    walk(dir, (name) => /\.tsx?$/.test(name))
  );

/** Recursively collects files under `dir` that satisfy `predicate`. */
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
 * Removes comments from a source file.
 *
 * A commented-out colour is not a leak, but a naive scan cannot tell a
 * comment from code, so comments are blanked out first (keeping the line
 * structure so line numbers stay accurate).
 */
function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, (match) => match.replace(/[^\n]/g, " "))
    .replace(/\/\/[^\n]*/g, (match) => match.replace(/[^\n]/g, " "));
}

/** A repository-relative, forward-slashed path. */
function relativePath(file) {
  return path.relative(root, file).split(path.sep).join("/");
}

/* ------------------------------------------------------------------ *
 * Colour maths (WCAG 2.1)
 * ------------------------------------------------------------------ */

/** Parses `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`, `rgb()` and `rgba()`. */
function parseColor(value) {
  const text = String(value).trim().toLowerCase();

  const rgb = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?\s*\)$/.exec(
    text
  );
  if (rgb) {
    return {
      r: Number(rgb[1]),
      g: Number(rgb[2]),
      b: Number(rgb[3]),
      a: rgb[4] === undefined ? 1 : Number(rgb[4])
    };
  }

  const hex = /^#([0-9a-f]{3,8})$/.exec(text);
  if (hex) {
    const digits = hex[1];
    const expand = (part) => parseInt(part + part, 16);

    if (digits.length === 3 || digits.length === 4) {
      return {
        r: expand(digits[0]),
        g: expand(digits[1]),
        b: expand(digits[2]),
        a: digits.length === 4 ? expand(digits[3]) / 255 : 1
      };
    }
    if (digits.length === 6 || digits.length === 8) {
      return {
        r: parseInt(digits.slice(0, 2), 16),
        g: parseInt(digits.slice(2, 4), 16),
        b: parseInt(digits.slice(4, 6), 16),
        a: digits.length === 8 ? parseInt(digits.slice(6, 8), 16) / 255 : 1
      };
    }
  }

  return null;
}

/** Composites a possibly translucent colour over an opaque backdrop. */
function composite(color, backdrop) {
  const alpha = color.a;
  return {
    r: color.r * alpha + backdrop.r * (1 - alpha),
    g: color.g * alpha + backdrop.g * (1 - alpha),
    b: color.b * alpha + backdrop.b * (1 - alpha),
    a: 1
  };
}

/** The WCAG relative luminance of an opaque colour. */
function relativeLuminance(color) {
  const channel = (value) => {
    const scaled = value / 255;
    return scaled <= 0.03928
      ? scaled / 12.92
      : Math.pow((scaled + 0.055) / 1.055, 2.4);
  };

  return (
    0.2126 * channel(color.r) +
    0.7152 * channel(color.g) +
    0.0722 * channel(color.b)
  );
}

/** The WCAG contrast ratio between two opaque colours (1 … 21). */
function contrastRatio(foreground, background) {
  const light = relativeLuminance(foreground);
  const dark = relativeLuminance(background);
  const lighter = Math.max(light, dark);
  const darker = Math.min(light, dark);
  return (lighter + 0.05) / (darker + 0.05);
}

/* ------------------------------------------------------------------ *
 * `globals.css` parsing
 * ------------------------------------------------------------------ */

/** Reads `globals.css` and returns its source. */
function readGlobalsCss() {
  return fs.readFileSync(
    path.join(webSrcDir, "app", "globals.css"),
    "utf8"
  );
}

/**
 * Every `--name: value;` declaration of the `:root` block.
 *
 * The `:root` block holds the REAL values; the `@theme inline` block only
 * bridges them into Tailwind. Reading the real values is what makes a
 * contrast audit meaningful.
 */
function readRootTokens(css) {
  const rootBlock = /:root\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] ?? "";
  const tokens = new Map();

  for (const match of rootBlock.matchAll(
    /(--[a-z0-9-]+)\s*:\s*([^;]+);/gi
  )) {
    tokens.set(match[1], match[2].trim());
  }

  return tokens;
}

/**
 * Every `--name: value;` declaration of the `@theme inline` block.
 *
 * A token that exists in `:root` but is NOT bridged here never becomes a
 * Tailwind utility — Tailwind v4 drops the class silently, which is exactly
 * how a background or a border disappears without any error.
 */
function readThemeBridgeTokens(css) {
  const themeBlock = /@theme\s+inline\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] ?? "";
  const tokens = new Set();

  for (const match of themeBlock.matchAll(/(--[a-z0-9-]+)\s*:/gi)) {
    tokens.add(match[1]);
  }

  return tokens;
}

/* ------------------------------------------------------------------ *
 * JSX source ranges
 *
 * The codemods rewrite a file by character range. Getting the range
 * wrong silently corrupts the file, so the logic lives in ONE place and
 * every codemod shares it.
 * ------------------------------------------------------------------ */

/** The tags the codemods treat as form controls. */
const CONTROL_TAGS = ["input", "textarea", "select"];

/**
 * The end of a JSX opening tag.
 *
 * The tag ends at the first `>` that is neither inside an attribute value
 * nor inside a JSX expression container. Both matter:
 *
 * - `placeholder="a > b"` — the `>` is inside a quoted value.
 * - `onChange={(event) => setValue(event.target.value)}` — the `>` of the
 *   arrow function is inside a `{...}` expression, and stopping there
 *   would cut the tag in half and leave the rest of its attributes
 *   (including the `style`) outside the codemod's range.
 */
function findTagEnd(source, start) {
  let quote = null;
  let braceDepth = 0;

  for (let index = start; index < source.length; index += 1) {
    const char = source[index];

    if (quote) {
      if (char === quote) {
        quote = null;
      }
      continue;
    }

    if (char === '"' || char === "'" || char === "`") {
      quote = char;
      continue;
    }

    if (char === "{") {
      braceDepth += 1;
      continue;
    }

    if (char === "}") {
      braceDepth -= 1;
      continue;
    }

    if (char === ">" && braceDepth === 0) {
      return index;
    }
  }

  return -1;
}

/**
 * The character ranges occupied by a form control's opening tag.
 *
 * The ranges are SORTED by position. Collecting them per tag would
 * return them grouped by tag — all `input` ranges first, then all
 * `select` ranges — and any consumer that walks them in order would
 * splice the file together wrongly.
 */
function controlRanges(source, tags = CONTROL_TAGS) {
  const ranges = [];

  for (const tag of tags) {
    const pattern = new RegExp(`<${tag}\\b`, "g");

    for (const match of source.matchAll(pattern)) {
      const start = match.index ?? 0;
      const end = findTagEnd(source, start);

      if (end === -1) {
        continue;
      }

      ranges.push([start, end]);
    }
  }

  return ranges.sort((a, b) => a[0] - b[0]);
}

/**
 * Replaces every occurrence of `from` inside the given ranges.
 *
 * The ranges must be sorted and non-overlapping; a range that starts
 * before the cursor is skipped, because re-emitting it would duplicate
 * text that was already written.
 */
function replaceInRanges(source, ranges, from, to) {
  let result = "";
  let cursor = 0;

  for (const [start, end] of ranges) {
    if (start < cursor) {
      continue;
    }

    const segment = source.slice(start, end);

    result += source.slice(cursor, start);
    result += segment.split(from).join(to);
    cursor = end;
  }

  result += source.slice(cursor);
  return result;
}

/** Prints the "=== title ===" header the audit scripts share. */
function printHeader(title, files) {
  console.log(`=== ${title} ===`);
  console.log("files scanned:", files);
  console.log("");
}
/** Prints the grouped findings of an audit. */
function printFindings(title, findings) {
  console.log(title + ":", findings.length);
  console.log("");

  if (findings.length === 0) {
    return;
  }

  const byFile = new Map();
  for (const finding of findings) {
    if (!byFile.has(finding.file)) byFile.set(finding.file, []);
    byFile.get(finding.file).push(finding);
  }

  const sorted = [...byFile.entries()].sort((a, b) => b[1].length - a[1].length);
  for (const [file, entries] of sorted) {
    console.log(`${file} (${entries.length})`);
    for (const entry of entries) {
      console.log(`  ${String(entry.line).padStart(4)}  ${entry.text}`);
    }
  }

  console.log("");
}

module.exports = {
  root,
  webSrcDir,
  ADMIN_AUDITED_DIRS,
  ADMIN_AUDITED_FILES,
  walk,
  stripComments,
  relativePath,
  parseColor,
  composite,
  relativeLuminance,
  contrastRatio,
  readGlobalsCss,
  readRootTokens,
  readThemeBridgeTokens,
  CONTROL_TAGS,
  findTagEnd,
  controlRanges,
  replaceInRanges,
  printHeader,
  printFindings
};
