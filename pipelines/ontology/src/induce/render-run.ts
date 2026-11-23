// `render-induce`（P2-3d2b）：為每個渲染家族、每個主題建出產生器，整表重建 kg.render_generators。
//
// 流程：
//   1. 讀 kg 的全部渲染單元，拆成家族＋槽位值（render-common.ts 的 decompose，並斷言還原等於原行）。
//   2. scan（與 induce 共用 worker）：全量事實欄＋每個（主題, 渲染單元）出現的盤。
//   3. 分組：（家族, 主題）。同一讀本有兩行以上的，依純量槽位值拆開；還拆不開就依整組槽位值（含串列）拆；
//      拆完仍有兩行以上就記為失敗。
//   4. 每個產生器：
//      - 出現條件：正例＝出現的盤，在全量上歸納精確 DNF（learn.ts，含留出驗證）。歸納不出、但槽位都做得出來的，
//        記為 status = 'select'，交給 select-induce 以「清單次序＋上限＋自然條件」決定（P2-3d2c）。
//      - 純量槽位：只有一個值＝const；多個值＝switch，每個值在「產生器出現的盤」上各歸納一個 DNF（恰好分辨該值）。
//      - 串列槽位（{STARS}）：在抽樣的盤上試算法目錄（宮位 × 取星方式 × 第幾顆），第一個全對的就用；
//        都不對才退成 switch（值不超過 MAX_SWITCH_VALUES 個），再不行就記為失敗。抽樣只用來選算法，正確性由 render-verify 全量驗。
//   5. 寫表。
import { createHash } from "node:crypto";
import { BRANCHES, PALACES, SIHUA, STAR_IDS, TOPICS, type StarId, type TopicId } from "@ziwei/domain";
import {
  FACT_NAMES, FactBits, SINGLE_ROLES, extractFacts, prepareSlot, renderRun,
  type ChartFacts, type PickExpr, type RefExpr, type RunExpr, type SlotExpr,
} from "@ziwei/knowledge";
import { copyText, COPY_NULL, startCopy } from "../copy.ts";
import { connect } from "../db.ts";
import { V4_AS_OF, chartOfKey } from "../derive/v4-scan.ts";
import { describeError, log } from "../log.ts";
import { KG } from "../units/schema.ts";
import { isNegLit, litCol, type LearnResult } from "./learn.ts";
import { decompose, joinParts, renderDdl, renderValues, type Decomposed } from "./render-common.ts";
import { allocShared, holdoutSide, readCorpus, topicColumns } from "./run.ts";
import { buildFactSpace, lineSlots, literalName } from "./space.ts";
import { colViews, runTasks, type LearnOutput, type LearnTask, type ScanPartial, type ScanTask, type SharedInit } from "./workers.ts";

const MOD = "render-induce";
/** switch 的值數上限：超過就不是「由事實選一個值」，而是在背整張表，記為失敗 */
export const MAX_SWITCH_VALUES = 64;
/** 選串列算法用的抽樣盤數（每個產生器） */
const RUN_SAMPLES = 160;

interface RenderUnit {
  id: number;
  dec: Decomposed;
  fam: number;
}

interface Gen {
  id: number;
  fam: number;
  topic: number;
  splitKey: string;
  units: number[];
  /** 出現的盤（遞增） */
  charts: Int32Array;
  occ: number;
  fail?: { reason: string; detail: Record<string, unknown> };
  slots: (SlotExpr | { kind: "pending"; values: string[]; tasks: number[] })[];
  detail: Record<string, unknown>;
  presenceTask?: number;
  /** 出現條件歸納不出、但槽位都有算法：status = 'select'，出現與否由選句模型決定 */
  select?: boolean;
}

// ── 串列算法目錄 ──

const ROLE_REFS: RefExpr[] = SINGLE_ROLES.map((r) => ({ role: r.id }));
const ABS_REFS: RefExpr[] = PALACES.map((p) => ({ palace: p.id }));
const WHERE_REFS: RefExpr[] = ["shen", "cur", "shamax", ...SIHUA.map((h) => `hua.${h.id}`), ...BRANCHES.map((b) => `branch.${b.id}`)].map((w) => ({ where: w }));
const REF_LISTS: RefExpr[][] = [...ROLE_REFS.map((r) => [r]), [{ role: "triA" }, { role: "triB" }], [{ role: "self" }, { role: "triA" }, { role: "triB" }, { role: "opp" }], ...ABS_REFS.map((r) => [r]), ...WHERE_REFS.map((r) => [r])];

const STAR_NAME = renderValues().star;

/** ctx＝這個產生器其他槽位與固定文字裡提到的星（例「天马落空」的天马）：可當「該星所在的宮」（where star.<星>） */
function runCandidates(values: readonly string[], ctx: ReadonlySet<StarId>): RunExpr[] {
  const hua = values.some((v) => /化[禄权科忌]/u.test(v));
  const marks: RunExpr["mark"][] = [];
  if (values.some((v) => /（(?:庙旺|落陷)）/u.test(v))) marks.push({ by: "tone", open: "（", close: "）" });
  if (values.some((v) => /\[[^\]]\]/u.test(v))) marks.push({ by: "level", open: "[", close: "]" });
  if (values.some((v) => /（[庙旺得利平不陷闲]）/u.test(v))) marks.push({ by: "level", open: "（", close: "）" });
  if (marks.length === 0) marks.push(null);
  const sep = values.map((v) => /[、，,/／+＋]/u.exec(v)?.[0]).find((x) => x !== undefined) ?? "、";
  const named = new Set<StarId>();
  for (const v of values) for (const s of STAR_IDS) if (v.includes(STAR_NAME[s])) named.add(s);
  const picks: PickExpr[] = ["major", "eff", "minor", "hua", "majorHua", "kill", ...SIHUA.map((h) => ({ huaOf: h.id })), ...[...named].map((s) => ({ star: s }))];
  // 值裡出現過的星當成一個集合（P2-3d2c：「天马落空」的空亡星＝地空、地劫、旬空、截空裡同宮的那幾顆）
  if (named.size >= 2) picks.push({ set: [...named].sort() });
  const refLists = [...REF_LISTS, ...[...ctx].filter((s) => !named.has(s)).sort().map((s): RefExpr[] => [{ where: `star.${s}` }])];
  const out: RunExpr[] = [];
  for (const refs of refLists) for (const pick of picks) for (const index of [undefined, 0, 1]) for (const mark of marks) {
    out.push({ refs, pick, hua, mark, sep, ...(index === undefined ? {} : { index }) });
  }
  return out;
}

const runLog = (g: Gen, key: string): unknown[] => ((g.detail[key] ??= []) as unknown[]);

// ── 主流程 ──

export async function runRenderInduce(opt: { norm: string; workers: number }): Promise<number> {
  const t0 = Date.now();
  const corpus = await readCorpus(opt.norm);
  const n = corpus.keys.length;
  const db0 = await connect("ontology-render-induce-read");
  const units: RenderUnit[] = [];
  const famIdx = new Map<string, number>();
  const famDec: Decomposed[] = [];
  const unitDigest = createHash("sha256");
  let maxId = 0;
  try {
    const r = await db0.query<{ id: number; lead: string; trail: string; slots_s: string[]; template_s: string; text: string }>(
      `SELECT u.id, u.lead, u.trail, u.slots_s, t.template_s, l.text FROM ${KG}.units u JOIN ${KG}.templates t ON t.id = u.template_id JOIN ${opt.norm}.lines l ON l.id = u.id WHERE u.klass = 'render' ORDER BY u.id`,
    );
    for (const row of r.rows) {
      const dec = decompose(row.template_s, row.slots_s, row.lead, row.trail);
      if (joinParts(dec.parts, dec.values) !== row.text) throw new Error(`渲染單元 ${row.id} 拆成家族後還原不等於原行`);
      let f = famIdx.get(dec.family);
      if (f === undefined) {
        famIdx.set(dec.family, (f = famDec.length));
        famDec.push(dec);
      }
      units.push({ id: row.id, dec, fam: f });
      unitDigest.update(`${row.id}\t${row.text}\n`);
      maxId = Math.max(maxId, row.id);
    }
  } finally {
    await db0.end();
  }
  const nu = units.length;
  log("INFO", MOD, `渲染單元 ${nu}、家族 ${famDec.length}`);

  const space = buildFactSpace();
  const ncols = space.colFact.length;
  const { words, chunks } = allocShared(n, ncols);
  const contentIdx = new Int32Array(new SharedArrayBuffer((maxId + 1) * 4)).fill(-1);
  units.forEach((u, i) => (contentIdx[u.id] = i));
  const init: SharedInit = { norm: opt.norm, n, words, chunks, contentIdx, contentCount: nu };

  // ── scan ──
  const parts = new Map<number, Int32Array[]>();
  const occ = new Map<number, number>();
  let readings = 0, occurrences = 0;
  const scanTasks: ScanTask[] = corpus.years.map((y) => ({ kind: "scan", y: y.y, start: y.start, keys: corpus.keys.slice(y.start, y.start + y.count) }));
  await runTasks<ScanTask, ScanPartial>(init, scanTasks, opt.workers, (t) => `scan ${t.y} 年`, (_t, p) => {
    readings += p.readings;
    occurrences += p.occurrences;
    let o = 0;
    for (let i = 0; i < p.pairs.length; i++) {
      const key = p.pairs[i]!, s = p.support[i]!;
      let l = parts.get(key);
      if (!l) parts.set(key, (l = []));
      l.push(p.charts.subarray(o, o + s));
      o += s;
      occ.set(key, (occ.get(key) ?? 0) + p.occ[i]!);
    }
  });
  if (readings !== n * TOPICS.length) throw new Error(`讀本數 ${readings} ≠ 盤數×13`);
  log("INFO", MOD, `scan 完成（${((Date.now() - t0) / 1000).toFixed(0)} 秒）：渲染行出現 ${occurrences}、（主題, 單元）${parts.size} 對`);
  const chartsOf = (key: number): Int32Array => {
    const ps = parts.get(key)!;
    const out = new Int32Array(ps.reduce((s, p) => s + p.length, 0));
    let o = 0;
    for (const p of ps) {
      out.set(p, o);
      o += p.length;
    }
    return out;
  };

  // ── 分組與拆分 ──
  const groups = new Map<number, number[]>();
  for (const key of parts.keys()) {
    const ti = Math.floor(key / nu), ui = key % nu;
    const gk = units[ui]!.fam * TOPICS.length + ti;
    let g = groups.get(gk);
    if (!g) groups.set(gk, (g = []));
    g.push(ui);
  }
  const count = new Uint8Array(n);
  const isMulti = (ti: number, us: readonly number[]): boolean => {
    let multi = false;
    for (const ui of us) for (const c of chartsOf(ti * nu + ui)) if (++count[c]! > 1) multi = true;
    for (const ui of us) for (const c of chartsOf(ti * nu + ui)) count[c] = 0;
    return multi;
  };
  const gens: Gen[] = [];
  const newGen = (fam: number, ti: number, splitKey: string, us: number[]): Gen => {
    us.sort((a, b) => units[a]!.id - units[b]!.id);
    const all = us.map((ui) => chartsOf(ti * nu + ui));
    const charts = new Int32Array(all.reduce((s, p) => s + p.length, 0));
    let o = 0;
    for (const p of all) {
      charts.set(p, o);
      o += p.length;
    }
    charts.sort();
    const g: Gen = { id: gens.length + 1, fam, topic: ti, splitKey, units: us, charts, occ: us.reduce((s, ui) => s + occ.get(ti * nu + ui)!, 0), slots: [], detail: {} };
    gens.push(g);
    return g;
  };
  for (const [gk, us] of [...groups.entries()].sort((a, b) => a[0] - b[0])) {
    const fam = Math.floor(gk / TOPICS.length), ti = gk % TOPICS.length;
    if (!isMulti(ti, us)) {
      newGen(fam, ti, "", us);
      continue;
    }
    const kinds = famDec[fam]!.kinds;
    const byKey = new Map<string, number[]>();
    for (const ui of us) {
      const k = units[ui]!.dec.values.filter((_, j) => kinds[j] !== "STARS").join("｜");
      let l = byKey.get(k);
      if (!l) byKey.set(k, (l = []));
      l.push(ui);
    }
    for (const [k, l] of [...byKey.entries()].sort()) {
      if (!isMulti(ti, l)) {
        newGen(fam, ti, k === "" ? "（無純量）" : k, l);
        continue;
      }
      // 純量拆不開（P2-3d2c，辅弼单星：同一讀本「只有左辅」「只有右弼」各一行，純量槽位相同、差在串列）：
      // 再依整組槽位值（含串列）拆。拆完仍有兩行以上才記為失敗。
      const byAll = new Map<string, number[]>();
      for (const ui of l) {
        const ka = units[ui]!.dec.values.join("｜");
        let la = byAll.get(ka);
        if (!la) byAll.set(ka, (la = []));
        la.push(ui);
      }
      for (const [ka, la] of [...byAll.entries()].sort()) {
        const g = newGen(fam, ti, `全值：${ka}`, la);
        if (isMulti(ti, la)) g.fail = { reason: "multi_line", detail: { why: "依整組槽位值拆開後，同一讀本仍有兩行以上" } };
      }
    }
  }
  log("INFO", MOD, `產生器 ${gens.length}（拆分後）；同讀本多行而拆不開 ${gens.filter((g) => g.fail).length}`);

  // ── 串列槽位：在抽樣盤上選算法 ──
  const factCache = new Map<number, ChartFacts>();
  const factsOf = (c: number): ChartFacts => {
    let f = factCache.get(c);
    if (!f) {
      if (factCache.size > 40000) factCache.clear();
      factCache.set(c, (f = extractFacts(chartOfKey(corpus.keys[c]!), V4_AS_OF)));
    }
    return f;
  };
  const bits = new FactBits();
  const values = renderValues();
  const learnTasks: LearnTask[] = [];
  const addTask = (g: Gen, positives: Int32Array, tokensText: string, universe?: Int32Array): number => {
    const sl = lineSlots(tokensText);
    learnTasks.push({ kind: "learn", topic: g.topic, unitId: learnTasks.length, positives, slotTokens: [...sl.stars, ...sl.palaces, ...sl.branches], topicPalace: TOPICS[g.topic]!.palace, ...(universe ? { universe, holdout: false } : {}) });
    return learnTasks.length - 1;
  };
  let runChosen = 0, runSwitch = 0;
  for (const g of gens) {
    if (g.fail) continue;
    const dec = famDec[g.fam]!;
    const topic = TOPICS[g.topic]!.id as TopicId;
    const example = joinParts(units[g.units[0]!]!.dec.parts, units[g.units[0]!]!.dec.values);
    g.presenceTask = addTask(g, g.charts, example);
    for (let j = 0; j < dec.kinds.length; j++) {
      const valueOf = (ui: number): string => units[ui]!.dec.values[j]!;
      const distinct = [...new Set(g.units.map(valueOf))].sort();
      if (distinct.length === 1) {
        g.slots.push({ kind: "const", value: distinct[0]! });
        continue;
      }
      if (dec.kinds[j] === "STARS") {
        // 抽樣：均勻取 RUN_SAMPLES 盤，另外每個值至少一盤
        const sample = new Map<number, string>();
        const stride = Math.max(1, Math.floor(g.charts.length / RUN_SAMPLES));
        const want = new Set<number>();
        for (let i = 0; i < g.charts.length; i += stride) want.add(g.charts[i]!);
        // 每個值至少一盤（值很多時改成每隔幾個單元取一個，總數不超過 RUN_SAMPLES）
        const ustride = Math.max(1, Math.ceil(g.units.length / RUN_SAMPLES));
        g.units.forEach((ui, i) => {
          const cs = chartsOf(g.topic * nu + ui);
          if (i % ustride === 0) sample.set(cs[0]!, valueOf(ui));
          for (const c of cs) if (want.has(c)) sample.set(c, valueOf(ui));
        });
        const order = [...sample.entries()].sort((a, b) => a[0] - b[0]);
        const ctx = new Set<StarId>();
        for (const ui of g.units.slice(0, 50)) {
          const d = units[ui]!.dec;
          const text = d.parts.join("") + d.values.filter((_, k) => k !== j).join("");
          for (const s of STAR_IDS) if (text.includes(STAR_NAME[s])) ctx.add(s);
        }
        let alive = runCandidates(distinct, ctx).map((run) => ({ run, prep: prepareSlot({ kind: "run", run }, topic) }));
        for (const [c, val] of order) {
          const f = factsOf(c);
          bits.load(f, topic);
          try {
            alive = alive.filter((x) => x.prep.kind === "run" && renderRun(x.prep.run, values, bits) === val);
          } finally {
            bits.unload(f, topic);
          }
          if (alive.length === 0) break;
        }
        if (alive.length > 0) {
          runChosen++;
          g.slots.push({ kind: "run", run: alive[0]!.run });
          runLog(g, "runs").push({ slot: j, samples: order.length, candidatesLeft: alive.length, run: alive[0]!.run });
          continue;
        }
        if (distinct.length > MAX_SWITCH_VALUES) {
          g.fail = { reason: "run_unmatched", detail: { slot: j, distinct: distinct.length, example: distinct.slice(0, 5) } };
          break;
        }
        runSwitch++;
        runLog(g, "runSwitch").push({ slot: j, distinct: distinct.length });
      } else if (distinct.length > MAX_SWITCH_VALUES) {
        g.fail = { reason: "too_many_values", detail: { slot: j, distinct: distinct.length, example: distinct.slice(0, 5) } };
        break;
      }
      const tasks = distinct.map((v) => {
        const us = g.units.filter((ui) => valueOf(ui) === v);
        const pos = new Int32Array(us.reduce((s, ui) => s + chartsOf(g.topic * nu + ui).length, 0));
        let o = 0;
        for (const ui of us) {
          const cs = chartsOf(g.topic * nu + ui);
          pos.set(cs, o);
          o += cs.length;
        }
        pos.sort();
        return addTask(g, pos, `${v} ${example}`, g.charts);
      });
      g.slots.push({ kind: "pending", values: distinct, tasks });
    }
  }
  log("INFO", MOD, `選串列算法完成（${((Date.now() - t0) / 1000).toFixed(0)} 秒）`);
  log("INFO", MOD, `串列槽位：算法 ${runChosen}、退成 switch ${runSwitch}；learn 工作 ${learnTasks.length}`);

  // ── learn ──
  const views = colViews(init, ncols);
  const { topicCols } = topicColumns(space, views, n);
  const holdout = new Int32Array(new SharedArrayBuffer(words * 4));
  corpus.keys.forEach((k, i) => {
    if (holdoutSide(k) === 0) holdout[i >>> 5]! |= 1 << (i & 31);
  });
  const results: (LearnOutput | undefined)[] = new Array(learnTasks.length);
  const orderT = [...learnTasks].sort((a, b) => b.positives.length - a.positives.length || a.unitId - b.unitId);
  let done = 0;
  await runTasks<LearnTask, LearnOutput>({ ...init, topicCols, holdout }, orderT, opt.workers, (t) => `learn 工作 ${t.unitId}`, (t, r) => {
    results[t.unitId] = r;
    if (++done % 2000 === 0) log("INFO", MOD, `learn ${done}/${learnTasks.length}`);
  });
  const names = (res: LearnResult): string[][] =>
    res.status === "none" ? [] : res.terms.map((term) => term.map((l) => literalName(FACT_NAMES[space.colFact[litCol(l)]!]!, isNegLit(l))));
  const fails: Record<string, number> = {};
  for (const g of gens) {
    if (g.fail) continue;
    const pr = results[g.presenceTask!]!;
    if (pr.result.status === "none") g.detail.presence = { status: "none", learn: pr.result };
    else g.detail.presence = { status: pr.result.status, tier: pr.result.tier, holdout: pr.holdout };
    for (let j = 0; j < g.slots.length; j++) {
      const s = g.slots[j]!;
      if (s.kind !== "pending") continue;
      const cases = s.values.map((v, i) => ({ v, r: results[s.tasks[i]!]!.result }));
      const bad = cases.find((c) => c.r.status === "none");
      if (bad) {
        g.fail = { reason: "switch_none", detail: { slot: j, value: bad.v, learn: bad.r } };
        break;
      }
      g.slots[j] = { kind: "switch", cases: cases.map((c) => ({ when: names(c.r), value: c.v })) };
    }
    // 出現條件歸納不出、槽位都做出來了：交給選句模型（select-induce 在清單裡歸納「自然條件」，見 select-run.ts）
    if (!g.fail && pr.result.status === "none") g.select = true;
  }
  for (const g of gens) if (g.fail) fails[g.fail.reason] = (fails[g.fail.reason] ?? 0) + 1;
  const selectCount = gens.filter((g) => g.select).length;

  // ── 寫表 ──
  const db = await connect("ontology-render-induce-write");
  const rowsDigest = createHash("sha256");
  try {
    await db.query("BEGIN");
    await db.query(renderDdl());
    const w = startCopy(db, `COPY ${KG}.render_generators (id, family, topic, split_key, status, parts, presence, slots, units, support, occurrences, fail_reason, detail) FROM STDIN`);
    try {
      for (const g of gens) {
        const dec = famDec[g.fam]!;
        const ok = !g.fail;
        const presence = ok && !g.select ? names(results[g.presenceTask!]!.result) : null;
        const status = !ok ? "fail" : g.select ? "select" : "ok";
        const fields = [
          String(g.id), copyText(dec.family), TOPICS[g.topic]!.id, copyText(g.splitKey), status, copyText(JSON.stringify(dec.parts)),
          presence ? copyText(JSON.stringify(presence)) : COPY_NULL, ok ? copyText(JSON.stringify(g.slots)) : COPY_NULL,
          `{${g.units.map((ui) => units[ui]!.id).join(",")}}`, String(g.charts.length), String(g.occ),
          ok ? COPY_NULL : g.fail!.reason, copyText(JSON.stringify(ok ? g.detail : g.fail!.detail)),
        ];
        const line = fields.join("\t");
        rowsDigest.update(`${line}\n`);
        await w.write(line);
      }
      await w.end();
    } catch (e) {
      await w.abort();
      throw e;
    }
    const stats: [string, string, string][] = [
      ["render_units", String(nu), "渲染單元數（kg.units.klass = 'render'）"],
      ["render_units_sha256", unitDigest.digest("hex"), "渲染單元（id＋原行）的摘要；render-verify 會重算比對"],
      ["families", String(famDec.length), "家族數（含頭尾空白）"],
      ["generators", String(gens.length), "產生器數（含失敗）"],
      ["generators_failed", String(gens.filter((g) => g.fail).length), JSON.stringify(fails)],
      ["generators_select", String(selectCount), "出現條件歸納不出、交給選句模型的產生器（status = 'select'，select-induce 歸納自然條件）"],
      ["occurrences", String(occurrences), "渲染行在全量讀本的出現次數"],
    ];
    for (const [k, v, note] of stats) await db.query(`INSERT INTO ${KG}.render_stats (key, value, note) VALUES ($1, $2, $3)`, [k, v, note]);
    await db.query("COMMIT");
  } catch (e) {
    await db.query("ROLLBACK").catch((re: unknown) => log("ERROR", MOD, `ROLLBACK 失敗：${describeError(re)}`));
    throw e;
  } finally {
    await db.end();
  }
  log("INFO", MOD, `寫入 ${gens.length} 個產生器；交給選句 ${selectCount}；失敗 ${JSON.stringify(fails)}；列摘要 ${rowsDigest.digest("hex")}`);
  if (selectCount > 0) log("WARN", MOD, `kg.select_groups／kg.select_rules 已隨產生器表一起移除（它們引用產生器 id）：接著要重跑 select-induce`);
  log("INFO", MOD, `總耗時 ${((Date.now() - t0) / 1000).toFixed(0)} 秒`);
  return 0;
}
