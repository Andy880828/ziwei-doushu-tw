// 驗證子命令的一個年份（在 worker 裡跑）。刻意不重用歸納時的共享事實欄：
// 逐盤重新排盤、用 @ziwei/knowledge 的 extractFacts 重抽事實，規則以事實名稱經 factId 換成 id 後逐條求值，
// 再和 v4 讀本實際出現的內容單元比對。抽取或規則有任何一邊不對，這裡都會看到。
import readline from "node:readline";
import { TOPICS } from "@ziwei/domain";
import { FACT_COUNT, extractFacts, type ChartFacts } from "@ziwei/knowledge";
import { to as copyTo } from "pg-copy-streams";
import { connect } from "../db.ts";
import { V4_AS_OF, chartOfKey } from "../derive/v4-scan.ts";

/**
 * 解析 COPY 輸出的 integer[] 字面值 `{1,2,3}`。與 units/scan.ts 的同名函式相同；不 import 它，
 * 是因為那支檔案在 worker 裡載入時會掛上自己的 message handler，和這裡的 worker 搶訊息。
 */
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

/** 編譯好的規則（主執行緒從 kg.rules 讀出、換成事實 id 後傳進 worker）。 */
export interface VerifyInit {
  rows: number;
  contentCount: number;
  /** 行 id → 內容單元序號；-1＝不是內容單元 */
  contentIdx: Int32Array;
  /** (主題序×內容單元數＋內容序) → 規則列；-1＝kg.rules 沒有這一列 */
  rowOfPair: Int32Array;
  /** 每個主題「有規則」的列 */
  ruledRows: Int32Array[];
  /** 列 → 該列在 termStart 的起點；項數＝termOff[r+1]-termOff[r]（沒有規則的列項數 0） */
  termOff: Int32Array;
  /** 項 → 在 atoms 的起點；長度＝項數＋1 */
  atomOff: Int32Array;
  /** 事實 id；否定文字存成 ~id（負數）：該事實不成立才算真 */
  atoms: Int32Array;
  /** 列 → 內容序（反查出現與否） */
  rowContent: Int32Array;
}

export interface VerifyPartial {
  y: number;
  charts: number;
  readings: number;
  fp: Int32Array;
  fn: Int32Array;
  support: Int32Array;
  occ: Int32Array;
  /** 讀本裡出現、但 kg.rules 沒有對應列的（主題, 內容單元）次數與第一個例子 */
  missingRows: number;
  missingExample: string | null;
}

export async function verifyYear(init: VerifyInit, norm: string, y: number): Promise<VerifyPartial> {
  const R = init.rows, nc = init.contentCount;
  const fp = new Int32Array(R), fn = new Int32Array(R), support = new Int32Array(R), occ = new Int32Array(R);
  const stamp = new Int32Array(FACT_COUNT);
  let epoch = 0;
  const seen = new Int32Array(nc);
  let seenEpoch = 0;
  const topicIdx = new Map(TOPICS.map((t, i) => [t.id as string, i]));
  let facts: ChartFacts | null = null;
  let curKey = "";
  let charts = 0, readings = 0, missingRows = 0;
  let missingExample: string | null = null;
  const ids: number[] = [];
  const client = await connect(`ontology-induce-verify-${y}`);
  try {
    const stream = client.query(copyTo(`COPY (SELECT k, topic, line_ids FROM ${norm}.readings WHERE y = ${y} ORDER BY k, topic) TO STDOUT`));
    const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
    for await (const row of rl) {
      const a = row.indexOf("\t"), b = row.indexOf("\t", a + 1);
      const k = row.slice(0, a);
      if (k !== curKey) {
        curKey = k;
        facts = extractFacts(chartOfKey(k), V4_AS_OF);
        charts++;
      }
      const topic = row.slice(a + 1, b);
      const ti = topicIdx.get(topic);
      if (ti === undefined) throw new Error(`未知的主題：${topic}`);
      readings++;
      // 這一份讀本的事實＝全盤事實＋該主題的事實
      if (++epoch === 0x7fffffff) {
        stamp.fill(0);
        epoch = 1;
      }
      for (const id of facts!.chart) stamp[id] = epoch;
      for (const id of facts!.topics[TOPICS[ti]!.id]) stamp[id] = epoch;
      // 實際出現的內容單元
      seenEpoch++;
      parseIntArray(row.slice(b + 1), ids);
      for (const id of ids) {
        const ci = init.contentIdx[id]!;
        if (ci < 0) continue;
        const r = init.rowOfPair[ti * nc + ci]!;
        if (r < 0) {
          missingRows++;
          missingExample ??= `${k} ${topic} 行 ${id}`;
          continue;
        }
        occ[r]!++;
        if (seen[ci] === seenEpoch) continue;
        seen[ci] = seenEpoch;
        support[r]!++;
      }
      // 逐條規則求值
      const rows = init.ruledRows[ti]!;
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i]!;
        let pred = false;
        for (let t = init.termOff[r]!; t < init.termOff[r + 1]! && !pred; t++) {
          let ok = true;
          for (let j = init.atomOff[t]!; j < init.atomOff[t + 1]!; j++) {
            const a = init.atoms[j]!;
            if ((stamp[a < 0 ? ~a : a] === epoch) === (a < 0)) {
              ok = false;
              break;
            }
          }
          pred = ok;
        }
        const actual = seen[init.rowContent[r]!] === seenEpoch;
        if (pred && !actual) fp[r]!++;
        else if (!pred && actual) fn[r]!++;
      }
    }
  } finally {
    await client.end();
  }
  return { y, charts, readings, fp, fn, support, occ, missingRows, missingExample };
}
