import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

/**
 * Static guard: source mobile KHÔNG được import `react-native-maps`.
 *
 * Map tab đã chuyển sang MapLibre + Goong Maps. `react-native-maps` vẫn còn
 * trong `package.json` để ROLLBACK dễ dàng, nhưng không được import ở bất kỳ
 * đâu trong source — nếu còn import, app sẽ kéo cả Google Maps SDK native
 * vào bundle và tốn quota Google trong khi không dùng (FR-033).
 *
 * Chỉ khớp với lệnh IMPORT/REQUIRE thực sự, KHÔNG khớp comment. Comment
 * giải thích "vì sao rollback vẫn giữ dependency" là thông tin có giá trị và
 * phải được phép tồn tại.
 */
const SOURCE_ROOTS = ["src", "app"].map((name) => join(process.cwd(), name));

const IMPORT_PATTERNS = [
  /from\s+['"]react-native-maps/,
  /import\s*\(\s*['"]react-native-maps/,
  /require\s*\(\s*['"]react-native-maps/,
];

function collectSourceFiles(root: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(root)) {
    const fullPath = join(root, entry);
    const stats = statSync(fullPath);
    if (stats.isDirectory()) {
      found.push(...collectSourceFiles(fullPath));
      continue;
    }
    if (!/\.(ts|tsx|mts|cts|js|jsx)$/.test(entry)) {
      continue;
    }
    // Bỏ qua thư mục test: test được phép nhắc tới tên package để kiểm tra.
    if (fullPath.includes(`${join("__tests__")}`)) {
      continue;
    }
    found.push(fullPath);
  }
  return found;
}

test("no mobile source file imports react-native-maps", () => {
  const offenders: string[] = [];
  for (const root of SOURCE_ROOTS) {
    for (const file of collectSourceFiles(root)) {
      const content = readFileSync(file, "utf8");
      if (IMPORT_PATTERNS.some((pattern) => pattern.test(content))) {
        offenders.push(file);
      }
    }
  }
  assert.deepEqual(
    offenders,
    [],
    "react-native-maps must not be imported anywhere in apps/mobile/src or apps/mobile/app",
  );
});
