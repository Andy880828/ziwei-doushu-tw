import react from '@vitejs/plugin-react';
import {stripApiPrefix} from '@ziwei/contracts';
import {defineConfig} from 'vite';

// 開發時 /api/* 代理到本機的 apps/api（pnpm api，預設 127.0.0.1:3100），並去掉 /api 前綴；
// 正式部署由 api 自己做同樣的事。剝前綴的規則只有一個決定點：@ziwei/contracts 的 stripApiPrefix
// （apps/api/test/api-prefix.test.ts 守住兩邊一致），前端程式碼不需要分環境（見 src/api/client.ts）。
// ZIWEI_API_TARGET 可改指向本機部署（http://127.0.0.1:8080/api）：3100 被別的程序占用、
// 或只想看畫面不想起 api 時用。目標路徑會接在去掉 /api 的請求路徑前面。
const API_TARGET = process.env.ZIWEI_API_TARGET ?? 'http://127.0.0.1:3100';

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': {target: API_TARGET, changeOrigin: true, rewrite: (path) => stripApiPrefix(path) ?? path},
    },
  },
});
