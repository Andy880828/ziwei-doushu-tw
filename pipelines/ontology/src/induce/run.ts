// `induce`：在全量 674,976 盤上，為每個（內容單元, 主題）歸納精確的 DNF 條件，整表重建 kg.rules。
//
// 流程：
//   1. 讀 kg 的內容單元、v4_norm.charts 的全部盤鍵（依 k 排序，盤編號＝位置）。
//   2. scan（worker，逐年）：算每盤事實寫進共享事實欄；掃該年讀本，收集每個（主題, 內容單元）出現的盤。
//      斷言：讀本數＝盤數×13；內容單元出現次數合計＝kg.units 的 occurrences 合計（一筆都沒漏）。
//   3. learn（worker，逐對）：精確 DNF（learn.ts），完成後在同一份事實欄上自我核對誤判、漏判。
//   4. 寫 kg.rules（含歸納不出的列與分類、與行內星宮無關的事實）與 kg.induce_stats。
// 不抽樣：記憶體只花在「每個事實一欄全量位元」（約 2.4 GB，共享給所有 worker）。
import { createHash } from "node:crypto";
import { TOPICS, type PalaceId } from "@ziwei/domain";
import { FACT_NAMES } from "@ziwei/knowledge";
import { connect } from "../db.ts";
import { copyText, COPY_NULL, startCopy } from "../copy.ts";
import { describeError, log } from "../log.ts";
import { KG } from "../units/schema.ts";
import { countBits, wordsFor } from "./bitset.ts";
import { classifyFailure } from "./failures.ts";
import { MAX_TERMS, isNegLit, litCol, type LearnResult } from "./learn.ts";
import { rulesDdl } from "./schema.ts";
import { buildFactSpace, lineSlots, literalName, parseLiteral, relationOf, type FactSpace } from "./space.ts";
import { CHUNK_COLS, colViews, runTasks, type HoldoutSide, type LearnOutput, type LearnTask, type ScanPartial, type ScanTask, type SharedInit } from "./workers.ts";

const MOD = "induce";

export interface InduceOptions {
  norm: string;
  workers: number;
}

export interface ContentUnit {
  id: number;
  text: string;
}

/** 全量的盤與內容單元（induce、verify 共用的讀取）。 */
export interface Corpus {
  keys: string[];
  years: { y: number; start: number; count: number }[];
  units: ContentUnit[];
  contentIdx: Int32Array;
  contentOccurrences: number;
}

export async function readCorpus(norm: string): Promise<Corpus> {
  const db = await connect("ontology-induce-corpus");
  try {
    const u = await db.query<{ id: number; text_s: string }>(`SELECT id, text_s FROM ${KG}.units WHERE klass = 'content' ORDER BY id`);
    const mx = await db.query<{ m: number; occ: string }>(`SELECT max(id)::int AS m, (SELECT sum(occurrences) FROM ${KG}.units WHERE klass = 'content')::text AS occ FROM ${KG}.units`);
    const ch = await db.query<{ k: string; y: number }>(`SELECT k, y FROM ${norm}.charts ORDER BY k`);
    const units = u.rows.map((r) => ({ id: r.id, text: r.text_s }));
    if (units.length === 0) throw new Error(`${KG}.units 沒有內容單元：先跑 units:build`);
    const sab = new SharedArrayBuffer((mx.rows[0]!.m + 1) * 4);
    const contentIdx = new Int32Array(sab).fill(-1);
    units.forEach((x, i) => (contentIdx[x.id] = i));
    const keys = ch.rows.map((r) => r.k);
    const years: Corpus["years"] = [];
    for (let i = 0; i < ch.rows.length; i++) {
      if (i > 0 && !(keys[i - 1]! < keys[i]!)) throw new Error(`盤鍵排序與 JS 字串序不一致：${keys[i - 1]} / ${keys[i]}`);
      const y = ch.rows[i]!.y;
      const last = years[years.length - 1];
      if (last && last.y === y) last.count++;
      else {
        if (last && last.y > y) throw new Error(`同一年份的盤鍵不連續：${y}`);
        years.push({ y, start: i, count: 1 });
      }
    }
    return { keys, years, units, contentIdx, contentOccurrences: Number(mx.rows[0]!.occ) };
  } finally {
    await db.end();
  }
}

/**
 * 留出分組（0 或 1）：盤鍵的「出生日期」部分（YYYY-MM-DD）做 FNV-1a 32 位元雜湊取最低位。與命盤內容無關、可重現。
 * 只雜湊日期：同一天的 24 張盤（12 時辰 × 男女）分在同一半。男女兩張盤除了性別幾乎相同，分在兩半會讓湊出來的規則也「留出成功」。
 */
export function holdoutSide(k: string): 0 | 1 {
  let h = 0x811c9dc5;
  const date = k.slice(0, 10);
  for (let i = 0; i < date.length; i++) h = Math.imul(h ^ date.charCodeAt(i), 0x01000193);
  return ((h >>> 0) & 1) as 0 | 1;
}

export interface Labels {
  /** pair（主題序×內容單元數＋內容序）→ 出現的盤（各年份的片段） */
  parts: Map<number, Int32Array[]>;
  support: Map<number, number>;
  occ: Map<number, number>;
  readings: number;
  occurrences: number;
}

export function allocShared(n: number, ncols: number): { words: number; chunks: SharedArrayBuffer[] } {
  const words = wordsFor(n);
  const chunks: SharedArrayBuffer[] = [];
  for (let c = 0; c < ncols; c += CHUNK_COLS) chunks.push(new SharedArrayBuffer(Math.min(CHUNK_COLS, ncols - c) * words * 4));
  return { words, chunks };
}

/** 每個主題可用、且在全量上不是常數的欄（全 0 或全 1 的欄不可能有鑑別力）。 */
export function topicColumns(space: FactSpace, views: Int32Array[], n: number): { topicCols: Int32Array[]; constant: number } {
  const ok = new Uint8Array(views.length);
  let constant = 0;
  for (let c = 0; c < views.length; c++) {
    const k = countBits(views[c]!);
    if (k > 0 && k < n) ok[c] = 1;
    else constant++;
  }
  const topicCols = TOPICS.map((_, ti) => {
    const out: number[] = [];
    for (let c = 0; c < views.length; c++) if (ok[c] && (space.colTopic[c] === -1 || space.colTopic[c] === ti)) out.push(c);
    return Int32Array.from(out);
  });
  return { topicCols, constant };
}

const pgTextArray = (xs: readonly string[]): string => `{${xs.map((x) => `"${x.replace(/["\\]/g, "\\$&")}"`).join(",")}}`;

export async function runInduce(opt: InduceOptions): Promise<number> {
  const t0 = Date.now();
  const corpus = await readCorpus(opt.norm);
  const n = corpus.keys.length;
  const nc = corpus.units.length;
  const space = buildFactSpace();
  const ncols = space.colFact.length;
  log("INFO", MOD, `盤 ${n}、內容單元 ${nc}、事實欄 ${ncols}（字典 ${FACT_NAMES.length}，扣掉單宮主題角色）`);
  const { words, chunks } = allocShared(n, ncols);
  const init: SharedInit = { norm: opt.norm, n, words, chunks, contentIdx: corpus.contentIdx, contentCount: nc };

  // ── scan ──
  const labels: Labels = { parts: new Map(), support: new Map(), occ: new Map(), readings: 0, occurrences: 0 };
  const scanTasks: ScanTask[] = corpus.years.map((y) => ({ kind: "scan", y: y.y, start: y.start, keys: corpus.keys.slice(y.start, y.start + y.count) }));
  let doneYears = 0;
  await runTasks<ScanTask, ScanPartial>(init, scanTasks, opt.workers, (t) => `scan ${t.y} 年`, (_t, p) => {
    labels.readings += p.readings;
    labels.occurrences += p.occurrences;
    let o = 0;
    for (let i = 0; i < p.pairs.length; i++) {
      const key = p.pairs[i]!, s = p.support[i]!;
      let l = labels.parts.get(key);
      if (!l) labels.parts.set(key, (l = []));
      l.push(p.charts.subarray(o, o + s));
      o += s;
      labels.support.set(key, (labels.support.get(key) ?? 0) + s);
      labels.occ.set(key, (labels.occ.get(key) ?? 0) + p.occ[i]!);
    }
    if (++doneYears % 10 === 0) log("INFO", MOD, `scan ${doneYears}/${scanTasks.length} 年`);
  });
  const tScan = Date.now();
  if (labels.readings !== n * TOPICS.length) throw new Error(`讀本數 ${labels.readings} ≠ 盤數×13＝${n * TOPICS.length}`);
  if (labels.occurrences !== corpus.contentOccurrences) throw new Error(`內容單元出現次數 ${labels.occurrences} ≠ kg.units 合計 ${corpus.contentOccurrences}`);
  log("INFO", MOD, `scan 完成（${((tScan - t0) / 1000).toFixed(0)} 秒）：讀本 ${labels.readings}、內容出現 ${labels.occurrences}、（主題, 內容單元）${labels.parts.size} 對`);

  const views = colViews(init, ncols);
  const { topicCols, constant } = topicColumns(space, views, n);
  log("INFO", MOD, `常數欄 ${constant}；各主題可用欄 ${topicCols.map((x) => x.length).join("/")}`);

  // ── learn ──
  const slotsOf = corpus.units.map((u) => lineSlots(u.text));
  const keys = [...labels.parts.keys()].sort((a, b) => a - b);
  const learnTasks: LearnTask[] = keys.map((key) => {
    const ti = Math.floor(key / nc), ci = key % nc;
    const parts = labels.parts.get(key)!;
    const positives = new Int32Array(labels.support.get(key)!);
    let o = 0;
    for (const p of parts) {
      positives.set(p, o);
      o += p.length;
    }
    const sl = slotsOf[ci]!;
    return { kind: "learn", topic: ti, unitId: corpus.units[ci]!.id, positives, slotTokens: [...sl.stars, ...sl.palaces, ...sl.branches], topicPalace: TOPICS[ti]!.palace };
  });
  // 大的先派，平衡負載；結果以 key 存回，與完成順序無關
  const order = [...learnTasks].sort((a, b) => b.positives.length - a.positives.length || a.unitId - b.unitId || a.topic - b.topic);
  labels.parts.clear();
  const results = new Map<string, LearnOutput>();
  let done = 0;
  // 留出分組：出生日期的雜湊奇偶（holdoutSide）。不用年份奇偶：年份奇偶＝年干陰陽，會和年干、四化、祿存羊陀的位置完全相關，
  // 實測（第二次全量）會把「紫微＋火星＋陀羅同宮」這類說得出意義的合取誤判成湊出來的
  const holdout = new Int32Array(new SharedArrayBuffer(words * 4));
  corpus.keys.forEach((k, i) => {
    if (holdoutSide(k) === 0) holdout[i >>> 5]! |= 1 << (i & 31);
  });
  const learnInit: SharedInit = { ...init, topicCols, holdout };
  await runTasks<LearnTask, LearnOutput>(learnInit, order, opt.workers, (t) => `learn 單元 ${t.unitId} 主題 ${TOPICS[t.topic]!.id}`, (t, r) => {
    results.set(`${t.unitId}:${t.topic}`, r);
    if (++done % 2000 === 0) log("INFO", MOD, `learn ${done}/${order.length}`);
  });
  const tLearn = Date.now();
  log("INFO", MOD, `learn 完成（${((tLearn - tScan) / 1000).toFixed(0)} 秒）`);

  // ── 寫表 ──
  const unitById = new Map(corpus.units.map((u, i) => [u.id, i]));
  const counts = { always: 0, conj: 0, dnf: 0, none: 0, slot: 0, all: 0, suspicious: 0, selfCheckBad: 0, unstable: 0, holdoutOneSide: 0, holdoutNa: 0, withNegation: 0, negationRound: 0 };
  const rowsDigest = createHash("sha256");
  const db = await connect("ontology-induce-write");
  try {
    await db.query("BEGIN");
    await db.query(rulesDdl());
    const w = startCopy(db, `COPY ${KG}.rules (unit_id, topic, status, tier, dnf, terms, atoms, support, occurrences, induce_fp, induce_fn, unrelated_facts, holdout, fail_class, fail_reason, fail_detail) FROM STDIN`);
    try {
      for (const t of learnTasks) {
        const r = results.get(`${t.unitId}:${t.topic}`)!;
        const ci = unitById.get(t.unitId)!;
        const key = t.topic * nc + ci;
        const res: LearnResult = r.result;
        const topic = TOPICS[t.topic]!;
        const base = [String(t.unitId), topic.id];
        const sup = [String(t.positives.length), String(labels.occ.get(key)!)];
        const holdoutText = r.holdout ? copyText(JSON.stringify(r.holdout)) : COPY_NULL;
        let fields: string[];
        const fail = (reason: string, extra: Record<string, unknown>): string[] => {
          counts.none++;
          const fc = classifyFailure(corpus.units[ci]!.text);
          return [...base, "none", COPY_NULL, COPY_NULL, "0", "0", ...sup, COPY_NULL, COPY_NULL, "{}", holdoutText, fc.cls, reason, copyText(JSON.stringify({ why: fc.why, ...extra }))];
        };
        if (res.status === "none") {
          fields = res.reason === "conflict"
            ? fail("conflict", { seed: corpus.keys[res.seed], negative: corpus.keys[res.negative], termsSoFar: res.termsSoFar })
            : fail("too_many_terms", { termsSoFar: res.termsSoFar, uncovered: res.uncovered, maxTerms: MAX_TERMS });
        } else {
          if (!r.check || r.check.fp !== 0 || r.check.fn !== 0) counts.selfCheckBad++;
          const names = res.terms.map((term) => term.map((l) => literalName(FACT_NAMES[space.colFact[litCol(l)]!]!, isNegLit(l))));
          const h = r.holdout;
          const bad = (x: HoldoutSide): boolean => x.fp !== 0 || x.fn !== 0;
          if (h && bad(h.aToB) && bad(h.bToA)) {
            // 全量精確，但兩個方向的留出都對不上：規則是「湊出來的」，不是說得出意義的條件
            counts.unstable++;
            fields = fail("unstable", { fullRule: names });
          } else {
            if (!h && res.status !== "always") counts.holdoutNa++;
            else if (h && (bad(h.aToB) || bad(h.bToA))) counts.holdoutOneSide++;
            counts[res.status]++;
            counts[res.tier]++;
            if (names.some((t) => t.some((x) => parseLiteral(x).negated))) counts.withNegation++;
            if (res.negated) counts.negationRound++;
            const unrelated = [...new Set(names.flat().filter((nm) => relationOf(nm, slotsOf[ci]!, topic.palace as PalaceId) === "unrelated"))].sort();
            if (unrelated.length > 0) counts.suspicious++;
            const atoms = names.reduce((s2, x) => s2 + x.length, 0);
            fields = [...base, res.status, res.tier, copyText(JSON.stringify(names)), String(names.length), String(atoms), ...sup, String(r.check?.fp ?? -1), String(r.check?.fn ?? -1), copyText(pgTextArray(unrelated)), holdoutText, COPY_NULL, COPY_NULL, COPY_NULL];
          }
        }
        const line = fields.join("\t");
        rowsDigest.update(`${line}\n`);
        await w.write(line);
      }
      await w.end();
    } catch (e) {
      await w.abort();
      throw e;
    }
    if (counts.selfCheckBad > 0) throw new Error(`有 ${counts.selfCheckBad} 條規則自我核對不為 0（演算法錯誤），不寫入`);
    const stats: [string, number, string][] = [
      ["charts", n, "盤數（v4_norm.charts）"],
      ["readings", labels.readings, "讀本數＝盤數×13"],
      ["content_units", nc, "內容單元數"],
      ["content_occurrences", labels.occurrences, "內容單元在全量讀本的出現次數（含重複）；等於 kg.units 的合計"],
      ["pairs", learnTasks.length, "（內容單元, 主題）對數＝kg.rules 列數"],
      ["fact_columns", ncols, "事實欄數（字典扣掉單宮主題角色）"],
      ["constant_columns", constant, "全量上恆真或恆假的欄（不當候選）"],
      ["status_always", counts.always, ""], ["status_conj", counts.conj, ""], ["status_dnf", counts.dnf, ""], ["status_none", counts.none, ""],
      ["tier_slot", counts.slot, "只用槽位引導事實（行內星宮＋主題宮位）就找到的規則（不含 always）"],
      ["tier_all", counts.all, "要用到全部事實的規則"],
      ["unstable", counts.unstable, "全量精確、但兩個方向的留出驗證都有誤差而降為 none 的（單元, 主題）"],
      ["holdout_one_side", counts.holdoutOneSide, "保留為規則、但其中一個方向的留出有誤差的"],
      ["holdout_na", counts.holdoutNa, "保留為規則、但其中一半沒有正例而無法留出驗證的"],
      ["rules_with_unrelated_facts", counts.suspicious, "含與行內星宮、主題宮位都無關的事實的規則"],
      ["max_terms", MAX_TERMS, "析取項數上限"],
      ["rules_with_negation", counts.withNegation, "含否定事實（!事實名稱）的規則（不含降為 none 的）"],
      ["rules_from_negation_round", counts.negationRound, "在允許否定的那一輪找到、而且比只用正向事實好（項數較少或原本歸納不出）的規則"],
    ];
    for (const [k2, v, note] of stats) await db.query(`INSERT INTO ${KG}.induce_stats (key, value, note) VALUES ($1, $2, $3)`, [k2, v, note]);
    await db.query("COMMIT");
  } catch (e) {
    await db.query("ROLLBACK").catch((re: unknown) => log("ERROR", MOD, `ROLLBACK 失敗：${describeError(re)}`));
    throw e;
  } finally {
    await db.end();
  }
  const slow = [...results.values()].sort((a, b) => b.ms - a.ms).slice(0, 5).map((r) => `${r.unitId}/${TOPICS[r.topic]!.id} ${(r.ms / 1000).toFixed(1)}s`);
  log("INFO", MOD, `寫入 kg.rules ${learnTasks.length} 列：always ${counts.always}、conj ${counts.conj}、dnf ${counts.dnf}、none ${counts.none}（其中留出不穩 ${counts.unstable}）；單邊留出有誤差 ${counts.holdoutOneSide}、無法留出 ${counts.holdoutNa}；slot ${counts.slot}、all ${counts.all}；含無關事實 ${counts.suspicious}；含否定 ${counts.withNegation}（否定輪採用 ${counts.negationRound}）`);
  log("INFO", MOD, `最慢的 5 對：${slow.join("、")}`);
  log("INFO", MOD, `列內容摘要 sha256 ${rowsDigest.digest("hex")}（重跑應相同）`);
  log("INFO", MOD, `總耗時 ${((Date.now() - t0) / 1000).toFixed(0)} 秒（scan ${((tScan - t0) / 1000).toFixed(0)}、learn ${((tLearn - tScan) / 1000).toFixed(0)}、寫入 ${((Date.now() - tLearn) / 1000).toFixed(0)}）`);
  return 0;
}

