// `kg-check`（P2-3e）：用圖譜檔＋@ziwei/knowledge 的查詢 API 從零推出讀本，和 v4_norm.readings 抽樣年份逐份比對；
// 另外量查詢速度、檢查繁體渲染與倪師層關閉後的讀本。全量逐讀本驗證是 P2-3f（verify-kg），不在這裡。
//
// 比對（倪師層開啟、照資料集原樣）：
//   - 單元集合：內容、結構單元比單元 id；渲染行比（產生器, 簡體文字），所以集合相等同時代表渲染行逐字相等。空行不算單元。
//   - 次序：整份行序列（含重複行與〔词义〕、不含空行）是否完全相同；再加上空行是否完全相同；各 h1 段；
//     以及 P2-3e 的舊口徑「各成員第一次出現的序列」。
//   - 結構行的範圍（對照 v4 原文，不是重算我們自己）：v4 原文裡每一處結構行（依「第幾次出現」對到我們版面的同一處），
//     範圍內有內文的，我們的也要有；範圍內的內文（成員與文字）是否完全相同。範圍規則本身是 knowledge 的 scopeOf，
//     兩邊用同一份，這一項驗的是「版面把行放在對的位置」，不是範圍規則。
//   - 繁體：渲染行的繁體（樣板與槽位在編譯期分段轉換）＝ toTraditional（整行簡體）？
// 倪師層關閉：NC 單元數（以 kg.units 的 nc 獨立判斷，不用圖譜裡的值）、是否為開啟時的子集、孤立的結構行
//   （開啟、關閉各算一次；關閉後「新增」的才是倪師層造成的）、〔词义〕前面不是內文、剩餘文字裡的倪師標記（units/nc.ts 的 detectNc）。
// 探針（都在記憶體裡重編圖譜檔）：--probe-rule 單元:主題 把那一條內容規則改成永不成立，應該只有那個單元紅；
//   --probe-rule layout:主題:成員 把那個成員的佔位條件輪換一格（每個節點拿下一個節點的條件），應該只有那個成員所在的段次序紅。
import { readFileSync, writeFileSync } from "node:fs";
import { TOPICS, type TopicId } from "@ziwei/domain";
import { decodeGraph, encodeGraph, extractFacts, loadGraph, queryChart, queryTopic, type GraphBody, type KnowledgeGraph, type Reading } from "@ziwei/knowledge";
import { toTraditional } from "@ziwei/zh";
import { connect } from "../db.ts";
import { V4_AS_OF, chartOfKey, streamReadings } from "../derive/v4-scan.ts";
import { log } from "../log.ts";
import { META_OF_KIND } from "../units/build.ts";
import type { LineKind } from "../units/classify.ts";
import { detectNc } from "../units/nc.ts";
import { META, scopeOf } from "../units/scan.ts"; // 範圍規則的決定點在 @ziwei/knowledge，這裡經 units/scan.ts 轉出
import { KG } from "../units/schema.ts";
import { DEFAULT_GRAPH_PATH } from "./kg-compile.ts";

const MOD = "kg-check";

interface Tally { fp: number; fn: number; cat: string }

const pct = (xs: Float64Array, q: number): number => xs[Math.min(xs.length - 1, Math.floor(q * xs.length))]!;

export async function runKgCheck(opt: { norm: string; years: number[]; graph?: string | undefined; probeRule?: string | undefined; bench: number; out?: string | undefined }): Promise<number> {
  const t0 = Date.now();
  let bytes: Uint8Array = readFileSync(opt.graph ?? DEFAULT_GRAPH_PATH);
  if (opt.probeRule?.startsWith("layout:")) {
    const [, topic, mem] = opt.probeRule.split(":");
    const { header, body } = decodeGraph(bytes);
    const t = body.topics[topic as TopicId];
    const pl = t?.placements?.find(([m]) => m === Number(mem));
    if (!pl || pl[1].length < 2) throw new Error(`探針指定的成員沒有兩個以上的版面節點：${opt.probeRule}`);
    const ps = pl[1];
    const rotated = ps.map((p, i) => ({ ...ps[(i + 1) % ps.length]!, node: p.node }));
    const mutated: GraphBody = { ...body, topics: { ...body.topics, [topic!]: { ...t!, placements: t!.placements!.map((x) => (x === pl ? [x[0], rotated] : x)) } } };
    bytes = encodeGraph({ count: header.factCount, digest: header.factDigest }, mutated);
    log("WARN", MOD, `探針：${topic} 成員 ${mem} 的佔位條件輪換一格（${ps.length} 個節點）`);
  } else if (opt.probeRule) {
    const [u, topic] = opt.probeRule.split(":");
    const { header, body } = decodeGraph(bytes);
    const t = body.topics[topic as TopicId];
    const rule = t?.rules.find(([id]) => id === Number(u));
    if (!rule) throw new Error(`探針指定的規則不存在：${opt.probeRule}`);
    const mutated: GraphBody = { ...body, topics: { ...body.topics, [topic!]: { ...t!, rules: t!.rules.map((r) => (r === rule ? [r[0], []] : r)) } } };
    bytes = encodeGraph({ count: header.factCount, digest: header.factDigest }, mutated);
    log("WARN", MOD, `探針：單元 ${u} 在 ${topic} 的規則改成永不成立`);
  }
  const tl = process.hrtime.bigint();
  const g: KnowledgeGraph = loadGraph(bytes);
  const loadMs = Number(process.hrtime.bigint() - tl) / 1e6;
  log("INFO", MOD, `載入圖譜 ${bytes.length} 位元組：${loadMs.toFixed(0)} ms`);

  const db = await connect("ontology-kg-check");
  const yearList = opt.years.join(",");
  const r = {
    readings: 0, charts: 0,
    setEqual: 0, seqEqual: 0, firstOrderEqual: 0, layoutEqual: 0, sectionsEqual: 0, sections: 0,
    scope: { v4Scoped: 0, lost: 0, contentDiff: 0, unmatched: 0, examples: [] as string[] },
    content: { fp: 0, fn: 0 }, structure: { fp: 0, fn: 0 }, gloss: { fp: 0, fn: 0 }, render: { fp: 0, fn: 0, textMismatch: 0 },
    actualDuplicates: 0, issuesOn: 0, issuesOff: 0,
    trad: { lines: 0, mismatch: 0, examples: [] as { s: string; t: string; whole: string }[] },
    off: { readingsChanged: 0, itemsOn: 0, itemsOff: 0, ncItems: 0, notSubset: 0, orphanOff: 0, orphanOffRaw: 0, orphanOn: 0, orphanV4: 0, glossWithoutRun: 0, markerLines: 0, examples: [] as string[] },
    sectionStats: {} as Record<string, [number, number]>,
    /** 行序列不同的讀本：各主題份數、第一個分歧處（實際的前後兩行對照）的分佈前幾名 */
    seqDiff: { byTopic: {} as Record<string, number>, byFirstDiff: {} as Record<string, number> },
    redMembers: [] as [string, Tally][], examples: [] as string[],
    bench: null as null | Record<string, number>,
  };
  try {
    // 獨立資料：單元的種類與 nc、產生器的 nc（不讀圖譜）
    const uk = await db.query<{ id: number; klass: string; kind: string; nc: string }>(`SELECT id, klass, kind, nc FROM ${KG}.units`);
    const maxId = uk.rows.reduce((m, x) => Math.max(m, x.id), 0);
    const meta = new Uint8Array(maxId + 1);
    const klass = new Map<number, string>(), ncOf = new Map<number, string>(), kindOf = new Map<number, string>();
    let blankId = -1;
    for (const x of uk.rows) {
      meta[x.id] = META_OF_KIND[x.kind as LineKind];
      klass.set(x.id, x.klass);
      kindOf.set(x.id, x.kind);
      if (x.klass !== "render") ncOf.set(x.id, x.nc);
      if (x.klass === "blank") blankId = x.id;
    }
    const gr = await db.query<{ id: number; topic: string; units: number[]; nc: string }>(`SELECT g.id, g.topic, g.units, (SELECT u.nc FROM ${KG}.units u WHERE u.id = g.units[1]) nc FROM ${KG}.render_generators g`);
    const genOf = new Map<string, number>();
    const genNc = new Map<number, string>(), genLine = new Map<number, number>();
    for (const x of gr.rows) {
      genNc.set(x.id, x.nc);
      genLine.set(x.id, x.units[0]!);
      for (const u of x.units) genOf.set(`${x.topic}:${u}`, x.id);
    }
    const lt = await db.query<{ id: number; text: string }>(
      `SELECT l.id, l.text FROM ${opt.norm}.lines l JOIN ${KG}.units u ON u.id = l.id WHERE u.klass = 'render' AND l.id IN (SELECT DISTINCT unnest(line_ids) FROM ${opt.norm}.readings WHERE y IN (${yearList}))`,
    );
    const text = new Map(lt.rows.map((x) => [x.id, x.text]));
    log("INFO", MOD, `參照資料讀完（${((Date.now() - t0) / 1000).toFixed(0)} 秒）：渲染行原文 ${text.size}`);

    const tally = new Map<string, Tally>();
    const red = (key: string, cat: string, kind: "fp" | "fn"): void => {
      let x = tally.get(key);
      if (!x) tally.set(key, (x = { fp: 0, fn: 0, cat }));
      x[kind]++;
    };
    const keyOfItem = (it: Reading["items"][number], topic: string): string => (it.category === "render" ? `${topic}:g${it.id}|${it.textS!}` : `${topic}:u${it.id}`);
    const catOfKey = (k: string): string => {
      if (k.includes(":g")) return "render";
      const id = Number(k.slice(k.indexOf(":u") + 2));
      return klass.get(id) === "content" ? "content" : kindOf.get(id) === "glossary" ? "gloss" : "structure";
    };
    /** 讀本版面 → 行 id 序列（空行展開；渲染行用該產生器任一行的 id，只用來查 META） */
    const idsOf = (rd: Reading): number[] => {
      const out: number[] = [];
      for (const it of rd.items) {
        for (let i = 0; i < it.blankBefore; i++) out.push(blankId);
        out.push(it.category === "render" ? genLine.get(it.id)! : it.id);
      }
      return out;
    };
    /** 範圍內沒有任何內文的結構行（行 id） */
    const orphans = (ids: readonly number[]): number[] => {
      const out: number[] = [];
      for (let p = 0; p < ids.length; p++) {
        const m = meta[ids[p]!]!;
        if (m === META.dep || m === META.blank) continue;
        if (scopeOf(ids, meta, p)[0].length === 0) out.push(ids[p]!);
      }
      return out;
    };
    let curK = "";
    let facts: ReturnType<typeof extractFacts> | null = null;
    for await (const row of streamReadings(db, `y IN (${yearList})`)) {
      const topic = row.topic as TopicId;
      if (row.k !== curK) {
        curK = row.k;
        facts = extractFacts(chartOfKey(row.k), V4_AS_OF);
        r.charts++;
      }
      r.readings++;
      const on = queryTopic(g, facts!, topic, { niLayer: true, simplified: true });
      const off = queryTopic(g, facts!, topic, { niLayer: false, simplified: true });
      r.issuesOn += on.issues.length;
      r.issuesOff += off.issues.length;
      // 實際
      const actualSeq: string[] = [];
      const layout: string[] = [];
      for (const id of row.lineIds) {
        if (id === blankId) {
          layout.push("_");
          continue;
        }
        const k = klass.get(id) === "render" ? `${topic}:g${genOf.get(`${topic}:${id}`) ?? "?"}|${text.get(id)}` : `${topic}:u${id}`;
        actualSeq.push(k);
        layout.push(k);
      }
      while (layout.length > 0 && layout[layout.length - 1] === "_") layout.pop();
      const actual = new Set(actualSeq);
      if (actual.size !== actualSeq.length) r.actualDuplicates++;
      const predSeq = on.items.map((it) => keyOfItem(it, topic));
      const pred = new Set(predSeq);
      let equal = actual.size === pred.size;
      for (const k of actual) {
        if (pred.has(k)) continue;
        equal = false;
        red(k, catOfKey(k), "fn");
      }
      for (const k of pred) {
        if (actual.has(k)) continue;
        equal = false;
        red(k, catOfKey(k), "fp");
      }
      if (equal) r.setEqual++;
      else if (r.examples.length < 20) r.examples.push(`${row.k} ${topic}：實際有而沒推出 ${[...actual].filter((k) => !pred.has(k)).slice(0, 3).join(" ／ ")}；推出而實際沒有 ${[...pred].filter((k) => !actual.has(k)).slice(0, 3).join(" ／ ")}`);
      // 渲染行：同一產生器兩邊都有但文字不同
      const gText = (ks: Iterable<string>): Map<string, string> => {
        const m = new Map<string, string>();
        for (const k of ks) if (k.includes(":g")) m.set(k.slice(0, k.indexOf("|")), k);
        return m;
      };
      const ag = gText(actual), pg = gText(pred);
      for (const [gk, k] of pg) if (ag.has(gk) && ag.get(gk) !== k) r.render.textMismatch++;
      // 次序：整份行序列（含重複、含〔词义〕、不含空行）；再含空行；舊口徑（首次出現序列）
      if (actualSeq.join("\n") === predSeq.join("\n")) r.seqEqual++;
      else {
        r.seqDiff.byTopic[topic] = (r.seqDiff.byTopic[topic] ?? 0) + 1;
        let i = 0;
        while (i < actualSeq.length && actualSeq[i] === predSeq[i]) i++;
        const short = (k: string | undefined): string => (k === undefined ? "（結尾）" : k.slice(0, 60));
        const key = `${topic} 實際 ${short(actualSeq[i])} ／ 推出 ${short(predSeq[i])}`;
        r.seqDiff.byFirstDiff[key] = (r.seqDiff.byFirstDiff[key] ?? 0) + 1;
      }
      const firstActual = [...actual];
      if (firstActual.join("\n") === [...pred].join("\n")) r.firstOrderEqual++;
      const predLayout: string[] = [];
      for (const it of on.items) {
        for (let i = 0; i < it.blankBefore; i++) predLayout.push("_");
        predLayout.push(keyOfItem(it, topic));
      }
      if (predLayout.join("\n") === layout.join("\n")) r.layoutEqual++;
      const sections = (seq: readonly string[]): string[] => {
        const out: string[] = [];
        let cur: string[] = [];
        for (const k of seq) {
          const id = k.includes(":u") ? Number(k.slice(k.indexOf(":u") + 2)) : -1;
          if (id >= 0 && kindOf.get(id) === "h1") {
            out.push(cur.join("\n"));
            cur = [];
          }
          cur.push(k);
        }
        out.push(cur.join("\n"));
        return out;
      };
      const sa = sections(actualSeq), sp = new Set(sections(predSeq));
      r.sections += sa.length;
      for (const s of sa) {
        const nl = s.indexOf(String.fromCharCode(10));
        const head = nl < 0 ? s : s.slice(0, nl);
        const st = (r.sectionStats[head.replace(/^[a-z]+:/u, "")] ??= [0, 0]);
        st[1]++;
        if (sp.has(s)) {
          r.sectionsEqual++;
          st[0]++;
        }
      }
      // 結構行的範圍：v4 原文 vs 我們的版面（同一個結構行的第幾次出現對到第幾次出現）
      {
        const ourIds = idsOf(on);
        const ourKeys: string[] = [];
        for (const it of on.items) {
          for (let i = 0; i < it.blankBefore; i++) ourKeys.push("_");
          ourKeys.push(keyOfItem(it, topic));
        }
        const v4Keys = row.lineIds.map((id) => (id === blankId ? "_" : klass.get(id) === "render" ? `${topic}:g${genOf.get(`${topic}:${id}`) ?? "?"}|${text.get(id)}` : `${topic}:u${id}`));
        const scopes = (ids: readonly number[], keys: readonly string[]): Map<string, string[]> => {
          const out = new Map<string, string[]>();
          const nth = new Map<string, number>();
          for (let p = 0; p < ids.length; p++) {
            const m = meta[ids[p]!]!;
            if (m === META.dep || m === META.blank) continue;
            const n = nth.get(keys[p]!) ?? 0;
            nth.set(keys[p]!, n + 1);
            out.set(`${keys[p]}#${n}`, scopeOf(ids, meta, p)[0].map((q) => keys[q]!));
          }
          return out;
        };
        const ours = scopes(ourIds, ourKeys);
        for (const [k, deps] of scopes(row.lineIds, v4Keys)) {
          if (deps.length === 0) continue;
          r.scope.v4Scoped++;
          const o = ours.get(k);
          if (o === undefined) r.scope.unmatched++;
          else if (o.length === 0) {
            r.scope.lost++;
            if (r.scope.examples.length < 10) r.scope.examples.push(`範圍內沒有內文 ${row.k} ${topic} ${k}`);
          } else if (o.join("\n") !== deps.join("\n")) {
            r.scope.contentDiff++;
            if (r.scope.examples.length < 10) r.scope.examples.push(`範圍內的內文不同 ${row.k} ${topic} ${k}`);
          }
        }
      }
      // 繁體
      for (const it of on.items) {
        if (it.category !== "render") continue;
        r.trad.lines++;
        const whole = toTraditional(it.textS!);
        if (whole !== it.text) {
          r.trad.mismatch++;
          if (r.trad.examples.length < 20) r.trad.examples.push({ s: it.textS!, t: it.text, whole });
        }
      }
      // 倪師層關閉
      r.off.itemsOn += on.items.length;
      r.off.itemsOff += off.items.length;
      const onKeys = new Set(on.items.map((it) => `${it.category}:${it.id}`));
      let changed = on.items.length !== off.items.length;
      for (const it of off.items) {
        const nc = it.category === "render" ? genNc.get(it.id) : ncOf.get(it.id);
        if (nc !== "none" && !it.ncFree) {
          r.off.ncItems++;
          if (r.off.examples.length < 10) r.off.examples.push(`NC 殘留 ${row.k} ${topic} ${it.category}:${it.id}`);
        }
        if (!onKeys.has(`${it.category}:${it.id}`)) {
          r.off.notSubset++;
          changed = true;
        }
        if (detectNc(it.textS!) !== "none") {
          r.off.markerLines++;
          if (r.off.examples.length < 10) r.off.examples.push(`倪師標記殘留 ${row.k} ${topic} ${it.category}:${it.id} ${it.textS!.slice(0, 40)}`);
        }
      }
      if (changed) r.off.readingsChanged++;
      off.items.forEach((it, i) => {
        if (it.category === "structure" && meta[it.id] === META.glossary && (i === 0 || it.blankBefore > 0 || off.items[i - 1]!.category === "structure")) r.off.glossWithoutRun++;
      });
      const oOn = orphans(idsOf(on)), oOff = orphans(idsOf(off));
      const onSet = new Set(oOn);
      r.off.orphanOn += oOn.length;
      r.off.orphanOffRaw += oOff.length;
      for (const x of oOff) {
        if (onSet.has(x)) continue;
        r.off.orphanOff++;
        if (r.off.examples.length < 10) r.off.examples.push(`關閉後新增的孤立結構行 ${row.k} ${topic} #${x}`);
      }
      r.off.orphanV4 += orphans(row.lineIds).length;
      if (r.readings % 20000 === 0) log("INFO", MOD, `${r.readings} 份讀本，集合相等 ${r.setEqual}`);
    }
    for (const [k, x] of tally) {
      const c = x.cat as "content" | "structure" | "gloss" | "render";
      r[c].fp += x.fp;
      r[c].fn += x.fn;
    }
    r.redMembers = [...tally].sort((a, b) => b[1].fp + b[1].fn - a[1].fp - a[1].fn).slice(0, 40);

    // ── 速度：單主題查詢（含事實抽取、不含排盤） ──
    if (opt.bench > 0) {
      const ks = await db.query<{ k: string }>(`SELECT k FROM ${opt.norm}.charts WHERE y >= ${opt.years[0]} ORDER BY k LIMIT ${opt.bench}`);
      const charts = ks.rows.map((x) => chartOfKey(x.k));
      const run = (niLayer: boolean): Float64Array => {
        const out = new Float64Array(charts.length * TOPICS.length);
        let i = 0;
        for (const c of charts) {
          for (const t of TOPICS) {
            const a = process.hrtime.bigint();
            queryChart(g, c, V4_AS_OF, t.id, { niLayer });
            out[i++] = Number(process.hrtime.bigint() - a) / 1e6;
          }
        }
        return out.sort();
      };
      for (let i = 0; i < Math.min(500, charts.length); i++) for (const t of TOPICS) queryChart(g, charts[i]!, V4_AS_OF, t.id, { niLayer: true }); // 暖機，不計
      const on = run(true), off = run(false);
      r.bench = { charts: charts.length, queries: on.length, p50: pct(on, 0.5), p99: pct(on, 0.99), max: on[on.length - 1]!, offP50: pct(off, 0.5), offP99: pct(off, 0.99), offMax: off[off.length - 1]!, loadMs };
    }
  } finally {
    await db.end();
  }
  const secs = Math.round((Date.now() - t0) / 1000);
  log("INFO", MOD, `年份 ${yearList}：${r.charts} 盤、${r.readings} 讀本（${secs} 秒）`);
  log("INFO", MOD, `集合相等 ${r.setEqual}/${r.readings}；內容 誤判 ${r.content.fp} 漏判 ${r.content.fn}；結構 ${r.structure.fp}/${r.structure.fn}；〔词义〕${r.gloss.fp}/${r.gloss.fn}；渲染 ${r.render.fp}/${r.render.fn}（同產生器文字不同 ${r.render.textMismatch}）`);
  log("INFO", MOD, `次序：整份行序列相同 ${r.seqEqual}/${r.readings}；再含空行也相同 ${r.layoutEqual}；h1 段相同 ${r.sectionsEqual}/${r.sections}；舊口徑（首次出現序列）${r.firstOrderEqual}；實際讀本有重複行 ${r.actualDuplicates}`);
  log("INFO", MOD, `結構行範圍（對照 v4 原文）：v4 範圍內有內文 ${r.scope.v4Scoped} 處；我們的範圍內沒有內文 ${r.scope.lost}；內文不同 ${r.scope.contentDiff}；對不到同一處 ${r.scope.unmatched}`);
  for (const [k, [a, b]] of Object.entries(r.sectionStats).sort((x, y) => x[1][0] / x[1][1] - y[1][0] / y[1][1]).slice(0, 12)) log("INFO", MOD, `  h1 段 ${k}：${a}/${b}（${((a / b) * 100).toFixed(2)}%）`);
  log("INFO", MOD, `繁體：渲染行 ${r.trad.lines}，分段轉換 ≠ 整行轉換 ${r.trad.mismatch}`);
  log("INFO", MOD, `倪師層關閉：讀本有變 ${r.off.readingsChanged}；單元 ${r.off.itemsOn} → ${r.off.itemsOff}；NC 殘留 ${r.off.ncItems}；非子集 ${r.off.notSubset}；孤立結構行 關閉後新增 ${r.off.orphanOff}（關閉時共 ${r.off.orphanOffRaw}、開啟時 ${r.off.orphanOn}、v4 原文 ${r.off.orphanV4}）；〔词义〕前非內文 ${r.off.glossWithoutRun}；倪師標記殘留 ${r.off.markerLines}`);
  log("INFO", MOD, `查詢問題：開 ${r.issuesOn}、關 ${r.issuesOff}`);
  if (r.bench) log("INFO", MOD, `速度：${JSON.stringify(r.bench)}`);
  for (const [k, n] of Object.entries(r.seqDiff.byFirstDiff).sort((a, b) => b[1] - a[1]).slice(0, 10)) log("WARN", MOD, `次序不同：${n} 份 ${k}`);
  for (const [k, x] of r.redMembers.slice(0, 15)) log("WARN", MOD, `紅：${k.slice(0, 120)} ${JSON.stringify(x)}`);
  for (const e of r.examples.slice(0, 5)) log("WARN", MOD, `例：${e.slice(0, 400)}`);
  if (opt.out) writeFileSync(opt.out, JSON.stringify(r, null, 1));
  for (const e of r.scope.examples.slice(0, 5)) log("WARN", MOD, `範圍：${e.slice(0, 300)}`);
  const bad = r.setEqual !== r.readings || r.render.textMismatch > 0 || r.off.ncItems > 0 || r.off.notSubset > 0 || r.off.orphanOff > 0 || r.off.orphanOn > 0 || r.scope.lost > 0 || r.off.glossWithoutRun > 0 || (r.bench !== null && r.bench.p99! >= 1);
  return bad ? 1 : 0;
}
