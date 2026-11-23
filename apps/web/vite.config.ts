import react from '@vitejs/plugin-react';
import {defineConfig} from 'vite';

// 開發時 /api/* 代理到本機的 apps/api（pnpm api，預設 127.0.0.1:3100），並去掉 /api 前綴；
// 正式部署由反向代理做同樣的事，前端程式碼不需要分環境（見 src/api/client.ts）。
const API_TARGET = 'http://127.0.0.1:3100';

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': {target: API_TARGET, changeOrigin: true, rewrite: (path) => path.replace(/^\/api/, '')},
    },
  },
});
