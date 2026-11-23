// apps/api 的生產建置（只在 deploy/Dockerfile 的建置階段執行）。
//
// 為什麼預先編譯，而不是在容器裡用 tsx 跑：
//   1. tsx 是根目錄的 devDependency；為了它把整組 dev 相依（typescript、vitest、vite）裝進執行期映像，違反「只裝執行期相依」。
//   2. tsx 每次啟動都要把 apps/api 與 packages/* 的 .ts 重新轉譯；容器重建後快取就沒了，冷啟動慢（P4-2b 實測機器忙時超過 20 秒）。
//   3. 轉譯器是同一個：tsx 本身就是 esbuild，這裡用的是 tsx 相依的那一份 esbuild（從 tsx 的位置解析，版本由 lockfile 釘住），
//      裝飾器的處理（experimentalDecorators、不依賴 emitDecoratorMetadata）與開發時相同。
//
// 做法：把第一方程式（apps/api 與 @ziwei/*）打包成 dist/main.mjs、dist/cli.mjs；第三方套件一律 external，
// 由執行期映像的 node_modules 提供（pnpm --prod 安裝）。
//
// 打包的陷阱：原始碼裡以 `new URL("相對路徑", import.meta.url)` 讀的檔案，打包後會改成相對於 bundle 解析。
// 這裡逐一列在 ASSETS，建置時掃描輸出：出現沒登記的路徑、或登記了卻沒出現（死條目），建置直接失敗。
//
// 用法：node deploy/api/build.mjs <輸出目錄>   （在 repo 根目錄執行）
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire, isBuiltin } from "node:module";
import { dirname, join, resolve } from "node:path";

const REPO = resolve(process.cwd());
const OUT = resolve(process.argv[2] ?? "");
if (!process.argv[2]) {
  process.stderr.write("用法：node deploy/api/build.mjs <輸出目錄>\n");
  process.exit(2);
}

/**
 * 打包後仍以 import.meta.url 相對讀取的檔案。鍵是原始碼中的相對路徑字面值（打包後相對於 dist/*.mjs 解析）。
 * from：repo 內的來源；to：輸出目錄內的位置；from 為 null 表示刻意不放（要寫理由）。
 */
const ASSETS = {
  // apps/api/src/db/migrate.ts：migration 目錄
  "./migrations/": { from: "apps/api/src/db/migrations", to: "dist/migrations" },
  // packages/agent/src/contract.ts：AG-UI 1.0 官方 JSON Schema（RunAgentInput 的形狀驗證）
  "../spec/ag-ui-1.0/schema.json": { from: "packages/agent/spec/ag-ui-1.0/schema.json", to: "spec/ag-ui-1.0/schema.json" },
  // apps/api/src/config.ts：repo 根目錄的 .env。容器內刻意沒有 .env（機密由 compose 以環境變數提供），
  // config.ts 找不到檔案就跳過，所以不放。
  "../../../.env": { from: null, why: "容器不放 .env；機密走環境變數" },
};

const req = createRequire(join(REPO, "package.json"));
const tsxDir = dirname(req.resolve("tsx/package.json"));
const esbuild = createRequire(join(tsxDir, "package.json"))("esbuild");

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

const externals = new Set();
const result = await esbuild.build({
  absWorkingDir: REPO,
  entryPoints: { main: "apps/api/src/main.ts", cli: "apps/api/src/cli.ts" },
  outdir: join(OUT, "dist"),
  outExtension: { ".js": ".mjs" },
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node26",
  // NestJS 的部分錯誤訊息與 log 用類別名稱；不讓 esbuild 為了避免撞名而改名
  keepNames: true,
  // log 要有完整 stack（執行時加 --enable-source-maps）；不內嵌原始碼，只對應行號
  sourcemap: "linked",
  sourcesContent: false,
  metafile: true,
  logLevel: "warning",
  plugins: [
    {
      name: "third-party-external",
      setup(b) {
        // 第一方套件（@ziwei/*）打包進來；其餘裸匯入一律 external
        b.onResolve({ filter: /^[^./]/ }, (args) => {
          if (args.path.startsWith("@ziwei/")) return undefined;
          if (!isBuiltin(args.path)) externals.add(args.path);
          return { path: args.path, external: true };
        });
      },
    },
  ],
});
if (result.errors.length > 0) process.exit(1);

// 掃描輸出中所有 import.meta 的用法：只允許登記過的 new URL("...", import.meta.url)
const failures = [];
const seen = new Set();
for (const file of ["main.mjs", "cli.mjs"]) {
  const code = readFileSync(join(OUT, "dist", file), "utf8");
  const urlPattern = /new URL\(\s*(["'`])([^"'`]+)\1\s*,\s*import\.meta\.url\s*\)/g;
  for (const m of code.matchAll(urlPattern)) {
    const lit = m[2];
    seen.add(lit);
    if (!(lit in ASSETS)) failures.push(`${file}：new URL("${lit}", import.meta.url) 沒有登記在 ASSETS，打包後這個檔案會找不到`);
  }
  const other = code.replace(urlPattern, "").match(/import\.meta\.(url|dirname|filename)|__dirname|__filename/g);
  if (other) failures.push(`${file}：有其他依 bundle 位置解析的寫法（${[...new Set(other)].join("、")}），請確認後登記`);
}
for (const lit of Object.keys(ASSETS)) if (!seen.has(lit)) failures.push(`ASSETS 的「${lit}」在輸出中沒有出現（死條目）`);
if (failures.length > 0) {
  process.stderr.write(`打包資產檢查失敗：\n  ${failures.join("\n  ")}\n`);
  process.exit(1);
}

for (const [lit, a] of Object.entries(ASSETS)) {
  if (a.from === null) continue;
  cpSync(join(REPO, a.from), join(OUT, a.to), { recursive: true });
  process.stdout.write(`資產 ${lit} → ${a.to}\n`);
}

if (externals.size === 0) {
  process.stderr.write("bundle 沒有任何 external：打包外掛沒有作用，執行期相依檢查會變成空跑\n");
  process.exit(1);
}

// 不經 import、在執行期才動態載入的套件：bundle 的 import 掃不到，要手動列（每筆附理由）
const IMPLICIT_EXTERNALS = {
  // NestFactory.create 依名稱 require HTTP adapter（apps/api/src/app.ts 只 import 它的型別，打包時被拿掉）
  "@nestjs/platform-express": "NestFactory 動態載入的 HTTP adapter",
};
for (const spec of Object.keys(IMPLICIT_EXTERNALS)) externals.add(spec);

// 執行期映像用這份清單確認每個 external 都解析得到（deploy/api/check-runtime.mjs）
const list = [...externals].sort();
writeFileSync(join(OUT, "externals.json"), JSON.stringify(list, null, 2) + "\n");
const bytes = Object.values(result.metafile.outputs).reduce((n, o) => n + o.bytes, 0);
process.stdout.write(`打包完成：${Object.keys(result.metafile.inputs).length} 個輸入檔，輸出 ${(bytes / 1024).toFixed(0)} KB，external ${list.length} 個\n`);
