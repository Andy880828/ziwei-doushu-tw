// 產生宣紙的靜態後備貼圖（P7-W5）：pnpm --filter @ziwei/web fx:paper-tile
//
// 在 headless Chromium（SwiftShader）裡跑 src/fx/shaders.ts 的 PAPER_FS，以 base.css 的 --paper-grain-size 為邊長、
// 1 倍像素畫一張遮罩，編成有損 WebP 寫到 public/paper-grain.webp，去掉 ICC profile（遮罩是資料不是照片，
// 不該被色彩管理改值，也省 456 B）；最後把 PAPER_FS 的 sha256 寫回 shaders.ts 的 PAPER_TILE_SOURCE_SHA256，
// fx-gate.test.ts 以它守「改了 shader 卻沒重產貼圖」。
//
// 需要 Node 能直接 import .ts（Node 23.6 以上預設開啟型別剝除）與已安裝的 Playwright Chromium。
import {createHash} from 'node:crypto';
import {readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {chromium} from '@playwright/test';
import {PAPER_FS, QUAD_VS} from '../src/fx/shaders.ts';

/** 有損 WebP 的品質：0.6 時 512px 約 22 KB；纖維芯乘上濃度後只剩十幾階灰，再高也看不出差別 */
const QUALITY = 0.6;

const web = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const css = readFileSync(web('src/styles/base.css'), 'utf8');
const sizeMatch = /--paper-grain-size\s*:\s*(\d+)px\s*;/.exec(css);
if (!sizeMatch) throw new Error('gen-paper-tile：base.css 找不到 --paper-grain-size（要是整數 px）');
const tile = Number(sizeMatch[1]);

const browser = await chromium.launch({args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']});
let bytes;
try {
  const page = await browser.newPage();
  const res = await page.evaluate(
    async ({vs, fs, tile, quality}) => {
      const c = document.createElement('canvas');
      c.width = c.height = tile;
      const gl = c.getContext('webgl2', {preserveDrawingBuffer: true, antialias: false});
      if (!gl) return {err: '取不到 WebGL2 context'};
      const mk = (type, src) => {
        const s = gl.createShader(type);
        gl.shaderSource(s, src);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? '（沒有訊息）');
        return s;
      };
      const p = gl.createProgram();
      gl.attachShader(p, mk(gl.VERTEX_SHADER, vs));
      gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs));
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) return {err: gl.getProgramInfoLog(p)};
      gl.useProgram(p);
      gl.bindVertexArray(gl.createVertexArray());
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      const u = (n) => gl.getUniformLocation(p, n);
      gl.viewport(0, 0, tile, tile);
      // 與 engine.ts 的 PaperGrain 相同的 uniform（1 倍像素：u_res 等於 u_tile）
      gl.uniform2f(u('u_res'), tile, tile);
      gl.uniform2f(u('u_origin'), 0, 0);
      gl.uniform2f(u('u_ax'), tile, 0);
      gl.uniform2f(u('u_ay'), 0, tile);
      gl.uniform1f(u('u_tile'), tile);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      const blob = await new Promise((r) => c.toBlob(r, 'image/webp', quality));
      if (!blob || blob.type !== 'image/webp') return {err: `toBlob 沒有給 WebP（${blob?.type ?? 'null'}）`};
      return {bytes: Array.from(new Uint8Array(await blob.arrayBuffer()))};
    },
    {vs: QUAD_VS, fs: PAPER_FS, tile, quality: QUALITY},
  );
  if (res.err) throw new Error(`gen-paper-tile：${res.err}`);
  bytes = Buffer.from(res.bytes);
} finally {
  await browser.close();
}

/** 只留影像本體的 'VP8 ' chunk：去掉 VP8X 與 ICCP（遮罩沒有 alpha、動畫、EXIF） */
function stripToSimpleLossy(buf) {
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') throw new Error('gen-paper-tile：不是 WebP');
  const chunks = [];
  for (let o = 12; o + 8 <= buf.length; ) {
    const id = buf.toString('ascii', o, o + 4);
    const len = buf.readUInt32LE(o + 4);
    chunks.push({id, data: buf.subarray(o + 8, o + 8 + len)});
    o += 8 + len + (len % 2);
  }
  const ids = chunks.map((c) => c.id);
  const vp8 = chunks.find((c) => c.id === 'VP8 ');
  const unexpected = ids.filter((id) => !['VP8X', 'ICCP', 'VP8 '].includes(id));
  if (!vp8 || unexpected.length > 0) throw new Error(`gen-paper-tile：預期只有 VP8X／ICCP／VP8，實際是 ${ids.join(', ')}`);
  const pad = vp8.data.length % 2;
  const out = Buffer.alloc(12 + 8 + vp8.data.length + pad);
  out.write('RIFF', 0, 'ascii');
  out.writeUInt32LE(out.length - 8, 4);
  out.write('WEBP', 8, 'ascii');
  out.write('VP8 ', 12, 'ascii');
  out.writeUInt32LE(vp8.data.length, 16);
  vp8.data.copy(out, 20);
  return {out, dropped: ids.filter((id) => id !== 'VP8 ')};
}

const {out, dropped} = stripToSimpleLossy(bytes);
writeFileSync(web('public/paper-grain.webp'), out);

const sha = createHash('sha256').update(PAPER_FS).digest('hex');
const shadersPath = web('src/fx/shaders.ts');
const shaders = readFileSync(shadersPath, 'utf8');
const re = /(export const PAPER_TILE_SOURCE_SHA256 = ')[0-9a-f]*(';)/;
if (!re.test(shaders)) throw new Error('gen-paper-tile：shaders.ts 找不到 PAPER_TILE_SOURCE_SHA256，無法寫回');
writeFileSync(shadersPath, shaders.replace(re, `$1${sha}$2`));

console.log(`public/paper-grain.webp：${tile}px、${out.length} bytes（品質 ${QUALITY}，去掉 ${dropped.join('、') || '無'}）`);
console.log(`PAPER_TILE_SOURCE_SHA256 = ${sha}（已寫回 src/fx/shaders.ts）`);
