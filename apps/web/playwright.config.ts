// 端到端驗收（P5-2）：對著本機部署（deploy/compose.yml 的 api，兼送前端與 /api）跑，不起 dev server。
// 需要部署、真閘道與 docker（資料庫斷言與倪師層重起 api），所以不在 pnpm test 裡：
//   vitest 只撿 test/**/*.test.{ts,tsx}（apps/web/vitest.config.ts），e2e 的檔名是 *.e2e.ts，兩邊都對不上。
//
//   pnpm --filter @ziwei/web e2e
//
// 環境變數（都有預設值）：
//   E2E_BASE_URL            受測網址，預設 http://127.0.0.1:8080（compose 的 DEPLOY_HTTP_PORT）
//   E2E_OUTPUT_DIR          截圖、錄影、trace 放哪裡，預設 apps/web/e2e-results（已 .gitignore）
//   E2E_ADMIN_USER          管理員名稱（pnpm deploy:local:admin 建的），預設 e2eadmin
//   E2E_ADMIN_PASSWORD_FILE 管理員密碼檔（第一行）；密碼不放環境變數、不進 repo
import {defineConfig, devices} from '@playwright/test';

const outputDir = process.env.E2E_OUTPUT_DIR ?? 'e2e-results';

export default defineConfig({
  testDir: 'e2e',
  testMatch: '**/*.e2e.ts',
  // 同一個部署、同一組速率限制與全站設定（倪師層要重起 api）：一次只跑一個
  workers: 1,
  fullyParallel: false,
  retries: 0,
  // AI 一輪在真閘道上可能要一兩分鐘
  timeout: 240_000,
  expect: {timeout: 15_000},
  outputDir: `${outputDir}/artifacts`,
  reporter: [['list'], ['json', {outputFile: `${outputDir}/results.json`}]],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://127.0.0.1:8080',
    locale: 'zh-TW',
    timezoneId: 'Asia/Taipei',
    trace: 'on',
    video: 'on',
    screenshot: 'on',
  },
  projects: [
    {name: 'chromium', use: {...devices['Desktop Chrome'], viewport: {width: 1440, height: 1000}}},
    // 手機（390×844）：只跑匿名流程；其餘案例要註冊帳號與呼叫真閘道，桌機跑一次就夠
    {name: 'mobile', testMatch: '**/anonymous.e2e.ts', use: {...devices['Desktop Chrome'], viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true}},
  ],
});
