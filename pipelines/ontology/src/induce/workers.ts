// 歸納用的 worker thread：同一支檔案在主執行緒是 pool，在 worker 裡處理三種工作。
//   scan   ：一個年份——算每盤的事實寫進共享的事實欄（Atomics.or），並掃該年讀本，收集每個（主題, 內容單元）出現的盤。
//   learn  ：一個（主題, 內容單元）——在共享事實欄上做精確 DNF 歸納（learn.ts）。
//   verify ：一個年份——逐盤重新抽事實、逐條規則求值，和實際讀本比對（verify.ts 用，不碰共享事實欄）。
// 任何一個工作失敗，整體就失敗（規則不能缺單元、驗證不能缺年份）。
import readline from "node:readline";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { TOPICS } from "@ziwei/domain";
import { FACT_NAMES, extractFacts } from "@ziwei/knowledge";
import { to as copyTo } from "pg-copy-streams";
import { connect } from "../db.ts";
import { describeError } from "../log.ts";
import { V4_AS_OF, chartOfKey } from "../derive/v4-scan.ts";
import { bitsetOf, complement, countBits } from "./bitset.ts";
import { evaluate, learn, type LearnResult } from "./learn.ts";
import { buildFactSpace, factTokens, type FactSpace } from "./space.ts";
import { parseIntArray, verifyYear, type VerifyInit, type VerifyPartial } from "./verify-year.ts";
import { renderVerifyYear, type RenderVerifyInit } from "./render-verify-year.ts";

/** 每個共享記憶體區塊放幾欄（一欄 84 KB，1024 欄約 86 MB）。 */
export const CHUNK_COLS = 1024;

export interface SharedInit {
  norm: string;
  n: number;
  words: number;
  chunks: SharedArrayBuffer[];
  /** 行 id → 內容單元序號；不是內容單元是 -1（SharedArrayBuffer 上的 Int32Array） */
  contentIdx: Int32Array;
  contentCount: number;
  /** learn 用：每個主題可用的欄（非常數），scan 階段之後才填 */
  topicCols?: Int32Array[];
  /** learn 用：留出驗證的分組（holdoutSide(k) = 0 的盤＝1，見 run.ts），見 runLearnTask */
  holdout?: Int32Array;
  verify?: VerifyInit;
  /** render-verify 用（P2-3d2b） */
  renderVerify?: RenderVerifyInit;
}

export interface ScanTask {
  kind: "scan";
  y: number;
  start: number;
  keys: string[];
}
/** 每個（主題, 內容單元）在這一年出現的盤：pair＝主題序×內容單元數＋內容序。 */
export interface ScanPartial {
  y: number;
  readings: number;
  occurrences: number;
  pairs: Int32Array;
  support: Int32Array;
  occ: Int32Array;
  /** 依 pairs 的順序串接的盤編號 */
  charts: Int32Array;
}

export interface LearnTask {
  kind: "learn";
  topic: number;
  unitId: number;
  positives: Int32Array;
  slotTokens: string[];
  topicPalace: string;
  /** 只在這些盤上歸納（渲染槽位的 switch：在「產生器出現的盤」裡分辨值）；省略＝全量 */
  universe?: Int32Array;
  /**
   * 留出驗證。沒有宇集時預設做（false 關掉）；有宇集時預設不做（switch 的宇集是產生器出現的盤），
   * true 才做（選句的自然條件：兩半各自與宇集取交集）。
   */
  holdout?: boolean;
  /** 析取項數上限（見 learn.ts 的 LearnInput.maxTerms）；省略＝MAX_TERMS */
  maxTerms?: number;
}
export interface LearnOutput {
  topic: number;
  unitId: number;
  result: LearnResult;
  /** 規則在共享事實欄上的自我核對（沒有規則時為 null） */
  check: { fp: number; fn: number } | null;
  /** 留出驗證：兩個方向各自「在一半的盤歸納、在另一半檢查」的誤差；沒有規則或某一半沒有正例時為 null */
  holdout: HoldoutResult | null;
  ms: number;
}

/** 一個方向的留出結果：訓練半邊歸納不出時 fp、fn 記為 -1。 */
export interface HoldoutSide {
  trainSupport: number;
  terms: number;
  fp: number;
  fn: number;
}
export interface HoldoutResult {
  /** 在 A 半歸納、B 半檢查 */
  aToB: HoldoutSide;
  bToA: HoldoutSide;
}

export interface VerifyTask {
  kind: "verify";
  y: number;
}

export interface RenderVerifyTask {
  kind: "render-verify";
  y: number;
}

export type Task = ScanTask | LearnTask | VerifyTask | RenderVerifyTask;

export function colViews(init: Pick<SharedInit, "chunks" | "words">, ncols: number): Int32Array[] {
  return Array.from({ length: ncols }, (_, c) => new Int32Array(init.chunks[Math.floor(c / CHUNK_COLS)]!, (c % CHUNK_COLS) * init.words * 4, init.words));
}

// ── worker 端 ──

let space: FactSpace | null = null;
let views: Int32Array[] | null = null;
let tokens: Set<string>[] | null = null;

function ensureSpace(init: SharedInit): { space: FactSpace; views: Int32Array[] } {
  if (!space) space = buildFactSpace();
  if (!views) views = colViews(init, space.colFact.length);
  return { space, views };
}

async function runScanTask(init: SharedInit, t: ScanTask): Promise<ScanPartial> {
  const { space: sp, views: v } = ensureSpace(init);
  for (let i = 0; i < t.keys.length; i++) {
    const idx = t.start + i;
    const w = idx >>> 5, bit = 1 << (idx & 31);
    const f = extractFacts(chartOfKey(t.keys[i]!), V4_AS_OF);
    for (const id of f.chart) Atomics.or(v[sp.factCol[id]!]!, w, bit);
    for (const tp of TOPICS) {
      for (const id of f.topics[tp.id]) {
        const c = sp.factCol[id]!;
        if (c >= 0) Atomics.or(v[c]!, w, bit);
      }
    }
  }
  const local = new Map(t.keys.map((k, i) => [k, i]));
  const topicIdx = new Map(TOPICS.map((x, i) => [x.id as string, i]));
  const nc = init.contentCount;
  const seen = new Int32Array(nc);
  let epoch = 0;
  const lists = new Map<number, number[]>();
  const occ = new Map<number, number>();
  const perChart = new Int32Array(t.keys.length);
  let readings = 0, occurrences = 0;
  const ids: number[] = [];
  const client = await connect(`ontology-induce-scan-${t.y}`);
  try {
    const stream = client.query(copyTo(`COPY (SELECT k, topic, line_ids FROM ${init.norm}.readings WHERE y = ${t.y}) TO STDOUT`));
    const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
    for await (const row of rl) {
      const a = row.indexOf("\t"), b = row.indexOf("\t", a + 1);
      const li = local.get(row.slice(0, a));
      if (li === undefined) throw new Error(`${t.y} 年的讀本有不在 charts 的盤鍵：${row.slice(0, a)}`);
      const ti = topicIdx.get(row.slice(a + 1, b));
      if (ti === undefined) throw new Error(`未知的主題：${row.slice(a + 1, b)}`);
      perChart[li]!++;
      readings++;
      parseIntArray(row.slice(b + 1), ids);
      epoch++;
      for (const id of ids) {
        const ci = init.contentIdx[id]!;
        if (ci < 0) continue;
        const key = ti * nc + ci;
        occurrences++;
        occ.set(key, (occ.get(key) ?? 0) + 1);
        if (seen[ci] === epoch) continue;
        seen[ci] = epoch;
        let l = lists.get(key);
        if (!l) lists.set(key, (l = []));
        l.push(t.start + li);
      }
    }
  } finally {
    await client.end();
  }
  for (let i = 0; i < perChart.length; i++) {
    if (perChart[i] !== TOPICS.length) throw new Error(`盤 ${t.keys[i]} 的讀本數是 ${perChart[i]}，應為 ${TOPICS.length}`);
  }
  const keys = [...lists.keys()].sort((x, y) => x - y);
  const total = keys.reduce((s, k) => s + lists.get(k)!.length, 0);
  const charts = new Int32Array(total);
  let o = 0;
  for (const k of keys) for (const c of lists.get(k)!) charts[o++] = c;
  return {
    y: t.y, readings, occurrences,
    pairs: Int32Array.from(keys),
    support: Int32Array.from(keys, (k) => lists.get(k)!.length),
    occ: Int32Array.from(keys, (k) => occ.get(k)!),
    charts,
  };
}

function runLearnTask(init: SharedInit, t: LearnTask): LearnOutput {
  const { space: sp, views: v } = ensureSpace(init);
  if (!tokens) tokens = Array.from(sp.colFact, (id) => factTokens(FACT_NAMES[id]!));
  const topicCols = init.topicCols![t.topic]!;
  const rank = new Uint8Array(sp.colFact.length).fill(2);
  for (let i = 0; i < topicCols.length; i++) {
    const c = topicCols[i]!;
    const tok = tokens[c]!;
    if (t.slotTokens.some((s) => tok.has(s))) rank[c] = 0;
    else if (tok.has(t.topicPalace)) rank[c] = 1;
  }
  const t0 = performance.now();
  const positives = bitsetOf(init.n, t.positives);
  const universe = t.universe ? bitsetOf(init.n, t.universe) : undefined;
  const maxTerms = t.maxTerms === undefined ? {} : { maxTerms: t.maxTerms };
  const result = learn({ n: init.n, cols: v, topicCols, rank, positives, ...(universe ? { universe } : {}), ...maxTerms });
  const ms = performance.now() - t0;
  const check = result.status === "none" ? null : evaluate({ n: init.n, cols: v, positives, ...(universe ? { universe } : {}) }, result.terms);
  let holdout: HoldoutResult | null = null;
  // 留出：沒有宇集時預設要做；有宇集時只在 holdout === true 時做（選句的自然條件），兩半各自再與宇集取交集
  const wantHoldout = universe ? t.holdout === true : t.holdout !== false;
  if (wantHoldout && (result.status === "conj" || result.status === "dnf")) {
    const ha = init.holdout!.slice();
    const hb = complement(init.holdout!, init.n);
    if (universe) {
      for (let w = 0; w < ha.length; w++) {
        ha[w]! &= universe[w]!;
        hb[w]! &= universe[w]!;
      }
    }
    const side = (train: Int32Array, test: Int32Array): HoldoutSide | null => {
      const p = positives.slice();
      for (let w = 0; w < p.length; w++) p[w]! &= train[w]!;
      const k = countBits(p);
      if (k === 0) return null;
      const r = learn({ n: init.n, cols: v, topicCols, rank, positives: p, universe: train, ...maxTerms });
      if (r.status === "none") return { trainSupport: k, terms: 0, fp: -1, fn: -1 };
      const e = evaluate({ n: init.n, cols: v, positives, universe: test }, r.terms);
      return { trainSupport: k, terms: r.terms.length, fp: e.fp, fn: e.fn };
    };
    const a = side(ha, hb), b = side(hb, ha);
    holdout = a && b ? { aToB: a, bToA: b } : null;
  }
  return { topic: t.topic, unitId: t.unitId, result, check, holdout, ms: performance.now() - t0 };
}

if (!isMainThread) {
  const port = parentPort!;
  const init = workerData as SharedInit;
  port.on("message", (task: Task | "exit") => {
    if (task === "exit") {
      port.close();
      return;
    }
    const run = async (): Promise<unknown> => {
      if (task.kind === "scan") return runScanTask(init, task);
      if (task.kind === "learn") return runLearnTask(init, task);
      if (task.kind === "render-verify") return renderVerifyYear(init.renderVerify!, init.norm, task.y);
      return verifyYear(init.verify!, init.norm, task.y);
    };
    run().then(
      (result) => port.postMessage({ ok: true, result }),
      (e: unknown) => port.postMessage({ ok: false, error: describeError(e) }),
    );
  });
}

// ── 主執行緒端：pool ──

const WORKER_URL = new URL(import.meta.url);

export type { VerifyPartial };

/**
 * 把工作分給 size 個 worker；onResult 依完成順序被呼叫（呼叫端的彙總不可依賴順序）。
 * 任何一個工作失敗就停止派工並丟錯，錯誤訊息帶工作描述與 worker 端的原始 stack。
 */
export async function runTasks<T extends Task, R>(init: SharedInit, tasks: readonly T[], size: number, describe: (t: T) => string, onResult: (t: T, r: R) => void): Promise<void> {
  const queue = [...tasks];
  const errors: string[] = [];
  const n = Math.max(1, Math.min(size, tasks.length));
  await Promise.all(
    Array.from({ length: n }, async () => {
      const w = new Worker(WORKER_URL, { workerData: init });
      try {
        for (;;) {
          const task = queue.shift();
          if (task === undefined || errors.length > 0) break;
          type Msg = { ok: true; result: R } | { ok: false; error: string };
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
            w.postMessage(task);
          });
          if (!msg.ok) {
            errors.push(`${describe(task)}：${msg.error}`);
            break;
          }
          onResult(task, msg.result);
        }
      } finally {
        await w.terminate();
      }
    }),
  );
  if (errors.length > 0) throw new Error(`worker 工作失敗：\n${errors.join("\n")}`);
}
