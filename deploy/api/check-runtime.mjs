// 執行期映像的建置檢查（deploy/Dockerfile 的最後一步，跑完就刪）：
// bundle 裡每個 external 套件都要能從 /app 解析到。pnpm 的 hoisted 安裝若把某個套件放進巢狀的 node_modules，
// 或 --prod 漏裝了某個只被 workspace 套件依賴的套件，這裡會在建置時失敗，而不是等到 API 啟動才發現。
import { readFileSync } from "node:fs";

const list = JSON.parse(readFileSync(new URL("./externals.json", import.meta.url), "utf8"));
if (!Array.isArray(list) || list.length === 0) {
  process.stderr.write("externals.json 是空的，檢查不到任何東西\n");
  process.exit(1);
}
const missing = [];
for (const spec of list) {
  try {
    import.meta.resolve(spec);
  } catch (err) {
    missing.push(`${spec}（${err.code ?? err.message}）`);
  }
}
if (missing.length > 0) {
  process.stderr.write(`執行期映像缺少 ${missing.length} 個套件：\n  ${missing.join("\n  ")}\n`);
  process.exit(1);
}
process.stdout.write(`執行期相依檢查通過：${list.length} 個 external 都解析得到\n`);
