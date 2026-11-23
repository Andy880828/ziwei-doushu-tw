// 單一年份的驗證（在 worker thread 裡跑）：盤鍵覆蓋、兩種形狀的命盤欄位一致、
// 全量逐讀本由正規化形狀重組並比雜湊、原樣形狀的雜湊（伺服器端算）比對、一小批逐字比對、t 的意義。
import { createHash } from "node:crypto";
import type pg from "pg";
import { connect, type Schemas } from "./db.ts";

/** 主執行緒載入一次行表後，以 SharedArrayBuffer 分給所有 worker。 */
export interface VerifyShared {
  /** 全部行的 UTF-8 位元組串接。 */
  bytes: SharedArrayBuffer;
  /** start[id]：該行在 bytes 的起點；len[id] = -1 代表行表沒有這個 id。 */
  start: SharedArrayBuffer;
  len: SharedArrayBuffer;
  /** 該行的 UTF-16 單元數（用來檢查 t）。 */
  len16: SharedArrayBuffer;
  /** 1 = strip 後非空（普查會算這一行）。 */
  census: SharedArrayBuffer;
  maxId: number;
}

export interface VerifyYearTask {
  year: number;
  schemas: Schemas;
  topics: string[];
  /** 每隔幾盤取一盤做逐字比對（取出原樣原文與重組結果逐位元組比較）。 */
  verbatimEvery: number;
}

export interface Findings {
  count: number;
  sample: string[];
}

export interface VerifyYearResult {
  year: number;
  rawCharts: number;
  normCharts: number;
  readings: number;
  missingRaw: Findings;
  missingNorm: Findings;
  extraKeys: Findings;
  incompleteReadings: Findings;
  metaMismatch: Findings;
  missingLineIds: Findings;
  reconMismatch: Findings;
  rawMismatch: Findings;
  verbatimChecked: number;
  verbatimMismatch: Findings;
  tUtf16Mismatch: Findings;
  censusLineTotal: number;
  /** 這一年各行的出現次數（稀疏：ids[i] 出現 counts[i] 次）。 */
  occIds: Int32Array;
  occCounts: Int32Array;
}

const SAMPLE = 10;

function findings(): Findings {
  return { count: 0, sample: [] };
}

function note(f: Findings, what: string): void {
  f.count++;
  if (f.sample.length < SAMPLE) f.sample.push(what);
}

function daysInMonth(y: number, m: number): number {
  if (m === 2) return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28;
  return [4, 6, 9, 11].includes(m) ? 30 : 31;
}

/** 一年應有的全部盤鍵：每個真實國曆日 × 12 時辰 × 2 性別。MANIFEST 每年 8760／8784 盤正是這個數。 */
export function expectedKeys(y: number): string[] {
  const out: string[] = [];
  for (let m = 1; m <= 12; m++) {
    for (let d = 1; d <= daysInMonth(y, m); d++) {
      for (let h = 0; h < 12; h++) {
        for (const g of ["male", "female"]) out.push(`${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}-${h}-${g}`);
      }
    }
  }
  return out;
}

/**
 * integer[] 的文字表示（`{1,2,3}`）解析。pg 的 binary 模式在 pg-protocol 層仍會把欄位當 UTF-8 字串解碼
 * （2026-11-23 實測：解出 EF BF BD），所以取文字自己解析。
 */
export function parseIntArrayText(s: string): Int32Array {
  if (s.charCodeAt(0) !== 0x7b || s.charCodeAt(s.length - 1) !== 0x7d) throw new Error(`不是陣列字面值：${s.slice(0, 40)}`);
  if (s.length === 2) return new Int32Array(0);
  let n = 1;
  for (let i = 1; i < s.length - 1; i++) if (s.charCodeAt(i) === 0x2c) n++;
  const out = new Int32Array(n);
  let v = 0;
  let j = 0;
  let digits = 0;
  for (let i = 1; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    if (ch >= 0x30 && ch <= 0x39) {
      v = v * 10 + (ch - 0x30);
      digits++;
    } else if (ch === 0x2c || ch === 0x7d) {
      if (digits === 0) throw new Error(`陣列有空元素或 NULL：${s.slice(0, 40)}`);
      out[j++] = v;
      v = 0;
      digits = 0;
    } else {
      throw new Error(`陣列含非預期字元 ${JSON.stringify(s[i])}：${s.slice(0, 40)}`);
    }
  }
  return out;
}

export async function verifyYear(task: VerifyYearTask, shared: VerifyShared): Promise<VerifyYearResult> {
  const { year, schemas: s, topics } = task;
  const bytes = new Uint8Array(shared.bytes);
  const start = new Int32Array(shared.start);
  const len = new Int32Array(shared.len);
  const len16 = new Int32Array(shared.len16);
  const census = new Uint8Array(shared.census);
  const c = await connect(`ontology-verify-${year}`);
  try {
    const res: VerifyYearResult = {
      year, rawCharts: 0, normCharts: 0, readings: 0,
      missingRaw: findings(), missingNorm: findings(), extraKeys: findings(), incompleteReadings: findings(),
      metaMismatch: findings(), missingLineIds: findings(), reconMismatch: findings(), rawMismatch: findings(),
      verbatimChecked: 0, verbatimMismatch: findings(), tUtf16Mismatch: findings(), censusLineTotal: 0,
      occIds: new Int32Array(0), occCounts: new Int32Array(0),
    };

    // 原樣形狀：命盤欄位與 13 個主題原文的 SHA-256（在伺服器端算，不把 56 GB 原文搬出來）
    const rawHashCols = topics.map((t) => `sha256(convert_to(${t}, 'UTF8')) AS ${t}`).join(", ");
    const raw = await c.query<Record<string, unknown>>(
      `SELECT k, y, m, d, h, g, ms, t::text AS t, ${rawHashCols} FROM ${s.raw}.charts WHERE y = $1`, [year]);
    const norm = await c.query<Record<string, unknown>>(
      `SELECT k, y, m, d, h, g, ms, t::text AS t FROM ${s.norm}.charts WHERE y = $1`, [year]);
    res.rawCharts = raw.rows.length;
    res.normCharts = norm.rows.length;

    const metaOf = (r: Record<string, unknown>): string => [r.y, r.m, r.d, r.h, r.g, r.ms, r.t].join("|");
    const rawByK = new Map<string, Record<string, unknown>>();
    for (const r of raw.rows) rawByK.set(r.k as string, r);
    const normByK = new Map<string, Record<string, unknown>>();
    for (const r of norm.rows) normByK.set(r.k as string, r);

    const expected = new Set(expectedKeys(year));
    for (const k of expected) {
      if (!rawByK.has(k)) note(res.missingRaw, k);
      if (!normByK.has(k)) note(res.missingNorm, k);
    }
    for (const k of new Set([...rawByK.keys(), ...normByK.keys()])) if (!expected.has(k)) note(res.extraKeys, k);
    for (const [k, n] of normByK) {
      const r = rawByK.get(k);
      if (r && metaOf(r) !== metaOf(n)) note(res.metaMismatch, k);
    }

    // 逐字比對的樣本：每隔 verbatimEvery 盤取一盤
    const sortedKeys = [...expected].sort();
    const sampleKeys = sortedKeys.filter((_, i) => i % task.verbatimEvery === 0);
    const sampleText = new Map<string, string>();
    if (sampleKeys.length > 0) {
      const sr = await c.query<Record<string, string>>(
        `SELECT k, ${topics.join(", ")} FROM ${s.raw}.charts WHERE y = $1 AND k = ANY($2)`, [year, sampleKeys]);
      for (const row of sr.rows) for (const t of topics) sampleText.set(`${row.k}/${t}`, row[t]!);
    }

    // 正規化形狀的讀本
    const rd = await c.query<{ k: string; topic: string; line_ids: string; sha256: Buffer }>(
      `SELECT k, topic, line_ids::text AS line_ids, sha256 FROM ${s.norm}.readings WHERE y = $1`, [year]);
    res.readings = rd.rows.length;
    const occ = new Int32Array(shared.maxId + 1);
    const topicsOf = new Map<string, Set<string>>();
    let scratch = Buffer.allocUnsafe(1 << 20);
    for (const row of rd.rows) {
      const { k, topic } = row;
      const tag = `${k}/${topic}`;
      let ts = topicsOf.get(k);
      if (!ts) topicsOf.set(k, (ts = new Set()));
      ts.add(topic);
      const ids = parseIntArrayText(row.line_ids);
      let total = ids.length > 0 ? ids.length - 1 : 0;
      let total16 = total;
      let missing = false;
      for (const id of ids) {
        if (id < 0 || id > shared.maxId || len[id]! < 0) {
          missing = true;
          continue;
        }
        total += len[id]!;
        total16 += len16[id]!;
        occ[id]!++;
        res.censusLineTotal += census[id]!;
      }
      if (missing) {
        note(res.missingLineIds, tag);
        continue;
      }
      if (scratch.length < total) scratch = Buffer.allocUnsafe(total * 2);
      let p = 0;
      for (let i = 0; i < ids.length; i++) {
        if (i > 0) scratch[p++] = 0x0a;
        const id = ids[i]!;
        scratch.set(bytes.subarray(start[id]!, start[id]! + len[id]!), p);
        p += len[id]!;
      }
      const recon = scratch.subarray(0, total);
      const h = createHash("sha256").update(recon).digest();
      if (!h.equals(row.sha256)) note(res.reconMismatch, tag);
      const rr = rawByK.get(k);
      const rawHash = rr?.[topic] as Buffer | undefined;
      if (rawHash && !rawHash.equals(row.sha256)) note(res.rawMismatch, tag);
      const n = normByK.get(k);
      if (n) {
        const t = (JSON.parse(n.t as string) as Record<string, number>)[topic];
        if (t !== total16) note(res.tUtf16Mismatch, `${tag} t=${t} utf16=${total16}`);
      }
      const original = sampleText.get(tag);
      if (original !== undefined) {
        res.verbatimChecked++;
        if (!Buffer.from(original, "utf8").equals(recon)) note(res.verbatimMismatch, tag);
      }
    }
    // 每一盤都要有 13 個主題的讀本，且讀本的盤一定在盤表裡
    for (const k of new Set([...normByK.keys(), ...topicsOf.keys()])) {
      const ts = topicsOf.get(k);
      if (!normByK.has(k) || !ts || ts.size !== topics.length) note(res.incompleteReadings, `${k}（${ts?.size ?? 0} 個主題${normByK.has(k) ? "" : "，盤表沒有此盤"}）`);
    }
    // 原樣形狀有、正規化讀本沒有的讀本
    for (const k of rawByK.keys()) {
      const ts = topicsOf.get(k);
      for (const t of topics) if (!ts?.has(t)) note(res.rawMismatch, `${k}/${t}（正規化形狀缺這個讀本）`);
    }

    let nz = 0;
    for (let i = 0; i < occ.length; i++) if (occ[i] !== 0) nz++;
    res.occIds = new Int32Array(nz);
    res.occCounts = new Int32Array(nz);
    for (let i = 0, j = 0; i < occ.length; i++) {
      if (occ[i] !== 0) {
        res.occIds[j] = i;
        res.occCounts[j++] = occ[i]!;
      }
    }
    return res;
  } finally {
    await c.end();
  }
}
