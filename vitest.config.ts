import { defineConfig } from "vitest/config";

// 只跑各套件 test/ 底下的測試；baseline 的差分工具走自己的 CLI，不在這裡。
export default defineConfig({
  test: { include: ["packages/*/test/**/*.test.ts", "pipelines/ontology/test/**/*.test.ts", "apps/api/test/**/*.test.ts"] },
});
