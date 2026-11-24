// 前端靜態檔的預壓縮（部署建置時執行）：每個可壓縮的檔案旁邊產生 .br、.zst、.gz，
// 由 Caddy 的 `file_server { precompressed br zstd gzip }` 直接送出。
//
// 為什麼不靠 Caddy 的 encode 現場壓：它用低壓縮等級，2026-11-24 實測首屏 CSS（含楷體 230 個 unicode-range 宣告）
// zstd 傳輸 186 KB；建置時用最高等級，brotli 11 是 99 KB、zstd 19 是 106 KB，JS 也小 10–15%。
// 只用 Node 內建的 zlib（Node 22.15 以上有 zstd），不加相依。
//
// 用法：node deploy/caddy/precompress.mjs <dist 目錄>
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { brotliCompressSync, constants as C, gzipSync, zstdCompressSync } from "node:zlib";

const COMPRESSIBLE = /\.(?:js|mjs|css|html|svg|json|txt|map|webmanifest)$/;
// 太小的檔案壓了反而可能變大，也不值得多一個請求分支
const MIN_BYTES = 1024;

const root = process.argv[2];
if (!root) throw new Error("用法：node deploy/caddy/precompress.mjs <dist 目錄>");

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* walk(p);
    else yield p;
  }
}

let count = 0;
let cssCount = 0;
let rawTotal = 0;
let brTotal = 0;
for (const file of walk(root)) {
  if (!COMPRESSIBLE.test(file)) continue;
  const raw = readFileSync(file);
  if (raw.length < MIN_BYTES) continue;
  const br = brotliCompressSync(raw, {
    params: { [C.BROTLI_PARAM_QUALITY]: 11, [C.BROTLI_PARAM_SIZE_HINT]: raw.length },
  });
  writeFileSync(`${file}.br`, br);
  writeFileSync(`${file}.zst`, zstdCompressSync(raw, { params: { [C.ZSTD_c_compressionLevel]: 19 } }));
  writeFileSync(`${file}.gz`, gzipSync(raw, { level: 9 }));
  count++;
  if (file.endsWith(".css")) cssCount++;
  rawTotal += raw.length;
  brTotal += br.length;
}

// 空跑防護：dist 路徑寫錯或建置沒產出時，不能默默產生「什麼都沒壓」的映像
if (count === 0 || cssCount === 0) {
  throw new Error(`預壓縮沒有處理到任何檔案（共 ${count} 個、CSS ${cssCount} 個）：${root} 是不是 Vite 的輸出目錄？`);
}
console.log(`預壓縮 ${count} 個檔案（CSS ${cssCount} 個）：原始 ${(rawTotal / 1024).toFixed(0)} KB → brotli ${(brTotal / 1024).toFixed(0)} KB`);
