const path = require('node:path');
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  { ignores: ['dist/**', '.expo/**'] },
  {
    files: ['**/*.js', '**/*.cjs'],
    languageOptions: { globals: { __dirname: 'readonly' } },
  },
  {
    // Compiler diagnostics stay visible without changing existing runtime flows.
    // React Compiler is explicitly disabled in app.config.ts.
    rules: {
      'react-hooks/set-state-in-effect': 'warn',
      'react-hooks/purity': 'warn',
      'react-hooks/preserve-manual-memoization': 'warn',
      'react-hooks/static-components': 'warn',
    },
  },
  {
    settings: {
      'import/resolver': { typescript: { project: path.join(__dirname, 'tsconfig.json') } },
    },
  },
  {
    // Reanimated dùng `SharedValue` — ghi vào `.value` là cách DUY NHẤT để
    // điều khiển animated value, nhưng rule `react-hooks/immutability` của
    // React Compiler lại coi đó là "sửa giá trị đã truyền vào hook".
    //
    // Rule này chỉ có cơ sở khi React Compiler BẬT, mà ứng dụng này tắt
    // hẳn (`app.config.ts` -> `experiments.reactCompiler: false`). Nên với các
    // file dùng Reanimated, ta tắt rule thay vì ép code phải viết sai.
    //
    // File mới dùng `react-native-reanimated` cũng phải được thêm vào đây.
    files: [
      'src/components/map/garage-sheet.tsx',
      'src/components/map/garage-sheet-drag-handle.tsx',
    ],
    rules: {
      'react-hooks/immutability': 'off',
    },
  },
]);
