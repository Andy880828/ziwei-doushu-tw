// 版面模型（P2-3e）：從全量讀本求出每個主題的「成員次序」與「空行模型」，給圖譜檔的 order／blankAfter／blankPairs。
//
// kg 的表只記「出現與否」，讀本的次序與空行不在任何一張表裡，所以這裡另外掃一次 v4_norm.readings（只讀）。
//   - 成員：內容／結構單元＝單元 id；渲染行＝-產生器 id（同一產生器的不同行是同一成員）。空行與〔词义〕不算成員：
//     〔词义〕在查詢時接在段落後面，空行由空行模型補。
//   - 次序：每份讀本取各成員第一次出現的序列，記下「相鄰的兩個成員」誰先誰後。兩種先後都出現過的對不採用；
//     其餘的邊做拓撲排序，同層（以及有環時）依平均位置、再依成員鍵決定。所有讀本的次序都一致時，
//     這個排法可以重現每一份讀本（相鄰的邊都保留了）；不一致的地方（例：三方四正各宮的星曜行依命盤落在不同的宮塊下）
//     只能取一個決定性的近似，kg-check 會回報有多少讀本的次序完全相同。
//   - 空行：相鄰兩個成員之間（〔词义〕視為透明）的空行數。前一行最常見的空行數當預設，（前, 後）最常見的值和預設不同才另外記。
// 全部是整數累加、輸出前排序，與 worker 完成的先後無關（編譯結果決定性）。
import readline from "node:readline";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { TOPICS } from "@ziwei/domain";
import { SEQ_END, SEQ_START } from "@ziwei/knowledge";
import { to as copyTo } from "pg-copy-streams";
import { connect } from "../db.ts";
import { describeError } from "../log.ts";
import { parseIntArray } from "../units/scan.ts";

const NT = TOPICS.length;
const TOPIC_IDX: ReadonlyMap<string, number> = new Map(TOPICS.map((t, i) => [t.id as string, i]));
/** 成員鍵的位移：單元 id < 2^22、產生器 id < 2^22 */
const OFF = 2 ** 22;
const SPAN = 2 ** 23;
/** 空行模型的哨兵（worker 內部用；輸出時換成 knowledge 的 SEQ_START／SEQ_END） */
const L_START = -(OFF - 1);
const L_END = -(OFF - 2);
const MAX_BLANKS = 7;

export const LINE = { member: 0, blank: 1, gloss: 2, render: 3 } as const;

export interface LayoutInit {
  kind: "kg-layout";
  norm: string;
  /** 行 id → LINE */
  lineKind: Uint8Array;
  /** 行 id → 渲染單元序（-1＝不是渲染單元） */
  renderIdx: Int32Array;
  nRender: number;
  /** （主題序 × nRender ＋ 渲染單元序）→ 產生器 id（0＝沒有） */
  genOf: Int32Array;
}

export interface LayoutPartial {
  readings: number;
  /** 依主題：[相鄰對鍵, 次數]、[成員, 位置和, 次數]、[空行鍵, 次數] 攤平 */
  adj: Float64Array[];
  pos: Float64Array[];
  blanks: Float64Array[];
  /** 讀本裡遇到沒有產生器的渲染行（必須是 0） */
  unmapped: number;
}

const pairKey = (a: number, b: number): number => (a + OFF) * SPAN + (b + OFF);
const pairOf = (k: number): [number, number] => [Math.floor(k / SPAN) - OFF, (k % SPAN) - OFF];

async function scanYear(init: LayoutInit, y: number): Promise<LayoutPartial> {
  const adj = Array.from({ length: NT }, () => new Map<number, number>());
  const posSum = Array.from({ length: NT }, () => new Map<number, number>());
  const posCnt = Array.from({ length: NT }, () => new Map<number, number>());
  const blanks = Array.from({ length: NT }, () => new Map<number, number>());
  const inc = (m: Map<number, number>, k: number, n = 1): void => {
    m.set(k, (m.get(k) ?? 0) + n);
  };
  let readings = 0, unmapped = 0;
  const ids: number[] = [];
  const seq: number[] = [];
  const first: number[] = [];
  const seen = new Set<number>();
  const db = await connect(`ontology-kg-layout-${y}`);
  try {
    const stream = db.query(copyTo(`COPY (SELECT topic, line_ids FROM ${init.norm}.readings WHERE y = ${y}) TO STDOUT`));
    for await (const row of readline.createInterface({ input: stream, crlfDelay: Infinity })) {
      const tab = row.indexOf("\t");
      const ti = TOPIC_IDX.get(row.slice(0, tab));
      if (ti === undefined) throw new Error(`未知的主題：${row.slice(0, tab)}`);
      parseIntArray(row.slice(tab + 1), ids);
      readings++;
      seq.length = 0;
      first.length = 0;
      seen.clear();
      let prev = L_START, nb = 0;
      for (const id of ids) {
        const k = init.lineKind[id]!;
        if (k === LINE.blank) {
          nb++;
          continue;
        }
        if (k === LINE.gloss) continue;
        let m = id;
        if (k === LINE.render) {
          const g = init.genOf[ti * init.nRender + init.renderIdx[id]!]!;
          if (g <= 0) {
            unmapped++;
            continue;
          }
          m = -g;
        }
        if (nb > MAX_BLANKS) throw new Error(`連續空行 ${nb} 超過模型上限 ${MAX_BLANKS}`);
        inc(blanks[ti]!, pairKey(prev, m) * 8 + nb);
        prev = m;
        nb = 0;
        seq.push(m);
        if (!seen.has(m)) {
          seen.add(m);
          first.push(m);
        }
      }
      if (nb > MAX_BLANKS) throw new Error(`連續空行 ${nb} 超過模型上限 ${MAX_BLANKS}`);
      inc(blanks[ti]!, pairKey(prev, L_END) * 8 + nb);
      for (let i = 0; i < first.length; i++) {
        inc(posSum[ti]!, first[i]!, i);
        inc(posCnt[ti]!, first[i]!);
        if (i > 0) inc(adj[ti]!, pairKey(first[i - 1]!, first[i]!));
      }
    }
  } finally {
    await db.end();
  }
  const flat2 = (m: Map<number, number>): Float64Array => {
    const out = new Float64Array(m.size * 2);
    let i = 0;
    for (const [k, v] of m) {
      out[i++] = k;
      out[i++] = v;
    }
    return out;
  };
  const pos = posSum.map((s, t) => {
    const out = new Float64Array(s.size * 3);
    let i = 0;
    for (const [m, v] of s) {
      out[i++] = m;
      out[i++] = v;
      out[i++] = posCnt[t]!.get(m)!;
    }
    return out;
  });
  return { readings, adj: adj.map(flat2), pos, blanks: blanks.map(flat2), unmapped };
}

if (!isMainThread && (workerData as Partial<LayoutInit> | null)?.kind === "kg-layout") {
  const port = parentPort!;
  const init = workerData as LayoutInit;
  port.on("message", (y: number) => {
    scanYear(init, y).then(
      (r) => port.postMessage({ ok: true, r }),
      (e: unknown) => port.postMessage({ ok: false, error: describeError(e) }),
    );
  });
}

/** 每個主題累加後的統計 */
export interface LayoutStats {
  readings: number;
  adj: Map<number, number>[];
  posSum: Map<number, number>[];
  posCnt: Map<number, number>[];
  blanks: Map<number, number>[];
}

/** 依年份平行掃描全部讀本；任何一年失敗就整體失敗。 */
export async function scanLayout(init: LayoutInit, years: readonly number[], workers: number, onYear?: (done: number) => void): Promise<LayoutStats> {
  const st: LayoutStats = {
    readings: 0,
    adj: Array.from({ length: NT }, () => new Map()),
    posSum: Array.from({ length: NT }, () => new Map()),
    posCnt: Array.from({ length: NT }, () => new Map()),
    blanks: Array.from({ length: NT }, () => new Map()),
  };
  const add = (m: Map<number, number>, k: number, v: number): void => {
    m.set(k, (m.get(k) ?? 0) + v);
  };
  const queue = [...years];
  const errors: string[] = [];
  let done = 0;
  await Promise.all(
    Array.from({ length: Math.max(1, Math.min(workers, years.length)) }, async () => {
      const w = new Worker(new URL(import.meta.url), { workerData: init });
      try {
        for (;;) {
          const y = queue.shift();
          if (y === undefined || errors.length > 0) break;
          type Msg = { ok: true; r: LayoutPartial } | { ok: false; error: string };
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
          const p = msg.r;
          if (p.unmapped > 0) {
            errors.push(`${y} 年：${p.unmapped} 個渲染行找不到產生器（render-induce 之後讀本或單元變了）`);
            break;
          }
          st.readings += p.readings;
          for (let t = 0; t < NT; t++) {
            const a = p.adj[t]!, b = p.blanks[t]!, q = p.pos[t]!;
            for (let i = 0; i < a.length; i += 2) add(st.adj[t]!, a[i]!, a[i + 1]!);
            for (let i = 0; i < b.length; i += 2) add(st.blanks[t]!, b[i]!, b[i + 1]!);
            for (let i = 0; i < q.length; i += 3) {
              add(st.posSum[t]!, q[i]!, q[i + 1]!);
              add(st.posCnt[t]!, q[i]!, q[i + 2]!);
            }
          }
          onYear?.(++done);
        }
      } finally {
        await w.terminate();
      }
    }),
  );
  if (errors.length > 0) throw new Error(`版面掃描失敗：\n${errors.join("\n")}`);
  return st;
}

// ── 純函式：由統計建次序與空行模型（有單元測試） ──

export interface OrderResult {
  order: number[];
  /** 兩種先後都出現、因而不採用的相鄰對 */
  conflicts: number;
  conflictPairs: [number, number][];
  /** 拓撲排序卡住（有環）時改依平均位置挑的次數 */
  cycleBreaks: number;
}

/**
 * 相鄰對 → 全序。adj：相鄰對鍵（pairKey）→ 次數；posSum／posCnt：成員 → 位置和、出現次數。
 * 同層依平均位置（以整數交叉相乘比較，不受浮點誤差影響）、再依成員鍵。
 */
export function buildOrder(adj: ReadonlyMap<number, number>, posSum: ReadonlyMap<number, number>, posCnt: ReadonlyMap<number, number>): OrderResult {
  const nodes = [...posCnt.keys()].sort((a, b) => a - b);
  const out = new Map<number, number[]>(nodes.map((n) => [n, []]));
  const indeg = new Map<number, number>(nodes.map((n) => [n, 0]));
  let conflicts = 0;
  const conflictPairs: [number, number][] = [];
  const keys = [...adj.keys()].sort((a, b) => a - b);
  for (const k of keys) {
    const [a, b] = pairOf(k);
    if (adj.has(pairKey(b, a))) {
      if (a < b) {
        conflicts++;
        conflictPairs.push([a, b]);
      }
      continue;
    }
    if (!out.has(a) || !out.has(b)) throw new Error(`相鄰對 ${a},${b} 的成員沒有位置統計`);
    out.get(a)!.push(b);
    indeg.set(b, indeg.get(b)! + 1);
  }
  const less = (x: number, y: number): boolean => {
    const l = posSum.get(x)! * posCnt.get(y)!, r = posSum.get(y)! * posCnt.get(x)!;
    return l < r || (l === r && x < y);
  };
  const done = new Set<number>();
  const order: number[] = [];
  let cycleBreaks = 0;
  while (order.length < nodes.length) {
    let best: number | null = null;
    for (const n of nodes) if (!done.has(n) && indeg.get(n) === 0 && (best === null || less(n, best))) best = n;
    if (best === null) {
      cycleBreaks++;
      for (const n of nodes) if (!done.has(n) && (best === null || less(n, best))) best = n;
    }
    done.add(best!);
    order.push(best!);
    for (const b of out.get(best!)!) indeg.set(b, indeg.get(b)! - 1);
  }
  return { order, conflicts, conflictPairs, cycleBreaks };
}

/** 空行統計（（前,後）對鍵 × 8 ＋ 空行數 → 次數）→ 前一行的預設空行數（只列非 0）與例外對。哨兵換成 SEQ_START／SEQ_END。 */
export function buildBlanks(blanks: ReadonlyMap<number, number>): { after: [number, number][]; pairs: [number, number, number][]; pairConflicts: number } {
  const ext = (m: number): number => (m === L_START ? SEQ_START : m === L_END ? SEQ_END : m);
  const byPair = new Map<number, Map<number, number>>();
  const byPrev = new Map<number, Map<number, number>>();
  const add = (m: Map<number, Map<number, number>>, k: number, b: number, n: number): void => {
    let x = m.get(k);
    if (!x) m.set(k, (x = new Map()));
    x.set(b, (x.get(b) ?? 0) + n);
  };
  for (const [k, n] of blanks) {
    const b = k % 8, pk = Math.floor(k / 8);
    add(byPair, pk, b, n);
    add(byPrev, pairOf(pk)[0], b, n);
  }
  // 最常見的值；同票取小的
  const mode = (x: Map<number, number>): number => [...x].sort((p, q) => q[1] - p[1] || p[0] - q[0])[0]![0];
  const prevMode = new Map<number, number>();
  for (const [p, x] of byPrev) prevMode.set(p, mode(x));
  const after = [...prevMode].filter(([, b]) => b !== 0).map(([p, b]): [number, number] => [ext(p), b]).sort((x, y) => x[0] - y[0]);
  const pairs: [number, number, number][] = [];
  let pairConflicts = 0;
  for (const [pk, x] of byPair) {
    if (x.size > 1) pairConflicts++;
    const [a, b] = pairOf(pk);
    const m = mode(x);
    if (m !== prevMode.get(a)) pairs.push([ext(a), ext(b), m]);
  }
  pairs.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  return { after, pairs, pairConflicts };
}

export const layoutKeys = { pairKey, L_START, L_END };
