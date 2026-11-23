// v4 年份檔的串流讀取：libzstd 解壓（窗口上限明確設 27）、嚴格 UTF-8、逐行 JSON。
// 解壓內容只經過記憶體，不落地。
import { createReadStream } from "node:fs";
import { createHash } from "node:crypto";
import zlib from "node:zlib";

/** 一筆盤的原始紀錄。欄位形狀由 validateRecord 逐筆驗過。 */
export interface V4Record {
  k: string;
  y: number;
  m: number;
  d: number;
  h: number;
  g: "male" | "female";
  /** 命宮主星（簡體）；資料集裡有 null（1950 年約六分之一的盤），原樣保留。 */
  ms: string | null;
  /** 各主題一個數字；實測等於該主題原文的 UTF-16 單元數（JS `string.length`），見 verify。 */
  t: Record<string, number>;
  c: Record<string, string>;
}

/** 讀檔過程的實際量；讀完才完整，供 MANIFEST 斷言。 */
export interface ReadStats {
  /** 解壓後的總位元組數（含換行），對應 MANIFEST 的 rawBytes。 */
  rawBytes: number;
  /** 非空白行數，也就是紀錄數。 */
  records: number;
  /** 壓縮檔本身的 SHA-256（hex），對應 MANIFEST 的 sha256。 */
  zstSha256: string;
}

const NEWLINE = 0x0a;
/** 有 u 旗標時成對的代理字元會被當成一個碼位，只有孤立的才符合 \p{Cs}。 */
const LONE_SURROGATE = /\p{Cs}/u;

/** 把位元組串流切成以 `\n` 結尾的行（不含 `\n`）。行可能跨 chunk。 */
export async function* bytesToLines(chunks: AsyncIterable<Buffer>, onBytes: (n: number) => void): AsyncGenerator<Buffer> {
  let pending: Buffer[] = [];
  for await (const chunk of chunks) {
    onBytes(chunk.length);
    let start = 0;
    for (;;) {
      const nl = chunk.indexOf(NEWLINE, start);
      if (nl < 0) break;
      const piece = chunk.subarray(start, nl);
      if (pending.length > 0) {
        pending.push(piece);
        yield Buffer.concat(pending);
        pending = [];
      } else {
        yield piece;
      }
      start = nl + 1;
    }
    if (start < chunk.length) pending.push(chunk.subarray(start));
  }
  if (pending.length > 0) yield Buffer.concat(pending);
}

/** 嚴格 UTF-8：遇到無效位元組就丟錯；不吃掉 BOM（BOM 也是資料的一部分）。 */
export function strictUtf8Decoder(): TextDecoder {
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
}

/** 一律用這個建立解壓串流：v4 用了 `zstd --long=27`，窗口上限要明確放寬到 2^27。 */
export function createV4Decompressor(): zlib.ZstdDecompress {
  return zlib.createZstdDecompress({ params: { [zlib.constants.ZSTD_d_windowLogMax]: 27 } });
}

/**
 * 逐筆讀出一個年份檔。`stats` 會在讀的過程中更新，generator 結束時才是最終值。
 * 任何一行不是合法 UTF-8 或 JSON 都直接丟錯，不跳過。
 */
export async function* readYearFile(file: string, topics: readonly string[], stats: ReadStats): AsyncGenerator<V4Record> {
  const zstHash = createHash("sha256");
  const input = createReadStream(file, { highWaterMark: 1 << 20 });
  input.on("data", (b) => zstHash.update(b as Buffer));
  const decompressed = input.pipe(createV4Decompressor());
  input.on("error", (e) => decompressed.destroy(e));
  const decoder = strictUtf8Decoder();
  let lineNo = 0;
  try {
    for await (const line of bytesToLines(decompressed, (n) => (stats.rawBytes += n))) {
      lineNo++;
      const text = decoder.decode(line);
      if (text.trim().length === 0) continue; // 與普查相同：空白行不算紀錄
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch (e) {
        throw new Error(`${file} 第 ${lineNo} 行不是合法 JSON：${(e as Error).message}`, { cause: e });
      }
      const rec = validateRecord(parsed, topics, `${file} 第 ${lineNo} 行`);
      stats.records++;
      yield rec;
    }
  } finally {
    decompressed.destroy();
    input.destroy();
  }
  stats.zstSha256 = zstHash.digest("hex");
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/** 欄位形狀與 `k` 的組成都要對；不合就丟錯，不猜。 */
export function validateRecord(raw: unknown, topics: readonly string[], where: string): V4Record {
  const r = raw as Partial<V4Record>;
  const bad = (msg: string): never => {
    throw new Error(`${where}：${msg}`);
  };
  if (typeof r !== "object" || r === null) bad("不是物件");
  for (const f of ["y", "m", "d", "h"] as const) {
    if (!Number.isInteger(r[f])) bad(`${f} 不是整數`);
  }
  if (r.g !== "male" && r.g !== "female") bad(`g 不是 male／female：${String(r.g)}`);
  if (typeof r.ms !== "string" && r.ms !== null) bad(`ms 不是字串也不是 null：${JSON.stringify(r.ms)}`);
  const k = `${r.y}-${pad2(r.m!)}-${pad2(r.d!)}-${r.h}-${r.g}`;
  if (r.k !== k) bad(`k ${String(r.k)} 與欄位組出的 ${k} 不符`);
  if (r.h! < 0 || r.h! > 11) bad(`h 超出 0–11：${r.h}`);
  const c = r.c;
  const t = r.t;
  if (typeof c !== "object" || c === null || typeof t !== "object" || t === null) bad("c 或 t 不是物件");
  const cKeys = Object.keys(c!);
  const tKeys = Object.keys(t!);
  if (cKeys.join(",") !== topics.join(",")) bad(`c 的主題與順序不符 MANIFEST：${cKeys.join(",")}`);
  if ([...tKeys].sort().join(",") !== [...topics].sort().join(",")) bad(`t 的主題不符 MANIFEST：${tKeys.join(",")}`);
  for (const topic of topics) {
    const text = c![topic];
    if (typeof text !== "string") bad(`c.${topic} 不是字串`);
    // 孤立代理字元在編碼成 UTF-8 時會被無聲換成 U+FFFD，必須擋下
    if (LONE_SURROGATE.test(text!)) bad(`c.${topic} 含孤立代理字元`);
    if (text!.includes("\u0000")) bad(`c.${topic} 含 NUL，PostgreSQL text 存不下`);
    if (!Number.isInteger(t![topic])) bad(`t.${topic} 不是整數`);
  }
  return r as V4Record;
}
