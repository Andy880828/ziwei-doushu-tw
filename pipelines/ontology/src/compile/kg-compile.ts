// `kg-compile`（P2-3e）：把實驗庫 kg 歸納出來的東西編譯成單一不可變的圖譜檔（data/derived/knowledge/knowledge-graph.bin），
// 外加一份 manifest。後端啟動時以 @ziwei/knowledge 的 loadGraph 載入，查詢不連資料庫。
//
// 輸入（kg 只讀，v4_norm 只讀）：
//   kg.sources、kg.units（內容、結構單元的文字、license、source、nc）、kg.rules（內容規則 DNF）、kg.render_generators＋
//   kg.select_groups／select_rules（渲染書與清單選句，經 render-common 的 loadRenderBook／select-run 的 loadSelect，
//   與 render-verify、select-verify 讀到的是同一份）、kg.structure_anchors、kg.gloss_triggers、kg.gloss_lines、
//   kg.nc_free_variants（只收 approved）；另外掃三次 v4_norm.readings 求版面節點、佔位條件與空行模型（compile/layout.ts）。
// 決定性：所有清單排序後輸出、只做整數累加；檔案不含時間戳記與主機路徑。同樣的輸入兩次編譯 sha256 相同（報告實測）。
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { SIHUA, TOPICS, type TopicId } from "@ziwei/domain";
import {
  encodeGraph, FACT_COUNT, factDictionaryDigest, factId, GLOSS_MAX_TERMS, glossTerms, GRAPH_FORMAT, SINGLE_ROLES,
  type DnfIds, type GeneratorTriggers, type GeneratorVariant, type GraphBody, type GraphGenerator, type GraphPlacement, type GraphSelectGroup, type GraphSlot, type GraphTopic, type GraphUnit, type LineMeta, type NcClass, type RenderValues, type SlotExpr, type UnitVariant,
} from "@ziwei/knowledge";
import { toTraditional } from "@ziwei/zh";
import { connect } from "../db.ts";
import { log } from "../log.ts";
import { REPO_ROOT } from "../manifest.ts";
import { loadRenderBook } from "../induce/render-common.ts";
import { rulesDigest } from "../induce/verify.ts";
import { groupKey, loadSelect } from "../induce/select-run.ts";
import { META_OF_KIND } from "../units/build.ts";
import type { LineKind } from "../units/classify.ts";
import { META } from "../units/scan.ts";
import { KG } from "../units/schema.ts";
import { LINE, MAX_SECTIONS, memberLit, scanLayout, type LayoutInit, type LayoutResult } from "./layout.ts";
import { mergeVariants, templateVariant } from "./variants.ts";

const MOD = "kg-compile";
export const DEFAULT_GRAPH_PATH = path.join(REPO_ROOT, "data", "derived", "knowledge", "knowledge-graph.bin");
export const manifestPathOf = (bin: string): string => bin.replace(/\.bin$/u, "") + ".manifest.json";

/** META 代碼 → 圖譜檔的 LineMeta（行種類的決定點仍是 units/build.ts 的 META_OF_KIND） */
const META_NAME: Readonly<Record<number, LineMeta>> = {
  [META.dep]: "dep", [META.h1]: "h1", [META.h2]: "h2", [META.h3]: "h3", [META.hr]: "hr", [META.glossary]: "glossary", [META.intro]: "intro", [META.quote]: "quote",
};
function metaOf(kind: string): LineMeta {
  const code = META_OF_KIND[kind as LineKind];
  const m = code === undefined ? undefined : META_NAME[code];
  if (m === undefined) throw new Error(`行種類 ${kind} 不能放進圖譜（不是內文或結構行）`);
  return m;
}

const lit = (name: string): number => (name.startsWith("!") ? ~factId(name.slice(1)) : factId(name));
const dnfIds = (d: readonly (readonly string[])[]): DnfIds => d.map((t) => t.map(lit));

function slotIds(s: SlotExpr): GraphSlot {
  if (s.kind === "switch") return { kind: "switch", cases: s.cases.map((c) => ({ when: dnfIds(c.when), value: c.value })) };
  return s;
}

export interface CompileResult {
  bytes: Uint8Array;
  manifest: Record<string, unknown>;
}

export async function compileGraph(opt: { norm: string; workers: number }): Promise<CompileResult> {
  const t0 = Date.now();
  const db = await connect("ontology-kg-compile");
  const counts: Record<string, number> = {};
  const notes: string[] = [];
  let body: GraphBody;
  let inputs: Record<string, string>;
  let layoutInit: LayoutInit;
  let years: number[];
  const tIdx = new Map(TOPICS.map((t, i) => [t.id as string, i]));
  let need: Set<number>[];
  let finishTopics: (layout: LayoutResult) => Record<TopicId, GraphTopic>;
  try {
    // ── 來源與單元 ──
    const src = await db.query<{ id: number; dataset: string; release_tag: string; license_spdx: string; attribution: string }>(`SELECT id, dataset, release_tag, license_spdx, attribution FROM ${KG}.sources ORDER BY id`);
    const sources = src.rows.map((r) => ({ id: r.id, dataset: r.dataset, releaseTag: r.release_tag, license: r.license_spdx, attribution: r.attribution }));
    const spdx = new Map(src.rows.map((r) => [r.id, r.license_spdx]));
    const ur = await db.query<{ id: number; klass: "content" | "structure"; kind: string; nc: NcClass; license: string; source_id: number; text_s: string; text_t: string }>(
      `SELECT id, klass, kind, nc, license, source_id, text_s, text_t FROM ${KG}.units WHERE klass IN ('content', 'structure') ORDER BY id`,
    );
    const units = new Map<number, GraphUnit>();
    for (const r of ur.rows) {
      if (spdx.get(r.source_id) === undefined) throw new Error(`單元 ${r.id} 的來源 ${r.source_id} 不在 kg.sources`);
      units.set(r.id, { id: r.id, klass: r.klass, meta: metaOf(r.kind), nc: r.nc, license: r.license, source: r.source_id, textS: r.text_s, textT: r.text_t });
    }
    counts.content_units = ur.rows.filter((r) => r.klass === "content").length;
    counts.structure_units = ur.rows.filter((r) => r.klass === "structure").length;

    // ── 內容規則 ──
    const rr = await db.query<{ unit_id: number; topic: TopicId; status: string; dnf: string[][] | null }>(`SELECT unit_id, topic, status, dnf FROM ${KG}.rules ORDER BY topic, unit_id`);
    const rulesByTopic = new Map<string, [number, DnfIds][]>(TOPICS.map((t) => [t.id, []]));
    const noneRules = new Set<string>();
    for (const r of rr.rows) {
      if (!units.has(r.unit_id) || units.get(r.unit_id)!.klass !== "content") throw new Error(`kg.rules 的單元 ${r.unit_id} 不是內容單元`);
      if (r.status === "none") noneRules.add(`${r.unit_id}:${r.topic}`);
      else rulesByTopic.get(r.topic)!.push([r.unit_id, dnfIds(r.dnf!)]);
    }
    counts.content_rules = rr.rows.length - noneRules.size;

    // ── 渲染書與選句 ──
    const rb = await loadRenderBook(db);
    if (rb.unresolved.length > 0) throw new Error(`渲染書有沒做出來的產生器 ${rb.unresolved.length} 個，不能編譯：${rb.unresolved.slice(0, 3).join("；")}`);
    const sel = await loadSelect(db);
    if (!sel) throw new Error(`${KG}.select_rules 不存在：先跑 select-induce`);
    if (sel.failed.length > 0) throw new Error(`選句有沒做出來的目標 ${sel.failed.length} 個，不能編譯`);
    const genMeta = await db.query<{ id: number; ncs: NcClass[]; lic: string[]; srcs: number[] }>(
      `SELECT g.id, array_agg(DISTINCT u.nc) ncs, array_agg(DISTINCT u.license) lic, array_agg(DISTINCT u.source_id) srcs FROM ${KG}.render_generators g, unnest(g.units) x JOIN ${KG}.units u ON u.id = x GROUP BY g.id`,
    );
    const gm = new Map(genMeta.rows.map((r) => [r.id, r]));
    // 渲染單元 → （主題, 產生器）
    const genOfTopicUnit = new Map<number, number>(); // 主題序 × TU ＋ 單元 id
    const TU = 2 ** 22; // 行 id 的上限（實測最大 2,452,241）
    const tu = (ti: number, u: number): number => {
      if (u >= TU) throw new Error(`行 id ${u} 超過 ${TU}`);
      return ti * TU + u;
    };
    for (const [gid, us] of rb.units) {
      const g = rb.book.generators.find((x) => x.id === gid)!;
      for (const u of us) genOfTopicUnit.set(tu(tIdx.get(g.topic)!, u), gid);
    }
    const gens = new Map<number, GraphGenerator>();
    for (const g of rb.book.generators) {
      const m = gm.get(g.id)!;
      if (m.ncs.length !== 1 || m.lic.length !== 1 || m.srcs.length !== 1) throw new Error(`產生器 ${g.id} 底下的單元 nc／license／source 不一致`);
      const out: GraphGenerator = { id: g.id, family: g.family, topic: g.topic, parts: g.parts, slots: g.slots.map(slotIds), presence: dnfIds(g.presence), nc: m.ncs[0]!, license: m.lic[0]!, source: m.srcs[0]! };
      if (g.select) out.select = g.select;
      gens.set(g.id, out);
    }
    counts.render_generators = gens.size;
    counts.render_generators_select = rb.selected;
    const groupsByTopic = new Map<string, GraphSelectGroup[]>(TOPICS.map((t) => [t.id, []]));
    const ruleGroups = new Map<string, typeof sel.rules>();
    for (const r of sel.rules) {
      const k = groupKey(r.sid, r.topic);
      if (!ruleGroups.has(k)) ruleGroups.set(k, []);
      ruleGroups.get(k)!.push(r);
      if (r.item >= 0) {
        if (!noneRules.delete(`${r.item}:${r.topic}`)) throw new Error(`選句目標 u${r.item}/${r.topic} 在 kg.rules 不是 none（同一單元有兩套規則）`);
      } else if (!gens.get(-r.item)?.select) throw new Error(`選句目標 g${-r.item}/${r.topic} 不是渲染書裡的選句產生器`);
    }
    if (noneRules.size > 0) throw new Error(`kg.rules 歸納不出、也沒有選句規則的（單元, 主題）${noneRules.size} 個：${[...noneRules].slice(0, 5).join("、")}`);
    for (const [k, rs] of [...ruleGroups].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
      const members = sel.groups.get(k);
      if (!members) throw new Error(`選句清單 ${k} 不存在`);
      const topic = k.slice(k.indexOf(":") + 1);
      groupsByTopic.get(topic)!.push({
        key: k, members,
        rules: rs.sort((a, b) => a.rank - b.rank).map((r) => {
          const out: GraphSelectGroup["rules"][number] = { item: r.item, rank: r.rank, cap: r.cap, kind: r.kind };
          if (r.kind === "natural" && r.item >= 0) return { ...out, natural: dnfIds(r.natural!) };
          if (r.kind === "depends") return { ...out, depends: r.depends! };
          return out;
        }),
      });
    }
    // 同一個選句目標在同主題的別的清單也是成員：組的處理次序會影響結果。實測沒有，有就停下來
    for (const [, gs] of groupsByTopic) {
      const targets = new Set(gs.flatMap((g) => g.rules.map((r) => r.item)));
      for (const g of gs) for (const m of g.members) if (targets.has(m) && !g.rules.some((r) => r.item === m)) throw new Error(`選句目標 ${m} 同時是清單 ${g.key} 的一般成員，查詢時組的次序會影響結果`);
    }
    counts.select_groups = [...groupsByTopic.values()].reduce((s, g) => s + g.length, 0);
    counts.select_rules = sel.rules.length;

    // ── 結構單元的錨點（渲染錨點收成產生器；必須是整個產生器的單元都是錨點） ──
    const ar = await db.query<{ structure_id: number; topic: string; dep_id: number }>(`SELECT structure_id, topic, dep_id FROM ${KG}.structure_anchors ORDER BY topic, structure_id, dep_id`);
    const anchorSets = new Map<string, Map<number, Map<number, number>>>(TOPICS.map((t) => [t.id, new Map()]));
    for (const r of ar.rows) {
      const ti = tIdx.get(r.topic)!;
      let mkey = r.dep_id;
      if (!units.has(r.dep_id)) {
        const g = genOfTopicUnit.get(tu(ti, r.dep_id));
        if (g === undefined) throw new Error(`結構 ${r.structure_id} 的錨點 ${r.dep_id}（${r.topic}）既不是內容單元，也不在任何產生器裡`);
        mkey = -g;
      }
      const byS = anchorSets.get(r.topic)!;
      if (!byS.has(r.structure_id)) byS.set(r.structure_id, new Map());
      const m = byS.get(r.structure_id)!;
      m.set(mkey, (m.get(mkey) ?? 0) + 1);
    }
    const partial: string[] = [];
    for (const [t, byS] of anchorSets) for (const [s, m] of byS) for (const [k, n] of m) if (k < 0 && n !== rb.units.get(-k)!.length) partial.push(`${t}/結構 ${s}/產生器 ${-k}：${n}/${rb.units.get(-k)!.length}`);
    if (partial.length > 0) throw new Error(`有 ${partial.length} 個（結構, 產生器）只有部分渲染單元是錨點，圖譜的錨點只能收到產生器層級：${partial.slice(0, 5).join("；")}`);
    counts.anchor_rows = ar.rows.length;

    // ── 〔词义〕 ──
    const glossUnits = [...units.values()].filter((u) => u.meta === "glossary");
    const termLists = new Map(glossUnits.map((u) => [u.id, glossTerms(u.textS)]));
    const terms = [...new Set([...termLists.values()].flat())].sort();
    const termIdx = new Map(terms.map((t, i) => [t, i]));
    const ti = (t: string, where: string): number => {
      const i = termIdx.get(t);
      if (i === undefined) throw new Error(`${where} 的術語「${t}」不在任何〔词义〕行裡`);
      return i;
    };
    for (const u of glossUnits) u.glossTerms = termLists.get(u.id)!.map((t) => ti(t, `〔词义〕${u.id}`));
    const gl = await db.query<{ topic: string; terms: string[]; unit_id: number }>(`SELECT topic, terms, unit_id FROM ${KG}.gloss_lines ORDER BY topic, unit_id, terms`);
    const glossByTopic = new Map<string, [number[], number][]>(TOPICS.map((t) => [t.id, []]));
    for (const r of gl.rows) {
      const own = termLists.get(r.unit_id);
      if (!own) throw new Error(`kg.gloss_lines 對到不是〔词义〕的單元 ${r.unit_id}`);
      if (own.join("、") !== r.terms.join("、")) throw new Error(`〔词义〕${r.unit_id} 的術語（${own.join("、")}）與 gloss_lines（${r.terms.join("、")}）不同`);
      glossByTopic.get(r.topic)!.push([r.terms.map((t) => ti(t, `gloss_lines ${r.unit_id}`)), r.unit_id]);
    }
    const tg = await db.query<{ unit_id: number; terms: string[] }>(`SELECT unit_id, terms FROM ${KG}.gloss_triggers ORDER BY unit_id`);
    const trigOfRender = new Map<number, number[]>();
    for (const r of tg.rows) {
      const seq = r.terms.map((t) => ti(t, `觸發行 ${r.unit_id}`));
      const u = units.get(r.unit_id);
      if (u) u.triggers = seq;
      else trigOfRender.set(r.unit_id, seq);
    }
    const lineText = new Map<number, string>();
    if (trigOfRender.size > 0) {
      const lt = await db.query<{ id: number; text: string }>(`SELECT id, text FROM ${opt.norm}.lines WHERE id = ANY($1::int[])`, [[...trigOfRender.keys()]]);
      for (const r of lt.rows) lineText.set(r.id, r.text);
    }
    let trigConst = 0, trigText = 0;
    for (const [gid, us] of rb.units) {
      const g = gens.get(gid);
      if (!g) continue;
      const seqs = us.map((u) => trigOfRender.get(u) ?? []);
      if (seqs.every((s) => s.length === 0)) continue;
      const k0 = seqs[0]!.join(",");
      let t: GeneratorTriggers;
      if (seqs.every((s) => s.join(",") === k0)) {
        t = { const: seqs[0]! };
        trigConst++;
      } else {
        const rows = us.map((u, i): [string, number[]] => [lineText.get(u)!, seqs[i]!]).filter(([, s]) => s.length > 0).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
        if (rows.some(([x]) => x === undefined)) throw new Error(`產生器 ${gid} 的觸發行找不到原文`);
        t = { byText: rows };
        trigText++;
      }
      g.triggers = t;
    }
    counts.gloss_units = glossUnits.length;
    counts.gloss_lines = gl.rows.length;
    counts.gloss_terms = terms.length;
    counts.trigger_content_units = [...units.values()].filter((u) => u.triggers).length;
    counts.trigger_generators_const = trigConst;
    counts.trigger_generators_by_text = trigText;

    // ── 去倪師版本（只收 approved） ──
    const vr = await db.query<{ target_kind: string; unit_id: number | null; template_id: number | null; review_status: string; dropped: boolean; draft_s: string | null; draft_t: string | null; slot_map: number[] | null; license: string; template_s: string | null; slot_count: number | null }>(
      `SELECT v.target_kind, v.unit_id, v.template_id, v.review_status, v.dropped, v.draft_s, v.draft_t, v.slot_map, v.license, t.template_s, cardinality(t.slot_kinds) AS slot_count
       FROM ${KG}.nc_free_variants v LEFT JOIN ${KG}.templates t ON t.id = v.template_id ORDER BY v.target`,
    );
    counts.variants_total = vr.rows.length;
    counts.variants_pending = vr.rows.filter((r) => r.review_status === "pending").length;
    const approved = vr.rows.filter((r) => r.review_status === "approved");
    counts.variants_approved = approved.length;
    for (const v of approved.filter((x) => x.target_kind === "unit")) {
      const u = units.get(v.unit_id!);
      if (!u || u.nc !== "mixed") throw new Error(`去倪師版本對到的單元 ${v.unit_id} 不存在或不是 mixed`);
      const variant: UnitVariant = v.dropped ? { dropped: true } : { dropped: false, textS: v.draft_s!, textT: v.draft_t!, license: v.license };
      u.variant = variant;
    }
    const tplVariant = new Map(approved.filter((x) => x.target_kind === "template").map((v) => [v.template_id!, v]));
    let genVariants = 0, genVariantsRejected = 0;
    if (tplVariant.size > 0) {
      const tr = await db.query<{ gen: number; template_id: number; lead: string; trail: string }>(
        `SELECT DISTINCT g.id AS gen, u.template_id, u.lead, u.trail FROM ${KG}.render_generators g, unnest(g.units) x JOIN ${KG}.units u ON u.id = x ORDER BY 1, 2`,
      );
      const byGen = new Map<number, typeof tr.rows>();
      for (const r of tr.rows) {
        if (!byGen.has(r.gen)) byGen.set(r.gen, []);
        byGen.get(r.gen)!.push(r);
      }
      for (const [gid, rows] of byGen) {
        const g = gens.get(gid);
        if (!g || g.nc !== "mixed" || !rows.some((r) => tplVariant.has(r.template_id))) continue;
        const vs = rows.map((r): GeneratorVariant | string => {
          const v = tplVariant.get(r.template_id);
          if (!v) return `樣板 ${r.template_id} 沒有審過的草稿`;
          return templateVariant({ templateS: v.template_s!, slotCount: v.slot_count!, dropped: v.dropped, draftS: v.draft_s, slotMap: v.slot_map }, r.lead, r.trail, v.license);
        });
        const merged = mergeVariants(vs);
        if (typeof merged === "string") {
          genVariantsRejected++;
          notes.push(`產生器 ${gid} 的去倪師版本不採用：${merged}`);
        } else {
          g.variant = merged;
          genVariants++;
        }
      }
    }
    counts.generator_variants = genVariants;
    counts.generator_variants_rejected = genVariantsRejected;

    // ── 版面掃描的輸入 ──
    const mx = await db.query<{ m: number }>(`SELECT max(id)::int AS m FROM ${KG}.units`);
    const size = mx.rows[0]!.m + 1;
    const kinds = await db.query<{ id: number; klass: string; kind: string }>(`SELECT id, klass, kind FROM ${KG}.units ORDER BY id`);
    const lineKind = new Uint8Array(new SharedArrayBuffer(size));
    const lineMeta = new Uint8Array(new SharedArrayBuffer(size));
    const secIdx = new Int32Array(new SharedArrayBuffer(size * 4));
    const renderIdx = new Int32Array(new SharedArrayBuffer(size * 4)).fill(-1);
    let nRender = 0, nSec = 0;
    for (const r of kinds.rows) {
      if (r.klass === "blank") lineKind[r.id] = LINE.blank;
      else if (r.kind === "glossary") lineKind[r.id] = LINE.gloss;
      else if (r.klass === "render") {
        lineKind[r.id] = LINE.render;
        renderIdx[r.id] = nRender++;
      } else {
        lineKind[r.id] = LINE.member;
        lineMeta[r.id] = META_OF_KIND[r.kind as LineKind];
        if (lineMeta[r.id] === META.h1 || lineMeta[r.id] === META.h2) secIdx[r.id] = ++nSec;
      }
    }
    if (nSec > MAX_SECTIONS) throw new Error(`h1／h2 共 ${nSec} 個，超過版面節點編碼的上限 ${MAX_SECTIONS}`);
    const genOf = new Int32Array(new SharedArrayBuffer(TOPICS.length * nRender * 4));
    for (const [k, g] of genOfTopicUnit) genOf[Math.floor(k / TU) * nRender + renderIdx[k % TU]!] = g;
    // 頭行（版面的角色區塊）：星曜槽位只取一個角色宮的渲染行（區塊標題），或第一個星曜槽位取「某一化的星」的渲染行（四化行）
    const maxGen = Math.max(...gens.keys());
    const headRoles = new Int32Array(new SharedArrayBuffer((maxGen + 1) * 4));
    const headHua = new Int8Array(new SharedArrayBuffer(maxGen + 1)).fill(-1);
    const roleBit = new Map(SINGLE_ROLES.map((r, i) => [r.id as string, 1 << i]));
    let heads = 0, huaHeads = 0;
    for (const g of gens.values()) {
      const runs = g.slots.filter((x): x is Extract<GraphSlot, { kind: "run" }> => x.kind === "run");
      if (runs.length === 0 || !runs.every((x) => x.run.refs.every((r) => "role" in r))) continue;
      let mask = 0;
      for (const x of runs) for (const r of x.run.refs) mask |= roleBit.get((r as { role: string }).role)!;
      const pick = runs[0]!.run.pick;
      const hua = typeof pick === "object" && "huaOf" in pick ? SIHUA.findIndex((h) => h.id === pick.huaOf) : -1;
      if ((mask & (mask - 1)) !== 0 && hua < 0) continue;
      headRoles[g.id] = mask;
      headHua[g.id] = hua;
      heads++;
      if (hua >= 0) huaHeads++;
    }
    counts.layout_heads = heads;
    counts.layout_heads_hua = huaHeads;
    layoutInit = { kind: "kg-layout", norm: opt.norm, lineKind, lineMeta, secIdx, renderIdx, nRender, genOf, headRoles, headHua };
    const yr = await db.query<{ y: number }>(`SELECT DISTINCT y FROM ${opt.norm}.charts ORDER BY y`);
    years = yr.rows.map((r) => r.y);

    // ── 輸入摘要（manifest 用） ──
    const rs = await db.query<{ key: string; value: string }>(`SELECT key, value FROM ${KG}.render_stats WHERE key = 'render_units_sha256'`);
    inputs = { renderUnitsSha256: rs.rows[0]?.value ?? "", rulesSha256: await rulesDigest(db) };

    // ── 繁體對照表 ──
    const strings = new Set<string>();
    const values: RenderValues = rb.book.values;
    for (const o of [values.star, values.palace, values.hua, values.tone, values.level]) for (const s of Object.values(o)) strings.add(s as string);
    for (const g of gens.values()) {
      for (const p of g.parts) strings.add(p);
      if (g.variant && !g.variant.dropped) for (const p of g.variant.parts) strings.add(p);
      for (const s of g.slots) {
        if (s.kind === "const") strings.add(s.value);
        else if (s.kind === "switch") for (const c of s.cases) strings.add(c.value);
        else {
          strings.add(s.run.sep);
          if (s.run.mark) strings.add(s.run.mark.open).add(s.run.mark.close);
        }
      }
    }
    const traditional = [...strings].sort().map((s): [string, string] => [s, toTraditional(s)]);
    counts.traditional_strings = traditional.length;

    need = TOPICS.map((t) => new Set<number>([
      ...rulesByTopic.get(t.id)!.map(([u]) => u),
      ...[...gens.values()].filter((g) => g.topic === t.id).map((g) => -g.id),
      ...anchorSets.get(t.id)!.keys(),
      ...groupsByTopic.get(t.id)!.flatMap((g) => g.members),
    ]));
    finishTopics = (layout): Record<TopicId, GraphTopic> => {
      const out = {} as Record<TopicId, GraphTopic>;
      TOPICS.forEach((t, i) => {
        const l = layout.topics[i]!;
        counts[`order_${t.id}`] = l.order.length;
        counts[`placements_${t.id}`] = l.placements.length;
        counts[`blank_pairs_${t.id}`] = l.blankPairs.length;
        const placements = l.placements.map(([m, ps]): [number, GraphPlacement[]] => [m, ps.map(([node, c]): GraphPlacement => {
          if (c === null) return { node };
          if (c === "fallback") return { node, fallback: true };
          return c < FACT_COUNT ? { node, fact: c } : { node, member: c - memberLit(0) };
        })]);
        out[t.id] = {
          rules: rulesByTopic.get(t.id)!,
          select: groupsByTopic.get(t.id)!,
          anchors: [...anchorSets.get(t.id)!].sort((a, b) => a[0] - b[0]).map(([s, m]): [number, number[]] => [s, [...m.keys()].sort((a, b) => a - b)]),
          glossLines: glossByTopic.get(t.id)!,
          order: l.order,
          placements,
          blankAfter: l.blankAfter,
          blankPairs: l.blankPairs,
          paraBreaks: l.paraBreaks,
        };
      });
      return out;
    };
    body = {
      sources,
      terms,
      glossMaxTerms: GLOSS_MAX_TERMS,
      units: [...units.values()].sort((a, b) => a.id - b.id),
      render: { values, generators: [...gens.values()].sort((a, b) => a.id - b.id) },
      traditional,
      topics: {} as Record<TopicId, GraphTopic>,
    };
  } finally {
    await db.end();
  }
  log("INFO", MOD, `kg 讀取完成（${((Date.now() - t0) / 1000).toFixed(0)} 秒）；開始掃描 ${years.length} 個年份的讀本求版面`);
  const layout = await scanLayout(layoutInit, years, opt.workers, need, (msg) => log("INFO", MOD, msg));
  Object.assign(counts, layout.counts);
  notes.push(...layout.notes);
  body = { ...body, topics: finishTopics(layout) };
  const fact = factDictionaryDigest();
  const bytes = encodeGraph(fact, body);
  const sha = createHash("sha256").update(bytes).digest("hex");
  const manifest = {
    format: GRAPH_FORMAT,
    bytes: bytes.length,
    sha256: sha,
    factDictionary: fact,
    renderBookVersion: 2,
    inputs,
    counts: Object.fromEntries(Object.entries(counts).sort((a, b) => (a[0] < b[0] ? -1 : 1))),
    notes,
  };
  log("INFO", MOD, `編譯完成：${bytes.length} 位元組，sha256 ${sha}（${((Date.now() - t0) / 1000).toFixed(0)} 秒）`);
  for (const n of notes.slice(0, 20)) log("WARN", MOD, n);
  return { bytes, manifest };
}

export async function runKgCompile(opt: { norm: string; workers: number; out?: string | undefined }): Promise<number> {
  const out = opt.out ? path.resolve(opt.out) : DEFAULT_GRAPH_PATH;
  const { bytes, manifest } = await compileGraph(opt);
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, bytes);
  writeFileSync(manifestPathOf(out), JSON.stringify({ file: path.basename(out), ...manifest }, null, 1) + "\n");
  log("INFO", MOD, `寫入 ${path.basename(out)} 與 ${path.basename(manifestPathOf(out))}`);
  log("INFO", MOD, `數量：${JSON.stringify(manifest.counts)}`);
  return 0;
}
