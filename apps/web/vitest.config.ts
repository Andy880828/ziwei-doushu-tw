import {defineConfig} from 'vitest/config';

// apps/web 的元件與純函式測試（jsdom）。根目錄的 vitest.config.ts 不含這裡，要單獨跑：pnpm --filter @ziwei/web test
export default defineConfig({
  test: {
    include: ['test/**/*.test.{ts,tsx}'],
    environment: 'jsdom',
  },
});
