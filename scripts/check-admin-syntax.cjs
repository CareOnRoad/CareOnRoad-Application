/**
 * Reports source files that do not parse.
 *
 * A codemod that splices a file by character range can silently corrupt it
 * when the ranges are not in file order. This script is the safety net:
 * it parses every admin source file with the TypeScript compiler and
 * prints the ones that fail, so a corruption is caught before the build.
 *
 * Run it with:
 *   node scripts/check-admin-syntax.cjs
 */
const fs = require("fs");
const path = require("path");
const ts = require(require.resolve("typescript", {
  paths: [path.join(process.cwd(), "apps/web")]
}));

const { ADMIN_AUDITED_FILES, relativePath } = require("./lib/admin-audit.cjs");

const files = ADMIN_AUDITED_FILES();
const broken = [];

for (const file of files) {
  const source = fs.readFileSync(file, "utf8");
  const sourceFile = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.ESNext,
    true,
    ts.ScriptKind.TSX
  );

  const diagnostics = sourceFile.parseDiagnostics ?? [];

  if (diagnostics.length > 0) {
    const messages = diagnostics.slice(0, 3).map((diagnostic) => {
      const { line, character } = sourceFile.getLineAndCharacterOfPosition(
        diagnostic.start ?? 0
      );
      return `${line + 1}:${character + 1} ${ts.flattenDiagnosticMessageText(
        diagnostic.messageText,
        " "
      )}`;
    });

    broken.push({ file: relativePath(file), messages });
  }
}

if (broken.length === 0) {
  console.log("all files parse:", files.length);
  process.exit(0);
}

console.log("files that do not parse:", broken.length);
console.log("");

for (const entry of broken) {
  console.log(entry.file);
  for (const message of entry.messages) {
    console.log("  ", message);
  }
}

process.exit(1);
