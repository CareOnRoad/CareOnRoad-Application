/* eslint-disable */
/**
 * Codemod: chuyển màu hardcode sang theme token cho CareOnRoad mobile.
 *
 * Cách hoạt động:
 *  1. Parse file bằng TypeScript AST.
 *  2. Tìm mọi JSX attribute có giá trị hex (color/fill/stroke/tintColor/
 *     placeholderTextColor/backgroundColor/borderTopColor/trackColor/...).
 *  3. Thay bằng `colors.<token>` — runtime hex từ `useThemeColors()`.
 *  4. Chèn `const colors = useThemeColors();` vào component gốc (hàm top-level
 *     bao quanh) + thêm import.
 *  5. Class Tailwind hardcode (`text-white`, `bg-green`, `text-amber-700`, ...)
 *     cũng được đổi sang token tương ứng, có xét ngữ cảnh nền của element.
 *
 * Chạy: node scripts/theme-codemod.cjs [--dry]
 */

const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const APP_ROOT = path.resolve(__dirname, '..');
const DIRS = ['app', 'src'];
const DRY = process.argv.includes('--dry');

// ============================================================================
// Token maps
// ============================================================================

/** Hex → token, không phụ thuộc ngữ cảnh. */
const HEX_TOKEN = {
  '#1974f7': 'primary',
  '#145413': 'success',
  '#22c55e': 'success',
  '#b45309': 'warning',
  '#a16207': 'warning',
  '#f59e0b': 'warning',
  '#d97706': 'warning',
  '#ed3f3a': 'destructive',
  '#f87171': 'destructive',
  '#64748b': 'mutedForeground',
  '#94a3b8': 'mutedForeground',
  '#e2e8f0': 'border',
  '#cbd5e1': 'starEmpty',
  '#fbbf24': 'star',
  '#a9ffad': 'mint',
  '#f8fafc': 'background',
  '#0f172a': 'foreground',
  '#16202f': 'foreground',
};

/** Nền → token chữ tương ứng (dùng khi hex là #ffffff hoặc #16202f). */
const BG_FOREGROUND = {
  navy: 'onNavy',
  brand: 'primaryForeground',
  primary: 'primaryForeground',
  green: 'successForeground',
  success: 'successForeground',
  mint: 'onMint',
  destructive: 'destructiveForeground',
  white: 'foreground',
  light: 'foreground',
};

/**
 * Nhận diện class nền ĐẶC trong className.
 *
 * Chỉ nền đặc mới quyết định màu chữ. Nền bán trong suốt (`bg-white/10`,
 * `bg-primary/15`, `bg-black/40`) được bỏ qua vì màu thật phụ thuộc nền bên
 * dưới — ta tiếp tục dò lên trên.
 */
function detectBackground(className) {
  if (!className) return null;
  const cls = className;
  if (/\bbg-navy\b/.test(cls)) return 'navy';
  if (/\bbg-brand-blue\b/.test(cls)) return 'brand';
  if (/\bbg-primary\b/.test(cls)) return 'primary';
  if (/\bbg-success\b/.test(cls)) return 'success';
  if (/\bbg-green\b/.test(cls)) return 'green';
  if (/\bbg-mint\b/.test(cls)) return 'mint';
  if (/\bbg-destructive\b/.test(cls)) return 'destructive';
  if (/\bbg-white\b/.test(cls)) return 'white';
  if (/\bbg-black\b/.test(cls)) return 'light';
  if (/\bbg-background\b/.test(cls)) return 'white';
  if (/\bbg-card\b/.test(cls)) return 'white';
  if (/\bbg-secondary\b/.test(cls)) return 'light';
  return null;
}

/**
 * Chọn token cho một hex dựa trên nền của element.
 *
 * - `#ffffff` trên nền tối → chữ sáng (onNavy / primaryForeground ...).
 * - `#ffffff` trên nền sáng → `foreground` (chữ tối ở light, sáng ở dark).
 * - `#16202f` (chữ navy cứng) → `foreground` trừ khi nằm trên mint.
 */
function pickToken(hex, background) {
  const lower = hex.toLowerCase();
  if (HEX_TOKEN[lower] && !(lower === '#16202f' && background === 'mint')) {
    return HEX_TOKEN[lower];
  }
  if (lower === '#ffffff') {
    return background && BG_FOREGROUND[background] ? BG_FOREGROUND[background] : 'foreground';
  }
  if (lower === '#16202f') {
    if (background === 'mint') return 'onMint';
    return 'foreground';
  }
  return null;
}

// ============================================================================
// Class-level replacements (Tailwind palette → token)
// ============================================================================

/** Thay thế cố định, không phụ thuộc ngữ cảnh. */
const CLASS_FIXED = [
  // Brand green cố định → token success (đổi theo theme để tương phản đúng).
  [/\bbg-green\/(\d+)\b/g, 'bg-success/$1'],
  [/\bbg-green\b/g, 'bg-success'],
  [/\btext-green\/(\d+)\b/g, 'text-success/$1'],
  [/\btext-green\b/g, 'text-success'],
  [/\bborder-green\/(\d+)\b/g, 'border-success/$1'],
  [/\bborder-green\b/g, 'border-success'],
  // Amber → warning (text) — background giữ nguyên vì cần nền sáng ở light mode.
  [/\btext-amber-700\/(\d+)\b/g, 'text-warning/$1'],
  [/\btext-amber-700\b/g, 'text-warning'],
  [/\btext-amber-600\/(\d+)\b/g, 'text-warning/$1'],
  [/\btext-amber-600\b/g, 'text-warning'],
  [/\btext-amber-400\/(\d+)\b/g, 'text-warning/$1'],
  [/\btext-amber-400\b/g, 'text-warning'],
  // Slate / emerald / blue / violet / red → token semantic.
  [/\bbg-slate-500\/(\d+)\b/g, 'bg-muted'],
  [/\btext-slate-600\b/g, 'text-muted-foreground'],
  [/\bbg-blue-500\/(\d+)\b/g, 'bg-primary/$1'],
  [/\btext-blue-600\b/g, 'text-primary'],
  [/\bbg-emerald-500\/(\d+)\b/g, 'bg-success/$1'],
  [/\btext-emerald-600\b/g, 'text-success'],
  [/\bbg-violet-500\/(\d+)\b/g, 'bg-purple/$1'],
  [/\btext-violet-600\b/g, 'text-purple'],
  [/\btext-red-500\b/g, 'text-destructive'],
  // Nền trắng cứng → nền theo theme.
  [/\bbg-white\b(?!\/)/g, 'bg-card'],
];

/**
 * `text-white` phụ thuộc nền:
 *  - nền tối (navy/primary/green/mint) → `text-on-navy` / `text-primary-foreground` ...
 *  - nền sáng → `text-foreground`.
 */
function rewriteTextWhite(className, background) {
  const token = background && BG_FOREGROUND[background] ? BG_FOREGROUND[background] : 'foreground';
  return className
    .replace(/\btext-white\/(\d+)\b/g, (_, alpha) => `text-${token}/${alpha}`)
    .replace(/\btext-white\b/g, `text-${token}`);
}

// ============================================================================
// AST helpers
// ============================================================================

/** Lấy className (string literal) của JSX element. */
function getClassName(element) {
  const attr = element.attributes && element.attributes.properties.find(
    (a) => a.name && a.name.getText && a.name.getText() === 'className',
  );
  if (!attr) return null;
  if (ts.isStringLiteral(attr.initializer)) return attr.initializer.text;
  if (ts.isJsxExpression(attr.initializer) && attr.initializer.expression) {
    const expr = attr.initializer.expression;
    if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) return expr.text;
    if (ts.isTemplateExpression(expr)) {
      return expr.head.text + expr.templateSpans.map((s) => s.literal.text).join('');
    }
  }
  return null;
}

/** Tìm nền của element: className của chính nó, rồi lên cha (tối đa 4 cấp). */
function findBackground(node) {
  let current = node;
  let depth = 0;
  while (current && depth < 5) {
    if (ts.isJsxElement(current)) {
      const bg = detectBackground(getClassName(current.openingElement));
      if (bg) return bg;
      current = current.parent;
    } else if (ts.isJsxSelfClosingElement(current)) {
      const bg = detectBackground(getClassName(current));
      if (bg) return bg;
      current = current.parent;
    } else {
      current = current.parent;
    }
    depth += 1;
  }
  return null;
}

/**
 * Component gốc chứa node: hàm top-level gần nhất.
 * `const Foo = () => {}` và `function Foo() {}` đều được coi là component.
 */
function findOwnerFunction(node) {
  const chain = [];
  let current = node.parent;
  while (current) {
    if (
      ts.isFunctionDeclaration(current) ||
      ts.isFunctionExpression(current) ||
      ts.isArrowFunction(current)
    ) {
      chain.push(current);
    }
    current = current.parent;
  }
  if (chain.length === 0) return null;
  // Ưu tiên hàm ngoài cùng (top-level) — biến `colors` khai báo ở đó sẽ được
  // mọi callback con đóng bắt.
  for (let i = chain.length - 1; i >= 0; i -= 1) {
    if (isTopLevelFunction(chain[i])) return chain[i];
  }
  return chain[0];
}

function isTopLevelFunction(fn) {
  let current = fn.parent;
  while (current && !ts.isSourceFile(current)) {
    if (
      !ts.isVariableDeclaration(current) &&
      !ts.isVariableDeclarationList(current) &&
      !ts.isVariableStatement(current) &&
      !ts.isExportAssignment(current)
    ) {
      return false;
    }
    current = current.parent;
  }
  return true;
}

/** Thu thập mọi string literal hex bên trong một expression. */
function collectHexLiterals(node, out) {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    const text = node.text;
    if (/^#[0-9a-fA-F]{3,8}$/.test(text)) {
      out.push({ node, text });
    }
    return;
  }
  ts.forEachChild(node, (child) => collectHexLiterals(child, out));
}

/** Các attribute name có thể chứa màu. */
const COLOR_ATTRS = new Set([
  'color',
  'fill',
  'stroke',
  'tintColor',
  'placeholderTextColor',
  'backgroundColor',
  'borderTopColor',
  'borderColor',
  'trackColor',
  'thumbColor',
  'selectionColor',
  'cursorColor',
]);

// ============================================================================
// Main transform
// ============================================================================

function transformFile(filePath) {
  const source = fs.readFileSync(filePath, 'utf8');
  const sourceFile = ts.createSourceFile(
    filePath,
    source,
    ts.ScriptTarget.Latest,
    true,
    filePath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );

  /** @type {Array<{start:number,end:number,text:string}>} */
  const edits = [];
  /** @type {Set<any>} */
  const owners = new Set();
  const changed = [];
  const skipped = [];

  const visit = (node) => {
    if (ts.isJsxAttribute(node) && node.initializer) {
      const attrName = node.name.getText(sourceFile);
      if (COLOR_ATTRS.has(attrName)) {
        const background = findBackground(node.parent);
        const literals = [];
        let wasExpression = true;
        if (ts.isStringLiteral(node.initializer) || ts.isNoSubstitutionTemplateLiteral(node.initializer)) {
          const text = node.initializer.text;
          if (/^#[0-9a-fA-F]{3,8}$/.test(text)) literals.push({ node: node.initializer, text });
          wasExpression = false;
        } else if (ts.isJsxExpression(node.initializer) && node.initializer.expression) {
          collectHexLiterals(node.initializer.expression, literals);
        }
        for (const lit of literals) {
          const token = pickToken(lit.text, background);
          if (!token) {
            skipped.push(`${filePath}: ${attrName}="${lit.text}"`);
            continue;
          }
          // `color="#fff"` → `color={colors.token}` (cần braces vì giá trị là biến).
          // `color={cond ? '#fff' : '#000'}` → giữ nguyên dấu `{}` đã có.
          const replacement = wasExpression
            ? `colors.${token}`
            : `{colors.${token}}`;
          edits.push({
            start: lit.node.getStart(sourceFile),
            end: lit.node.getEnd(),
            text: replacement,
          });
          const owner = findOwnerFunction(node);
          if (owner) owners.add(owner);
          changed.push(`${attrName}="${lit.text}" → ${replacement}`);
        }
      }
    }

    // ---- className replacements ----
    if (ts.isJsxAttribute(node) && node.name.getText(sourceFile) === 'className') {
      const initializer = node.initializer;
      const background = findBackground(node.parent);
      if (initializer) {
        if (ts.isStringLiteral(initializer) || ts.isNoSubstitutionTemplateLiteral(initializer)) {
          const original = initializer.text;
          let next = original;
          for (const [pattern, replacement] of CLASS_FIXED) {
            next = next.replace(pattern, replacement);
          }
          next = rewriteTextWhite(next, background);
          if (next !== original) {
            edits.push({
              start: initializer.getStart(sourceFile),
              end: initializer.getEnd(),
              text: JSON.stringify(next),
            });
            const owner = findOwnerFunction(node);
            if (owner) owners.add(owner);
            changed.push(`className "${original}" → "${next}"`);
          }
        } else if (ts.isJsxExpression(initializer) && initializer.expression) {
          // `className={`... ${cond ? 'bg-a' : 'bg-b'}`}` — chỉ xử lý các string
          // literal bên trong template expression.
          const expr = initializer.expression;
          if (ts.isTemplateExpression(expr)) {
            for (const span of expr.templateSpans) {
              const original = span.literal.text;
              let next = original;
              for (const [pattern, replacement] of CLASS_FIXED) {
                next = next.replace(pattern, replacement);
              }
              next = rewriteTextWhite(next, background);
              if (next !== original) {
                edits.push({
                  start: span.literal.getStart(sourceFile),
                  end: span.literal.getEnd(),
                  text: JSON.stringify(next),
                });
                const owner = findOwnerFunction(node);
                if (owner) owners.add(owner);
                changed.push(`className segment "${original}" → "${next}"`);
              }
            }
          }
        }
      }
    }

    ts.forEachChild(node, visit);
  };

  ts.forEachChild(sourceFile, visit);

  if (edits.length === 0) return null;

  // Chèn `const colors = useThemeColors();` vào body của các component.
  // Các insertion phải được trộn vào cùng danh sách `edits` để offset luôn
  // chính xác khi áp dụng (mọi thay đổi đều tính trên file gốc).
  for (const owner of owners) {
    if (!owner.body || !ts.isBlock(owner.body)) {
      skipped.push(`${filePath}: component không có block body (cần sửa tay)`);
      continue;
    }
    const statements = owner.body.statements;
    if (statements.length > 0) {
      const text = statements[0].getFullText(sourceFile);
      if (text.includes('useThemeColors()')) continue;
    }
    const insertPos = owner.body.getStart(sourceFile) + 1;
    edits.push({
      start: insertPos,
      end: insertPos,
      text: `\n  const colors = useThemeColors();`,
    });
  }

  // Sắp xếp edits theo thứ tự giảm dần để áp dụng không lệch offset.
  edits.sort((a, b) => b.start - a.start);
  let output = source;
  for (const edit of edits) {
    output = output.slice(0, edit.start) + edit.text + output.slice(edit.end);
  }

  // Thêm import nếu cần.
  if (output.includes('useThemeColors()') && !output.includes("from '@/contexts/theme-context'")) {
    const importLine = "import { useThemeColors } from '@/contexts/theme-context';\n";
    // Tìm import statement cuối cùng bằng AST (không dùng `lastIndexOf` vì
    // chuỗi "import " có thể nằm trong nội dung import đa dòng).
    let lastImportEnd = -1;
    sourceFile.statements.forEach((stmt) => {
      if (ts.isImportDeclaration(stmt)) {
        lastImportEnd = stmt.getEnd();
      }
    });
    if (lastImportEnd === -1) {
      output = importLine + output;
    } else {
      const insertAt = lastImportEnd + 1;
      output = output.slice(0, insertAt) + '\n' + importLine.trimEnd() + output.slice(insertAt);
    }
  }

  return { output, changed, skipped, filePath };
}

// ============================================================================

function walk(dir, acc = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, acc);
    } else if (/\.tsx?$/.test(entry.name) && !entry.name.endsWith('.d.ts')) {
      acc.push(full);
    }
  }
  return acc;
}

const files = [];
for (const dir of DIRS) {
  const full = path.join(APP_ROOT, dir);
  if (fs.existsSync(full)) walk(full, files);
}

let totalChanged = 0;
const allSkipped = [];

for (const file of files) {
  if (file.includes('theme-tokens.ts')) continue;
  const result = transformFile(file);
  if (!result) continue;
  totalChanged += result.changed.length;
  allSkipped.push(...result.skipped);
  if (!DRY) fs.writeFileSync(file, result.output, 'utf8');
  console.log(`${path.relative(APP_ROOT, file)}: ${result.changed.length} thay đổi`);
}

console.log(`\nTổng: ${totalChanged} thay đổi trên ${files.length} file.`);
if (allSkipped.length) {
  console.log('\nBỎ QUA (cần xử lý tay):');
  for (const s of allSkipped) console.log('  ' + s);
}
