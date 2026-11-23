// 全量讀本掃描（唯讀 v4_norm.readings）：結構單元的依附關係與 NC 區塊歸屬都要看「同一讀本裡的共現」。
// 依年份分給 worker thread 平行處理，主執行緒合併。每個 worker 自己連線、以 COPY 串流該年的 line_ids。
//
// 每個讀本裡：
//   - 結構單元的作用範圍（scopeOf）內、可被依附的行（渲染或內容單元）＝它的依附對象；同一讀本只算一次。
//     範圍內一個依附對象都沒有，記為孤兒出現（orphan）。
//   - 以 h1／h2／--- 切段；段內有 NC 區塊開頭行（同坐樣板）時，段內每個非空行記一次「區塊內」，否則記「區塊外」。
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import readline from "node:readline";
import { to as copyTo } from "pg-copy-streams";
import { connect } from "../db.ts";
import { describeError, log } from "../log.ts";

/** 每行的版面角色代碼（Uint8Array，以行 id 為索引）。 */
export const META = { absent: 0, blank: 1, dep: 2, h1: 3, h2: 4, h3: 5, hr: 6, glossary: 7, intro: 8, quote: 9 } as const;
export type MetaCode = (typeof META)[keyof typeof META];

/** id 上限：依附關係以 s * ID_SPACE + d 當鍵。 */
export const ID_SPACE = 1 << 22;

export interface ScanInput {
  /** worker 的身分標記：本檔被別的 worker import 時（例：依附規則的掃描），不可搶它們的訊息 */
  kind: "units-scan";
  norm: string;
  meta: Uint8Array;
  opener: Uint8Array;
}

export interface ScanPartial {
  readings: number;
  /** [s, d, readings] 三元組攤平 */
  deps: Float64Array;
  inBlock: Int32Array;
  outBlock: Int32Array;
  /** 結構單元出現的讀本數（以 id 為索引） */
  structSeen: Int32Array;
  /** 結構單元在讀本中範圍內沒有任何依附對象的次數 */
  orphan: Int32Array;
  /** 段落型範圍為空、改用到下一個標題為止的次數 */
  fallback: Int32Array;
  /** 區塊開頭行所在的段不是以 ## 開頭的次數 */
  openerOutsideH2: number;
}

const isBoundary = (m: number, level: number): boolean => {
  // level：h1=3 只被 h1/h2/hr 截斷；h3=5 另外被 h3 截斷；段落型被 h1/h2/h3/hr 截斷
  if (m === META.h1 || m === META.h2 || m === META.hr) return true;
  if (m === META.h3) return level === META.h3 || level === META.intro || level === META.glossary || level === META.quote;
  return false;
};

/**
 * 結構單元在讀本中的作用範圍，回傳可被依附的行的位置；第二個值表示是否用了 fallback。
 * - h1、h2：到下一個 h1、h2、--- 為止；h3：另外到下一個 h3 為止；---：到下一個 --- 或 h1 為止。
 * - 引言、小標：往後到段落結束（空行）；段落內沒有可依附的行時，改成到下一個標題為止。
 * - 〔词义〕：往前到段落開頭；段落內沒有可依附的行時，改成往前到上一個標題為止。
 * - > 引言／附註：所在標題段的前後全部（它可能在段首當引言，也可能在段尾當附註，例：健康段尾的「不是医学诊断」）。
 */
export function scopeOf(ids: ArrayLike<number>, meta: Uint8Array, p: number): [number[], boolean] {
  const m = meta[ids[p]!]!;
  const out: number[] = [];
  const n = ids.length;
  if (m === META.h1 || m === META.h2 || m === META.h3) {
    for (let q = p + 1; q < n; q++) {
      const x = meta[ids[q]!]!;
      if (isBoundary(x, m)) break;
      if (x === META.dep) out.push(q);
    }
    return [out, false];
  }
  if (m === META.hr) {
    for (let q = p + 1; q < n; q++) {
      const x = meta[ids[q]!]!;
      if (x === META.hr || x === META.h1) break;
      if (x === META.dep) out.push(q);
    }
    return [out, false];
  }
  if (m === META.quote) {
    for (let q = p - 1; q >= 0; q--) {
      const x = meta[ids[q]!]!;
      if (isBoundary(x, m)) break;
      if (x === META.dep) out.push(q);
    }
    for (let q = p + 1; q < n; q++) {
      const x = meta[ids[q]!]!;
      if (isBoundary(x, m)) break;
      if (x === META.dep) out.push(q);
    }
    return [out, false];
  }
  const step = m === META.glossary ? -1 : 1;
  for (let q = p + step; q >= 0 && q < n; q += step) {
    const x = meta[ids[q]!]!;
    if (x === META.blank || isBoundary(x, m)) break;
    if (x === META.dep) out.push(q);
  }
  if (out.length > 0) return [out, false];
  for (let q = p + step; q >= 0 && q < n; q += step) {
    const x = meta[ids[q]!]!;
    if (isBoundary(x, m)) break;
    if (x === META.dep) out.push(q);
  }
  return [out, true];
}

/** 解析 COPY 輸出的 integer[] 字面值 `{1,2,3}`。 */
export function parseIntArray(s: string, into: number[]): number[] {
  into.length = 0;
  let v = 0;
  let has = false;
  for (let i = 1; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 48 && c <= 57) {
      v = v * 10 + (c - 48);
      has = true;
    } else if (c === 44 || c === 125) {
      if (has) into.push(v);
      v = 0;
      has = false;
    } else throw new Error(`line_ids 字面值無法解析：${s.slice(0, 40)}`);
  }
  return into;
}

async function scanYear(y: number, input: ScanInput): Promise<ScanPartial> {
  const { meta, opener } = input;
  const size = meta.length;
  const deps = new Map<number, number>();
  const inBlock = new Int32Array(size);
  const outBlock = new Int32Array(size);
  const structSeen = new Int32Array(size);
  const orphan = new Int32Array(size);
  const fallback = new Int32Array(size);
  let openerOutsideH2 = 0;
  let readings = 0;
  const seen = new Set<number>();
  const ids: number[] = [];
  const client = await connect(`ontology-units-scan-${y}`);
  try {
    const stream = client.query(copyTo(`COPY (SELECT line_ids FROM ${input.norm}.readings WHERE y = ${y}) TO STDOUT`));
    const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
    for await (const row of rl) {
      parseIntArray(row, ids);
      readings++;
      seen.clear();
      for (let p = 0; p < ids.length; p++) {
        const id = ids[p]!;
        const m = meta[id]!;
        if (m === META.absent) throw new Error(`讀本引用了不在單元表裡的行 ${id}`);
        if (m === META.blank || m === META.dep) continue;
        const sk = id * ID_SPACE;
        if (!seen.has(sk)) {
          seen.add(sk);
          structSeen[id]!++;
        }
        const [scope, fb] = scopeOf(ids, meta, p);
        if (fb) fallback[id]!++;
        if (scope.length === 0) orphan[id]!++;
        for (const q of scope) {
          const key = sk + ids[q]!;
          if (seen.has(key)) continue;
          seen.add(key);
          deps.set(key, (deps.get(key) ?? 0) + 1);
        }
      }
      // NC 區塊：以 h1／h2／--- 切段
      let a = 0;
      while (a < ids.length) {
        let b = a + 1;
        while (b < ids.length) {
          const x = meta[ids[b]!]!;
          if (x === META.h1 || x === META.h2 || x === META.hr) break;
          b++;
        }
        let hasOpener = false;
        for (let q = a; q < b; q++) if (opener[ids[q]!]) hasOpener = true;
        if (hasOpener && meta[ids[a]!] !== META.h2) openerOutsideH2++;
        const arr = hasOpener ? inBlock : outBlock;
        for (let q = a; q < b; q++) if (meta[ids[q]!] !== META.blank) arr[ids[q]!]!++;
        a = b;
      }
    }
  } finally {
    await client.end();
  }
  const flat = new Float64Array(deps.size * 3);
  let i = 0;
  for (const [k, n] of deps) {
    flat[i++] = Math.floor(k / ID_SPACE);
    flat[i++] = k % ID_SPACE;
    flat[i++] = n;
  }
  return { readings, deps: flat, inBlock, outBlock, structSeen, orphan, fallback, openerOutsideH2 };
}

export interface ScanResult {
  readings: number;
  /** 結構單元 id → (依附對象 id → 共現讀本數) */
  deps: Map<number, Map<number, number>>;
  inBlock: Int32Array;
  outBlock: Int32Array;
  structSeen: Int32Array;
  orphan: Int32Array;
  fallback: Int32Array;
  openerOutsideH2: number;
  years: number;
  seconds: number;
}

const WORKER_URL = new URL(import.meta.url);

/** 主執行緒：把年份分給 worker，合併結果。任何一年失敗就整體失敗（依附關係不能缺年份）。 */
export async function runScan(input: ScanInput, years: readonly number[], workers: number): Promise<ScanResult> {
  const t0 = Date.now();
  const size = input.meta.length;
  if (size > ID_SPACE) throw new Error(`行 id 上限 ${size} 超過 ${ID_SPACE}`);
  const res: ScanResult = {
    readings: 0, deps: new Map(), inBlock: new Int32Array(size), outBlock: new Int32Array(size),
    structSeen: new Int32Array(size), orphan: new Int32Array(size), fallback: new Int32Array(size), openerOutsideH2: 0, years: 0, seconds: 0,
  };
  const merge = (part: ScanPartial): void => {
    res.readings += part.readings;
    res.openerOutsideH2 += part.openerOutsideH2;
    res.years++;
    for (let i = 0; i < size; i++) {
      res.inBlock[i]! += part.inBlock[i]!;
      res.outBlock[i]! += part.outBlock[i]!;
      res.structSeen[i]! += part.structSeen[i]!;
      res.orphan[i]! += part.orphan[i]!;
      res.fallback[i]! += part.fallback[i]!;
    }
    const d = part.deps;
    for (let i = 0; i < d.length; i += 3) {
      const s = d[i]!;
      let m = res.deps.get(s);
      if (!m) res.deps.set(s, (m = new Map()));
      m.set(d[i + 1]!, (m.get(d[i + 1]!) ?? 0) + d[i + 2]!);
    }
  };
  const queue = [...years];
  const errors: string[] = [];
  await Promise.all(
    Array.from({ length: Math.max(1, Math.min(workers, years.length)) }, async () => {
      const w = new Worker(WORKER_URL, { workerData: input });
      try {
        for (;;) {
          const y = queue.shift();
          if (y === undefined || errors.length > 0) break;
          type Msg = { ok: true; part: ScanPartial } | { ok: false; error: string };
          const msg = await new Promise<Msg>((resolve) => {
            const onMsg = (m: Msg): void => {
              w.off("error", onErr);
              resolve(m);
            };
            const onErr = (e: Error): void => {
              w.off("message", onMsg);
              resolve({ ok: false, error: describeError(e) });
            };
            w.once("message", onMsg);
            w.once("error", onErr);
            w.postMessage(y);
          });
          if (!msg.ok) {
            errors.push(`${y} 年：${msg.error}`);
            break;
          }
          merge(msg.part);
          log("INFO", "units-scan", `${y} 年完成：${msg.part.readings} 份讀本（累計 ${res.years}/${years.length} 年）`);
        }
      } finally {
        await w.terminate();
      }
    }),
  );
  if (errors.length > 0) throw new Error(`讀本掃描失敗：\n${errors.join("\n")}`);
  res.seconds = (Date.now() - t0) / 1000;
  return res;
}

// 只有 runScan 開的 worker 才處理訊息。別的 worker 若 import 本檔（為了 scopeOf、parseIntArray），
// 不加這道判斷會多掛一個 message handler，把別人的工作當成年份來掃（P2-3d1 實測踩過）。
if (!isMainThread && (workerData as Partial<ScanInput> | null)?.kind === "units-scan") {
  const port = parentPort!;
  const input = workerData as ScanInput;
  port.on("message", (y: number) => {
    scanYear(y, input).then(
      (part) => port.postMessage({ ok: true, part }, [part.deps.buffer, part.inBlock.buffer, part.outBlock.buffer, part.structSeen.buffer, part.orphan.buffer, part.fallback.buffer] as ArrayBuffer[]),
      (e: unknown) => port.postMessage({ ok: false, error: describeError(e) }),
    );
  });
}
