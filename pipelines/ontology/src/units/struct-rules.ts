// 結構單元的出現規則（P2-3d2）：兩種，都在全量讀本上「兩個方向」精確成立。
//
// 1. 依附（anchor）：標題、引言、小標、分隔線（〔词义〕以外的 241 個結構單元）。
//    結構單元 S 出現在主題 T 的讀本 ⇔ 讀本裡出現 S 在主題 T 的某個「錨點」，而且錨點落在 S 的範圍內。
//    錨點＝S 的依附對象（kg.unit_deps）中，主題 T 的讀本裡「每次出現都在 S 的範圍內」的那些。
//    為什麼要分主題、要取錨點：同一行可以在不同主題掛在不同的標題下（例：各主題自己的「## ⚙ 主辅煞组合精细论断（X宫…）」），
//    也可以在同一主題被兩個標題共用；直接用 unit_deps 當條件，反方向的反例是 1.86 億次（2026-11-24 全量實測）。
//
// 2. 〔词义〕名詞解釋（269 個不同的行）：不是「依附對象出現就出現」，而是「首次出現的術語」：
//    每一段（連續的依附行）各行觸發一組術語（依行序、行內有固定順序），扣掉同一讀本前面已解釋過的術語，
//    取前 GLOSS_MAX_TERMS 個；不是空的就在段後接一行〔词义〕，內容由（主題, 術語序列）決定。
//    各行的觸發術語由資料求上界（見 runStructRules）。只用錨點時有 269 個〔词义〕在正方向有 486 萬次反例：
//    同一段落行在讀本前面已解釋過「解厄」時，後面的〔词义〕就少了「解厄」，換成另一行。
//
// 驗證（units verify）在另一趟全量掃描裡，只讀 kg 的規則表重算，與實際讀本逐份比對。
import readline from "node:readline";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { TOPICS } from "@ziwei/domain";
import { to as copyTo } from "pg-copy-streams";
import { connect } from "../db.ts";
import { describeError, log } from "../log.ts";
import { META, parseIntArray, scopeOf } from "./scan.ts";

const NT = TOPICS.length;
const TOPIC_IDX: ReadonlyMap<string, number> = new Map(TOPICS.map((t, i) => [t.id as string, i]));

/**
 * 一行〔词义〕最多解釋幾個術語。2026-11-24 全量實測：〔词义〕的術語數最多 5；
 * 段落觸發 6 個以上的新術語時只列前 5 個（例：1951-01-11-8-female 感情婚姻，「对冲」排第 6 被截掉）。
 * build 會斷言觀察到的最大值正好是這個數。
 */
export const GLOSS_MAX_TERMS = 5;

/** 〔词义〕行的術語：去掉「〔词义〕」後以「；」切開，「術語：解釋」的術語部分（解釋裡的「；」接在上一個術語後面）。 */
export function glossTerms(text: string): string[] {
  const s = text.trim();
  if (!s.startsWith("〔词义〕")) throw new Error(`不是〔词义〕行：${s.slice(0, 30)}`);
  const out: string[] = [];
  for (const piece of s.slice("〔词义〕".length).split("；")) {
    const m = /^([^：，。（）「」]{1,8})：/u.exec(piece);
    if (m) out.push(m[1]!);
  }
  if (out.length === 0) throw new Error(`〔词义〕行抽不到術語：${s.slice(0, 40)}`);
  return out;
}

// ── worker 共用的輸入 ──

export interface StructInit {
  kind: "struct-rules";
  norm: string;
  /** 行 id → META 代碼 */
  meta: Uint8Array;
  /** 行 id → 依附規則的結構單元序號（〔词义〕與非結構是 -1） */
  anchorIdx: Int32Array;
  na: number;
  /** 行 id → 〔词义〕序號（-1＝不是） */
  glossIdx: Int32Array;
  /** 〔词义〕序號 → 術語位元遮罩、術語序列 */
  glossMask: Int32Array;
  glossSeqOff: Int32Array;
  glossSeq: Int32Array;
  nTerms: number;
  /** 行 id → 依附對象序號（-1＝不是任何結構單元的依附對象） */
  depIdx: Int32Array;
  nd: number;
  /** pass b：行 id → 觸發術語的上界遮罩（0＝不觸發；-1＝沒有上界） */
  trig?: Int32Array;
  /** verify：每行觸發術語的順序（CSR，以行 id 為索引） */
  trigOff?: Int32Array;
  trigSeq?: Int32Array;
  /** verify：(依附對象序號×NT＋主題) → 以它為錨點的結構單元序號（CSR） */
  aOff?: Int32Array;
  aS?: Int32Array;
  /** verify：「主題:術語序列」→ 〔词义〕序號 */
  glossOf?: Map<string, number>;
}

type Pass = "a" | "b" | "verify";

/** 讀本的段落：連續的依附行，後面緊接的〔词义〕（沒有是 -1），以及段落開始前已解釋過的術語。 */
interface Run {
  lines: number[];
  /** 段落在 ids 裡的起點、終點（不含） */
  from: number;
  to: number;
  gloss: number;
  before: number;
}

function* runsOf(ids: readonly number[], init: StructInit): Generator<Run> {
  let before = 0;
  let from = -1;
  for (let p = 0; p <= ids.length; p++) {
    const id = p < ids.length ? ids[p]! : -1;
    const m = id >= 0 ? init.meta[id]! : META.blank;
    if (m === META.dep) {
      if (from < 0) from = p;
      continue;
    }
    const gi = id >= 0 ? init.glossIdx[id]! : -1;
    if (from >= 0) {
      yield { lines: ids.slice(from, p), from, to: p, gloss: gi, before };
      from = -1;
    }
    if (gi >= 0) before |= init.glossMask[gi]!;
  }
}

export interface PassAPartial {
  appear: Int32Array;
  /** [(結構序×NT＋主題)×ID_SPACE＋行 id, 次數] 攤平 */
  inScope: Float64Array;
  /** 行 id → 允許的術語遮罩（AND 合併；-1＝沒有資訊） */
  allow: Int32Array;
  readings: number;
}
export interface PassBPartial {
  /** 行 id → 觀察到的術語子序列（去重） */
  orders: [number, string[]][];
  /** 「主題:序列」→ 〔词义〕序號 */
  glossOf: [string, number[]][];
  /** 〔词义〕前面不是依附行的次數（必須是 0：模型假設〔词义〕都接在段落後） */
  glossWithoutRun: number;
  maxTerms: number;
}
export interface VerifyPartial {
  readings: number;
  /** 依附規則：反方向（錨點出現、結構沒出現）、正方向（結構出現、範圍內沒有錨點） */
  anchorFp: Int32Array;
  anchorFn: Int32Array;
  anchorSeen: Int32Array;
  glossFp: Int32Array;
  glossFn: Int32Array;
  glossSeen: Int32Array;
  /** 段落推得出術語序列，卻查不到對應的〔词义〕行 */
  glossUnknown: number;
  glossWithoutRun: number;
  examples: string[];
}

const SP = 2 ** 22;
const ALL_TERMS = (n: number): number => (n >= 31 ? -1 : (1 << n) - 1);

/** 段落的預測：依行序把各行的觸發術語（行內順序）串起來，扣掉已解釋的，取前 GLOSS_MAX_TERMS 個。 */
export function predictGloss(lines: readonly number[], before: number, order: (line: number) => ArrayLike<number>): number[] {
  const seq: number[] = [];
  let seen = before;
  for (const d of lines) {
    const o = order(d);
    for (let i = 0; i < o.length; i++) {
      const t = o[i]!;
      if ((seen >> t) & 1) continue;
      seen |= 1 << t;
      seq.push(t);
    }
  }
  return seq.slice(0, GLOSS_MAX_TERMS);
}

async function scanYear(init: StructInit, pass: Pass, y: number): Promise<PassAPartial | PassBPartial | VerifyPartial> {
  const ids: number[] = [];
  const client = await connect(`ontology-struct-${pass}-${y}`);
  const allTerms = ALL_TERMS(init.nTerms);
  let readings = 0;
  // pass a
  const appear = pass === "a" ? new Int32Array(init.nd * NT) : null;
  const inScope = new Map<number, number>();
  const allow = pass === "a" ? new Int32Array(init.meta.length).fill(-1) : null;
  // pass b
  const orders = new Map<number, Set<string>>();
  const glossOf = new Map<string, Set<number>>();
  let glossWithoutRun = 0, maxTerms = 0;
  // verify
  const v = pass === "verify" ? {
    anchorFp: new Int32Array(init.na), anchorFn: new Int32Array(init.na), anchorSeen: new Int32Array(init.na),
    glossFp: new Int32Array(init.glossMask.length), glossFn: new Int32Array(init.glossMask.length), glossSeen: new Int32Array(init.glossMask.length),
    glossUnknown: 0, examples: [] as string[],
  } : null;
  const mark = new Int32Array(init.na), pres = new Int32Array(init.na), markScope = new Int32Array(init.na);
  let ep = 0;
  const seen = new Set<number>();
  const trigOrder = (d: number): Int32Array => init.trigSeq!.subarray(init.trigOff![d]!, init.trigOff![d + 1]!);
  try {
    const stream = client.query(copyTo(`COPY (SELECT k, topic, line_ids FROM ${init.norm}.readings WHERE y = ${y}) TO STDOUT`));
    for await (const row of readline.createInterface({ input: stream, crlfDelay: Infinity })) {
      const a = row.indexOf("\t"), b = row.indexOf("\t", a + 1);
      const topic = row.slice(a + 1, b);
      const ti = TOPIC_IDX.get(topic);
      if (ti === undefined) throw new Error(`未知的主題：${topic}`);
      parseIntArray(row.slice(b + 1), ids);
      readings++;
      ep++;
      // 〔词义〕前一行必須是依附行（段落結尾）
      for (let p = 0; p < ids.length; p++) {
        if (init.glossIdx[ids[p]!]! >= 0 && (p === 0 || init.meta[ids[p - 1]!] !== META.dep)) {
          glossWithoutRun++;
          if (v && v.examples.length < 20) v.examples.push(`〔词义〕前面不是段落：${row.slice(0, a)} ${topic} 第 ${p} 行`);
        }
      }
      if (pass === "a") {
        seen.clear();
        for (const id of ids) {
          const di = init.depIdx[id]!;
          if (di >= 0 && !seen.has(-1 - di)) {
            seen.add(-1 - di);
            appear![di * NT + ti]!++;
          }
        }
        for (let p = 0; p < ids.length; p++) {
          const si = init.anchorIdx[ids[p]!]!;
          if (si < 0) continue;
          const [sc] = scopeOf(ids, init.meta, p);
          for (const q of sc) {
            const key = (si * NT + ti) * SP + ids[q]!;
            if (seen.has(key)) continue;
            seen.add(key);
            inScope.set(key, (inScope.get(key) ?? 0) + 1);
          }
        }
        for (const r of runsOf(ids, init)) {
          // 〔词义〕列滿時被截掉的術語無從得知，這種段落不拿來收緊上界
          if (r.gloss >= 0 && init.glossSeqOff[r.gloss + 1]! - init.glossSeqOff[r.gloss]! >= GLOSS_MAX_TERMS) continue;
          const ok = (r.gloss >= 0 ? init.glossMask[r.gloss]! : 0) | r.before;
          for (const d of r.lines) allow![d] = allow![d] === -1 ? ok & allTerms : allow![d]! & ok;
        }
        continue;
      }
      if (pass === "b") {
        for (const r of runsOf(ids, init)) {
          if (r.gloss < 0) continue;
          const g = init.glossSeq.subarray(init.glossSeqOff[r.gloss]!, init.glossSeqOff[r.gloss + 1]!);
          maxTerms = Math.max(maxTerms, g.length);
          const k = `${ti}:${[...g].join(",")}`;
          let gs = glossOf.get(k);
          if (!gs) glossOf.set(k, (gs = new Set()));
          gs.add(r.gloss);
          // 每個術語歸給段落中第一個觸發它的行，得到各行的術語子序列
          const per = new Map<number, number[]>();
          for (const t of g) {
            // 先找有上界、而且上界含這個術語的行；都沒有才給沒有上界的行（只出現在列滿段落裡的行，例：部分應期行）
            const d = r.lines.find((x) => init.trig![x] !== -1 && (init.trig![x]! >> t) & 1) ?? r.lines.find((x) => init.trig![x] === -1);
            if (d === undefined) continue;
            const l = per.get(d) ?? [];
            l.push(t);
            per.set(d, l);
          }
          for (const [d, seq] of per) {
            let s = orders.get(d);
            if (!s) orders.set(d, (s = new Set()));
            s.add(seq.join(","));
          }
        }
        continue;
      }
      // verify
      const vv = v!;
      const key = `${row.slice(0, a)} ${topic}`;
      for (const id of ids) {
        const di = init.depIdx[id]!;
        if (di < 0) continue;
        const k = di * NT + ti;
        for (let j = init.aOff![k]!; j < init.aOff![k + 1]!; j++) mark[init.aS![j]!] = ep;
      }
      for (let p = 0; p < ids.length; p++) {
        const si = init.anchorIdx[ids[p]!]!;
        if (si < 0) continue;
        pres[si] = ep;
        const [sc] = scopeOf(ids, init.meta, p);
        for (const q of sc) {
          const di = init.depIdx[ids[q]!]!;
          if (di < 0) continue;
          const k = di * NT + ti;
          for (let j = init.aOff![k]!; j < init.aOff![k + 1]!; j++) if (init.aS![j] === si) markScope[si] = ep;
        }
      }
      // 出現過的結構單元與被標記的才需要看
      for (let p = 0; p < ids.length; p++) {
        const si = init.anchorIdx[ids[p]!]!;
        if (si >= 0 && pres[si] === ep && markScope[si] !== ep) {
          vv.anchorFn[si]!++;
          markScope[si] = ep; // 同一讀本只算一次
          if (vv.examples.length < 20) vv.examples.push(`依附正方向：結構 #${ids[p]} 出現在 ${key}，範圍內沒有錨點`);
        }
      }
      for (const id of ids) {
        const di = init.depIdx[id]!;
        if (di < 0) continue;
        const k: number = di * NT + ti;
        for (let j: number = init.aOff![k]!; j < init.aOff![k + 1]!; j++) {
          const si: number = init.aS![j]!;
          if (pres[si] !== ep && mark[si] === ep) {
            vv.anchorFp[si]!++;
            mark[si] = -ep; // 同一讀本只算一次
            if (vv.examples.length < 20) vv.examples.push(`依附反方向：錨點 #${id} 出現在 ${key}，結構序號 ${si} 沒出現`);
          }
        }
      }
      for (let p = 0; p < ids.length; p++) {
        const si = init.anchorIdx[ids[p]!]!;
        if (si >= 0 && pres[si] === ep) {
          vv.anchorSeen[si]!++;
          pres[si] = -ep;
        }
      }
      for (const r of runsOf(ids, init)) {
        const pred = predictGloss(r.lines, r.before, trigOrder);
        let pg = -1;
        if (pred.length > 0) {
          const g = init.glossOf!.get(`${ti}:${pred.join(",")}`);
          if (g === undefined) {
            vv.glossUnknown++;
            if (vv.examples.length < 20) vv.examples.push(`〔词义〕查無對應行：${key} 第 ${r.to} 行，術語序列 ${pred.join(",")}`);
          } else pg = g;
        }
        if (r.gloss >= 0) vv.glossSeen[r.gloss]!++;
        if (pg === r.gloss) continue;
        if (pg >= 0) vv.glossFp[pg]!++;
        if (r.gloss >= 0) vv.glossFn[r.gloss]!++;
        if (vv.examples.length < 20) vv.examples.push(`〔词义〕不符：${key} 第 ${r.to} 行，預測序號 ${pg}、實際 ${r.gloss}`);
      }
    }
  } finally {
    await client.end();
  }
  if (pass === "a") {
    const flat = new Float64Array(inScope.size * 2);
    let i = 0;
    for (const [k, n] of inScope) {
      flat[i++] = k;
      flat[i++] = n;
    }
    return { appear: appear!, inScope: flat, allow: allow!, readings } satisfies PassAPartial;
  }
  if (pass === "b") {
    return { orders: [...orders].map(([d, s]) => [d, [...s]]), glossOf: [...glossOf].map(([k, s]) => [k, [...s]]), glossWithoutRun, maxTerms } satisfies PassBPartial;
  }
  return { readings, ...v!, glossWithoutRun } satisfies VerifyPartial;
}

if (!isMainThread && (workerData as Partial<StructInit> | null)?.kind === "struct-rules") {
  const port = parentPort!;
  const init = workerData as StructInit;
  port.on("message", (m: { pass: Pass; y: number }) => {
    scanYear(init, m.pass, m.y).then(
      (r) => port.postMessage({ ok: true, r }),
      (e: unknown) => port.postMessage({ ok: false, error: describeError(e) }),
    );
  });
}

const WORKER_URL = new URL(import.meta.url);

/** 依年份平行掃描；任何一年失敗就整體失敗。 */
export async function structPass<R>(init: StructInit, pass: Pass, years: readonly number[], workers: number, onResult: (r: R) => void): Promise<void> {
  const queue = [...years];
  const errors: string[] = [];
  await Promise.all(
    Array.from({ length: Math.max(1, Math.min(workers, years.length)) }, async () => {
      const w = new Worker(WORKER_URL, { workerData: init });
      try {
        for (;;) {
          const y = queue.shift();
          if (y === undefined || errors.length > 0) break;
          type Msg = { ok: true; r: R } | { ok: false; error: string };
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
            w.postMessage({ pass, y });
          });
          if (!msg.ok) {
            errors.push(`${pass} ${y} 年：${msg.error}`);
            break;
          }
          onResult(msg.r);
        }
      } finally {
        await w.terminate();
      }
    }),
  );
  if (errors.length > 0) throw new Error(`結構規則掃描失敗：\n${errors.join("\n")}`);
}

// ── 主執行緒：由單元與依附關係建 init ──

export interface StructUnit {
  id: number;
  kind: string;
  text: string;
}

export interface StructBase {
  init: StructInit;
  anchorUnits: number[];
  glossUnits: number[];
  terms: string[];
  deps: number[];
}

/** 由行的 META、結構單元與依附對象建 worker 的共用輸入（全部放 SharedArrayBuffer）。 */
export function structBase(norm: string, meta: Uint8Array, structs: readonly StructUnit[], depIds: readonly number[]): StructBase {
  const size = meta.length;
  const shared = (n: number): Int32Array => new Int32Array(new SharedArrayBuffer(Math.max(1, n) * 4));
  const sm = new Uint8Array(new SharedArrayBuffer(size));
  sm.set(meta);
  const anchorIdx = shared(size).fill(-1);
  const glossIdx = shared(size).fill(-1);
  const anchorUnits: number[] = [];
  const glossUnits: number[] = [];
  const glossTermLists: string[][] = [];
  for (const s of [...structs].sort((x, y) => x.id - y.id)) {
    if (s.kind === "glossary") {
      glossIdx[s.id] = glossUnits.length;
      glossUnits.push(s.id);
      glossTermLists.push(glossTerms(s.text));
    } else {
      anchorIdx[s.id] = anchorUnits.length;
      anchorUnits.push(s.id);
    }
  }
  const terms = [...new Set(glossTermLists.flat())].sort();
  if (terms.length > 30) throw new Error(`〔词义〕術語 ${terms.length} 個，超過位元遮罩的上限 30`);
  const ti = new Map(terms.map((t, i) => [t, i]));
  const glossMask = shared(glossUnits.length);
  const glossSeqOff = shared(glossUnits.length + 1);
  const flat: number[] = [];
  glossTermLists.forEach((l, i) => {
    glossSeqOff[i] = flat.length;
    for (const t of l) {
      glossMask[i]! |= 1 << ti.get(t)!;
      flat.push(ti.get(t)!);
    }
  });
  glossSeqOff[glossUnits.length] = flat.length;
  const glossSeq = shared(flat.length);
  glossSeq.set(flat);
  const depIdx = shared(size).fill(-1);
  const deps = [...depIds].sort((x, y) => x - y);
  deps.forEach((d, i) => (depIdx[d] = i));
  return {
    init: { kind: "struct-rules", norm, meta: sm, anchorIdx, na: anchorUnits.length, glossIdx, glossMask, glossSeqOff, glossSeq, nTerms: terms.length, depIdx, nd: deps.length },
    anchorUnits, glossUnits, terms, deps,
  };
}

export interface StructRules {
  /** [結構單元 id, 主題 id, 錨點行 id] */
  anchors: [number, string, number][];
  /** 行 id → 觸發的術語（依順序） */
  triggers: Map<number, string[]>;
  /** [〔词义〕單元 id, 主題 id, 術語序列] */
  glossLines: [number, string, string[]][];
  stats: Record<string, number>;
}

/** 合併各行的術語子序列成一個全序；有矛盾（a 在 b 前、又有 b 在 a 前）就丟錯。 */
export function mergeOrder(allowed: readonly number[], seqs: readonly (readonly number[])[], rank: (t: number) => number = (t) => t): number[] {
  const before = new Map<number, Set<number>>(allowed.map((t) => [t, new Set()]));
  for (const s of seqs) for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) before.get(s[j]!)?.add(s[i]!);
  const out: number[] = [];
  const left = new Set(allowed);
  while (left.size > 0) {
    // 沒有前置的術語中取 rank 最小的（這一行沒被觀察過相對順序的術語，用全域順序決定；驗證會抓出錯的）
    const next = [...left].sort((a, b) => rank(a) - rank(b) || a - b).find((t) => [...before.get(t)!].every((x) => !left.has(x)));
    if (next === undefined) throw new Error(`術語順序矛盾：${seqs.map((s) => s.join(",")).join(" / ")}`);
    out.push(next);
    left.delete(next);
  }
  return out;
}

/** 兩趟全量掃描，歸納結構單元的規則（純由讀本求得，不碰命盤事實）。 */
export async function runStructRules(base: StructBase, years: readonly number[], workers: number): Promise<StructRules> {
  const t0 = Date.now();
  const { init } = base;
  const nd = init.nd;
  const appear = new Float64Array(nd * NT);
  const inScope = new Map<number, number>();
  const allow = new Int32Array(init.meta.length).fill(-1);
  let readings = 0;
  await structPass<PassAPartial>(init, "a", years, workers, (p) => {
    readings += p.readings;
    for (let i = 0; i < appear.length; i++) appear[i]! += p.appear[i]!;
    for (let i = 0; i < p.inScope.length; i += 2) inScope.set(p.inScope[i]!, (inScope.get(p.inScope[i]!) ?? 0) + p.inScope[i + 1]!);
    for (let d = 0; d < allow.length; d++) {
      const x = p.allow[d]!;
      if (x !== -1) allow[d] = allow[d] === -1 ? x : allow[d]! & x;
    }
  });
  log("INFO", "units-struct", `pass a 完成：${readings} 份讀本（${((Date.now() - t0) / 1000).toFixed(0)} 秒）`);

  const anchors: [number, string, number][] = [];
  const depCount = new Float64Array(base.anchorUnits.length * NT);
  for (const [key, n] of inScope) {
    const st = Math.floor(key / SP), d = key % SP;
    const si = Math.floor(st / NT), t = st % NT;
    depCount[st]!++;
    if (n === appear[init.depIdx[d]! * NT + t]) anchors.push([base.anchorUnits[si]!, TOPICS[t]!.id, d]);
  }
  anchors.sort((x, y) => x[0] - y[0] || (x[1] < y[1] ? -1 : x[1] > y[1] ? 1 : 0) || x[2] - y[2]);

  // 觸發術語的上界；最後只留 pass b 真的觀察到由該行帶出的術語。預測錯的話 units verify 的全量比對會紅
  const trig = new Int32Array(new SharedArrayBuffer(init.meta.length * 4));
  let trigLines = 0;
  for (let d = 0; d < allow.length; d++) {
    const x = allow[d]!;
    // -1：從沒出現在沒列滿的段落（沒有上界）。pass b 照樣讓它認領術語，但排在有上界的行之後
    trig[d] = x;
    if (x !== -1 && x !== 0) trigLines++;
  }
  const t1 = Date.now();
  const orders = new Map<number, Set<string>>();
  const glossOf = new Map<string, Set<number>>();
  let glossWithoutRun = 0, maxTerms = 0;
  await structPass<PassBPartial>({ ...init, trig }, "b", years, workers, (p) => {
    glossWithoutRun += p.glossWithoutRun;
    maxTerms = Math.max(maxTerms, p.maxTerms);
    for (const [d, ss] of p.orders) {
      const s = orders.get(d) ?? new Set();
      for (const x of ss) s.add(x);
      orders.set(d, s);
    }
    for (const [k, gs] of p.glossOf) {
      const s = glossOf.get(k) ?? new Set();
      for (const g of gs) s.add(g);
      glossOf.set(k, s);
    }
  });
  log("INFO", "units-struct", `pass b 完成（${((Date.now() - t1) / 1000).toFixed(0)} 秒）`);
  if (glossWithoutRun > 0) throw new Error(`〔词义〕前面不是段落的出現 ${glossWithoutRun} 次：模型假設不成立`);
  if (maxTerms !== GLOSS_MAX_TERMS) throw new Error(`〔词义〕術語數最多是 ${maxTerms}，與 GLOSS_MAX_TERMS＝${GLOSS_MAX_TERMS} 不同：上限的口徑變了要先查`);
  const ambiguous = [...glossOf].filter(([, s]) => s.size > 1);
  if (ambiguous.length > 0) throw new Error(`（主題, 術語序列）對到不只一行〔词义〕：${ambiguous.slice(0, 5).map(([k, s]) => `${k} → ${[...s].map((g) => base.glossUnits[g]).join("/")}`).join("；")}`);

  // 全域術語順序：把所有行觀察到的子序列合成一個全序，當作各行沒觀察到相對順序時的依據。
  // 2026-11-24 實測：只用術語字典序補順序時，總覽主題有 741 次〔词义〕的術語序列查無對應行（例：大限與应期的先後）。
  const allSeqs: number[][] = [];
  for (const ss of orders.values()) for (const x of ss) allSeqs.push(x.split(",").map(Number));
  const globalOrder = mergeOrder(base.terms.map((_, i) => i), allSeqs);
  const globalRank = new Map(globalOrder.map((t, i) => [t, i]));
  const triggers = new Map<number, string[]>();
  for (let d = 0; d < trig.length; d++) {
    const x = trig[d]!;
    if (x === 0) continue;
    const seqs = [...(orders.get(d) ?? [])].map((s) => s.split(",").map(Number));
    // 只留「真的看過由這一行帶出」的術語：上界裡從沒被觀察到的術語，可能只是每次都排在列滿的〔词义〕之後。
    // 2026-11-24 實測：只用上界時，總覽主題的應期行多帶了「化禄」，〔词义〕列滿 5 個時把「大限」擠掉，741 次查無對應行。
    const observed = new Set(seqs.flat());
    const allowedTerms: number[] = [];
    for (let t = 0; t < base.terms.length; t++) if ((x >> t) & 1 && observed.has(t)) allowedTerms.push(t);
    if (allowedTerms.length === 0) continue;
    triggers.set(d, mergeOrder(allowedTerms, seqs, (t) => globalRank.get(t)!).map((t) => base.terms[t]!));
  }
  const glossLines: [number, string, string[]][] = [...glossOf].map(([k, s]) => {
    const [t, seq] = k.split(":") as [string, string];
    return [base.glossUnits[[...s][0]!]!, TOPICS[Number(t)]!.id, seq.split(",").map((x) => base.terms[Number(x)]!)];
  });
  glossLines.sort((x, y) => x[0] - y[0] || (x[1] < y[1] ? -1 : 1));
  const anchoredStructTopics = new Set(anchors.map((a) => `${a[0]}:${a[1]}`)).size;
  const structTopics = [...depCount].filter((x) => x > 0).length;
  return {
    anchors, triggers, glossLines,
    stats: {
      struct_rule_readings: readings,
      struct_anchor_rows: anchors.length,
      struct_anchor_topics: anchoredStructTopics,
      struct_topics_with_deps: structTopics,
      gloss_trigger_lines: triggers.size,
      gloss_upper_bound_lines: trigLines,
      gloss_lines_mapped: glossLines.length,
      gloss_max_terms: maxTerms,
    },
  };
}

export interface StructVerifyResult {
  readings: number;
  /** 每個結構單元：出現讀本數（〔词义〕是出現次數）、反方向反例、正方向反例 */
  perUnit: { id: number; kind: "anchor" | "gloss"; seen: number; fp: number; fn: number }[];
  glossUnknown: number;
  glossWithoutRun: number;
  examples: string[];
}

/** units verify 用：只用 kg 的規則表重算每份讀本的結構單元，與實際比對（不重用 build 的中間結果）。 */
export async function verifyStructRules(
  base: StructBase,
  rules: { anchors: readonly [number, string, number][]; triggers: ReadonlyMap<number, readonly string[]>; glossLines: readonly [number, string, readonly string[]][] },
  years: readonly number[],
  workers: number,
): Promise<StructVerifyResult> {
  const { init } = base;
  const shared = (n: number): Int32Array => new Int32Array(new SharedArrayBuffer(Math.max(1, n) * 4));
  const termIdx = new Map(base.terms.map((t, i) => [t, i]));
  const anchorOf = new Map(base.anchorUnits.map((id, i) => [id, i]));
  const glossOfUnit = new Map(base.glossUnits.map((id, i) => [id, i]));
  // 錨點：(依附序號×NT＋主題) → 結構序號
  const lists = new Map<number, number[]>();
  for (const [sid, topic, d] of rules.anchors) {
    const si = anchorOf.get(sid);
    const di = init.depIdx[d];
    const ti = TOPIC_IDX.get(topic);
    if (si === undefined || di === undefined || di < 0 || ti === undefined) throw new Error(`structure_anchors 有不合法的列：${sid}/${topic}/${d}`);
    const k = di * NT + ti;
    const l = lists.get(k) ?? [];
    l.push(si);
    lists.set(k, l);
  }
  const aOff = shared(init.nd * NT + 1);
  let tot = 0;
  for (let k = 0; k < init.nd * NT; k++) {
    aOff[k] = tot;
    tot += lists.get(k)?.length ?? 0;
  }
  aOff[init.nd * NT] = tot;
  const aS = shared(tot);
  for (const [k, l] of lists) aS.set(l, aOff[k]!);
  // 觸發術語
  const trigOff = shared(init.meta.length + 1);
  const seqs: number[] = [];
  for (let d = 0; d < init.meta.length; d++) {
    trigOff[d] = seqs.length;
    const ts = rules.triggers.get(d);
    if (ts) for (const t of ts) {
      const i = termIdx.get(t);
      if (i === undefined) throw new Error(`gloss_triggers 行 ${d} 的術語「${t}」不在任何〔词义〕行裡`);
      seqs.push(i);
    }
  }
  trigOff[init.meta.length] = seqs.length;
  const trigSeq = shared(seqs.length);
  trigSeq.set(seqs);
  const glossOf = new Map<string, number>();
  for (const [uid, topic, terms] of rules.glossLines) {
    const gi = glossOfUnit.get(uid);
    if (gi === undefined) throw new Error(`gloss_lines 的單元 ${uid} 不是〔词义〕`);
    glossOf.set(`${TOPIC_IDX.get(topic)}:${terms.map((t) => termIdx.get(t)).join(",")}`, gi);
  }
  const vinit: StructInit = { ...init, trigOff, trigSeq, aOff, aS, glossOf };
  const af = new Float64Array(init.na), an = new Float64Array(init.na), as = new Float64Array(init.na);
  const gf = new Float64Array(base.glossUnits.length), gn = new Float64Array(base.glossUnits.length), gs = new Float64Array(base.glossUnits.length);
  let readings = 0, glossUnknown = 0, glossWithoutRun = 0;
  const examples: string[] = [];
  await structPass<VerifyPartial>(vinit, "verify", years, workers, (p) => {
    readings += p.readings;
    glossUnknown += p.glossUnknown;
    glossWithoutRun += p.glossWithoutRun;
    for (let i = 0; i < init.na; i++) {
      af[i]! += p.anchorFp[i]!;
      an[i]! += p.anchorFn[i]!;
      as[i]! += p.anchorSeen[i]!;
    }
    for (let i = 0; i < gf.length; i++) {
      gf[i]! += p.glossFp[i]!;
      gn[i]! += p.glossFn[i]!;
      gs[i]! += p.glossSeen[i]!;
    }
    for (const e of p.examples) if (examples.length < 20) examples.push(e);
  });
  return {
    readings, glossUnknown, glossWithoutRun, examples,
    perUnit: [
      ...base.anchorUnits.map((id, i) => ({ id, kind: "anchor" as const, seen: as[i]!, fp: af[i]!, fn: an[i]! })),
      ...base.glossUnits.map((id, i) => ({ id, kind: "gloss" as const, seen: gs[i]!, fp: gf[i]!, fn: gn[i]! })),
    ],
  };
}
