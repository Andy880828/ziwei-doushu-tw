// 讀本查詢（P2-3e）：圖譜＋命盤事實＋主題 → 該主題的讀本（有次序的單元清單）。純函式，不讀時鐘、不做 IO，沒有文字比對。
//
// 組法（與 pipelines 的 render-verify／select-verify／units verify 驗過的語意相同，但這裡整份從零推出）：
//   1. 內容單元：kg.rules 的出現條件（DNF）。
//   2. 渲染行：渲染書的出現條件；帶 select 的是清單選句的候選。
//   3. 清單選句：每個清單依固定次序逐一決定——有選句規則的成員用規則（自然條件且「前面已保留的行數 < 上限」，或依附成員
//      至少一個保留），其餘成員照 1、2 的結果。
//   4. 結構單元（標題、引言、分隔線）：它在這個主題的任一錨點出現就出現。
//   5. 倪師層關閉時（niLayer = false）：pure 移除；mixed 有審過（approved）的去倪師版本就換上，沒有就移除。
//      清單上限在過濾「之前」算（見 queryTopic 的說明）。之後把範圍內一行內文都不剩的結構單元拿掉（不留孤立的標題）。
//   6. 版面（P2-3e2）：每個出現的成員佔它的版面節點——只有一個節點的成員直接佔；多節點的成員依佔位條件（事實成立、
//      或某個成員出現）佔其中幾個（可以不只一個：資料集裡同一行會出現兩次）。節點依編譯期由全量讀本求出的次序排列，
//      節點與節點之間的空行數查空行模型。
//   7. 〔词义〕：每段（連續的內文行；空行或段落切點分段）依行序串起各行觸發的術語，扣掉前面已解釋過的，取前 GLOSS_MAX_TERMS 個（layout.ts 的
//      predictGloss），查（主題, 術語序列）對應的〔词义〕行，接在段後。
import { TOPICS, type TopicId } from "@ziwei/domain";
import type { NatalChart, Ymd } from "@ziwei/engine";
import { extractFacts, type ChartFacts } from "../facts/extract.ts";
import { evalDnf, renderGenerator, type PreparedGenerator } from "../render/render.ts";
import { SEQ_START, type LineMeta, type NcClass } from "./format.ts";
import { META, META_OF_LINE, predictGloss, scopeOf } from "./layout.ts";
import type { KnowledgeGraph, PreparedTopic } from "./load.ts";

export interface QueryOptions {
  /** 倪師層：true＝照資料集原樣；false＝移除倪師內容（見檔頭第 5 點）。這是唯一的開關 */
  niLayer: boolean;
  /** 另外回傳簡體文字（只給驗證用；產品路徑只用繁體） */
  simplified?: boolean;
}

export type ItemCategory = "content" | "structure" | "render";

export interface ReadingItem {
  category: ItemCategory;
  /** 內容／結構：kg 單元 id；渲染：產生器 id（渲染單元不存文字，同一個產生器依命盤渲染出不同的行） */
  id: number;
  /** 繁體文字 */
  text: string;
  /** 簡體文字（只在 simplified 時有） */
  textS?: string;
  license: string;
  /** 來源 id（KnowledgeGraph.sources） */
  source: number;
  nc: NcClass;
  /** 這一行換成了審過的去倪師版本（只會在 niLayer = false 時出現） */
  ncFree: boolean;
  /** 這一行前面的空行數（版面；資料集的段落分隔） */
  blankBefore: number;
}

export interface Reading {
  topic: TopicId;
  /**
   * 照資料集的版面排好的行。**同一個單元可以出現兩次以上**（category＋id 相同、文字也相同）：資料集本來就會重複，
   * 例如 `---` 分隔線、雙星同宮段重複列出的核心論斷。要逐行呈現就照原樣用；要當集合用（引用、出處卡、以 id 建索引）
   * 的呼叫端自己以 category＋id 去重，保留第一次出現的那一項即可（重複的那幾項內容完全相同）。
   */
  items: ReadingItem[];
  /** 查詢中遇到、但沒有讓整個查詢失敗的問題（例如渲染產生器沒有成立的槽位值）。正常情況是空陣列 */
  issues: string[];
}

interface Entry {
  member: number;
  meta: LineMeta;
  /** 版面節點序號（沒有節點的成員是很大的數，排在最後） */
  node: number;
  /** 用去倪師版本 */
  variant: boolean;
  blank: number;
  textS?: string;
  textT?: string;
}

const TOPIC_IDS: ReadonlySet<string> = new Set(TOPICS.map((t) => t.id));
const NO_NODE = Number.MAX_SAFE_INTEGER;

/** 版面裡每一行（含展開的空行）的角色代碼與各項的位置，給 layout.ts 的 scopeOf 用（同一份範圍規則） */
function codesOf(es: readonly Entry[]): { ids: Uint32Array; meta: Uint8Array; at: number[] } {
  const n = es.reduce((s, e) => s + e.blank + 1, 0);
  const meta = new Uint8Array(n);
  const at: number[] = [];
  let q = 0;
  for (const e of es) {
    q += e.blank; // 空行（META.blank）
    meta.fill(META.blank, q - e.blank, q);
    at.push(q);
    meta[q++] = META_OF_LINE[e.meta];
  }
  const ids = new Uint32Array(n);
  for (let i = 0; i < n; i++) ids[i] = i;
  return { ids, meta, at };
}

/** 結構行的範圍內有沒有內文（每一項一個值；內文項一律 false） */
function scopeHasDeps(es: readonly Entry[]): boolean[] {
  const { ids, meta, at } = codesOf(es);
  return es.map((e, i) => e.meta !== "dep" && scopeOf(ids, meta, at[i]!)[0].length > 0);
}

function blankOf(tp: PreparedTopic, prev: number, next: number): number {
  return tp.blankPairs.get(`${prev},${next}`) ?? tp.blankAfter.get(prev) ?? 0;
}

function setBlanks(tp: PreparedTopic, es: Entry[]): void {
  for (let i = 0; i < es.length; i++) es[i]!.blank = blankOf(tp, i === 0 ? SEQ_START : es[i - 1]!.node, es[i]!.node);
}

/** 一個出現的成員佔哪些版面節點（見檔頭第 6 點）。沒有任何節點成立時：有 fallback 就用它，否則記問題、排在最後 */
function nodesOf(g: KnowledgeGraph, tp: PreparedTopic, m: number, present: ReadonlySet<number>, issues: string[]): number[] {
  const one = tp.single.get(m);
  if (one !== undefined) return [one];
  const ps = tp.multi.get(m);
  if (!ps) {
    issues.push(`成員 ${m} 沒有版面節點，排在最後`);
    return [NO_NODE];
  }
  const out: number[] = [];
  let fallback = -1;
  for (const p of ps) {
    if (p.fallback) {
      fallback = p.node;
      continue;
    }
    if ((p.fact < 0 || g.bits.has(p.fact)) && (p.member === null || present.has(p.member))) out.push(p.node);
  }
  if (out.length > 0) return out;
  if (fallback >= 0) return [fallback];
  issues.push(`成員 ${m} 的佔位條件都不成立，排在最後`);
  return [NO_NODE];
}

/** 一個成員在倪師層關閉時的去留：keep＝原樣保留、variant＝換去倪師版本、drop＝移除 */
function ncDecision(g: KnowledgeGraph, m: number): "keep" | "variant" | "drop" {
  if (m < 0) {
    const gen = g.gens.get(-m)!;
    if (gen.meta.nc === "none") return "keep";
    if (gen.meta.nc === "mixed" && gen.variantS) return "variant";
    return "drop";
  }
  const u = g.units.get(m)!;
  if (u.nc === "none") return "keep";
  if (u.nc === "mixed" && u.variant && !u.variant.dropped) return "variant";
  return "drop";
}

/**
 * 查一個主題的讀本。facts 由 extractFacts(命盤, asOf) 而來（asOf 是「現在」的民用日期，時區換算由呼叫端先做完）。
 *
 * 清單上限在倪師層過濾「之前」算：上限是資料集在同一份清單裡連同倪師行一起挑出來的行數；過濾後重算，
 * 會把資料集在這個位置從沒出現過的行補進來（沒有任何讀本驗證過那種組合）。先算再濾，關閉後的讀本必定是
 * 開啟時讀本的子集（去倪師版本只是換文字），可以直接比對稽核。
 */
export function queryTopic(g: KnowledgeGraph, facts: ChartFacts, topic: TopicId, opts: QueryOptions): Reading {
  if (!TOPIC_IDS.has(topic)) throw new RangeError(`不認得的主題：${String(topic)}`);
  const tp = g.topics[topic];
  const issues: string[] = [];
  const bits = g.bits;
  bits.load(facts, topic);
  try {
    // 1–3：出現
    const present = new Set<number>();
    for (const r of tp.rules) if (evalDnf(r.dnf, bits)) present.add(r.unit);
    const cand = new Set<number>();
    for (const pg of g.bookS.byTopic[topic]) {
      if (!evalDnf(pg.presence, bits)) continue;
      if (pg.select) cand.add(-pg.id);
      else present.add(-pg.id);
    }
    for (const grp of tp.groups) {
      const kept = new Set<number>();
      for (const m of grp.members) {
        const r = grp.rules.get(m);
        let pred: boolean;
        if (!r) pred = present.has(m);
        else if (r.kind === "natural") pred = (m < 0 ? cand.has(m) : evalDnf(r.natural!, bits)) && kept.size < r.cap;
        else pred = r.depends!.some((d) => kept.has(d));
        if (!pred) continue;
        kept.add(m);
        if (r) present.add(m);
      }
    }
    // 4：結構單元（錨點以過濾前的出現判斷；過濾後的孤立結構行在下面依範圍拿掉）
    const structs: number[] = [];
    for (const s of tp.anchors) if (s.anchors.some((a) => present.has(a))) structs.push(s.id);
    // 5、6：版面（先排開啟時的整份版面，倪師層關閉時再濾，才分得出「因過濾而孤立」的結構行）
    const members = new Set<number>(present);
    for (const s of structs) members.add(s);
    let es: Entry[] = [];
    const drop = new Set<Entry>();
    for (const m of members) {
      const meta: LineMeta = m < 0 ? "dep" : g.units.get(m)!.meta;
      const d = opts.niLayer ? "keep" : ncDecision(g, m);
      for (const node of nodesOf(g, tp, m, members, issues)) {
        const e: Entry = { member: m, meta, node, variant: d === "variant", blank: 0 };
        if (d === "drop") drop.add(e);
        es.push(e);
      }
    }
    es.sort((a, b) => a.node - b.node || a.member - b.member);
    setBlanks(tp, es);
    if (!opts.niLayer) {
      // 開啟時範圍內有內文、過濾後一行都不剩的結構行才拿掉；開啟時就沒有內文的不是倪師層造成的，留著，不讓開關默默多刪東西。
      const before = scopeHasDeps(es);
      const hadDeps = new Set<Entry>(es.filter((_, i) => before[i]));
      es = es.filter((e) => !drop.has(e));
      setBlanks(tp, es);
      for (let changed = true; changed; ) {
        changed = false;
        const now = scopeHasDeps(es);
        const i = es.findIndex((e, j) => e.meta !== "dep" && hadDeps.has(e) && !now[j]);
        if (i >= 0) {
          es.splice(i, 1);
          setBlanks(tp, es);
          changed = true;
        }
      }
    }
    // 渲染行的文字（簡體給觸發術語與驗證，繁體給產品）
    const out: Entry[] = [];
    for (const e of es) {
      if (e.member < 0) {
        const pg = g.gens.get(-e.member)!;
        const gs: PreparedGenerator = e.variant ? pg.variantS! : pg.s;
        const gt: PreparedGenerator = e.variant ? pg.variantT! : pg.t;
        const rs = renderGenerator(gs, g.bookS.values, bits);
        const rt = renderGenerator(gt, g.valuesT, bits);
        if (!rs.ok || !rt.ok) {
          issues.push(rs.ok ? (rt as { error: string }).error : rs.error);
          continue;
        }
        e.textS = rs.text;
        e.textT = rt.text;
      }
      out.push(e);
    }
    // 7：〔词义〕
    const withGloss: Entry[] = [];
    let before = 0;
    const triggersOf = (e: Entry): readonly number[] => {
      if (e.member >= 0) return g.units.get(e.member)!.triggers ?? [];
      const pg = g.gens.get(-e.member)!;
      return pg.triggersConst ?? pg.triggersByText?.get(e.textS!) ?? [];
    };
    for (let i = 0; i < out.length; i++) {
      const e = out[i]!;
      withGloss.push(e);
      if (e.meta !== "dep") continue;
      // 段落＝連續、中間沒有空行也沒有段落切點的內文行
      const joined = (a: Entry, b: Entry): boolean => b.meta === "dep" && b.blank === 0 && !tp.paraBreaks.has(`${a.node},${b.node}`);
      const next = out[i + 1];
      if (next && joined(e, next)) continue; // 段落還沒結束
      let from = i;
      while (from > 0 && out[from - 1]!.meta === "dep" && joined(out[from - 1]!, out[from]!)) from--;
      const seq = predictGloss(out.slice(from, i + 1), before, triggersOf);
      if (seq.length === 0) continue;
      const gu = tp.gloss.get(seq.join(","));
      if (gu === undefined) {
        issues.push(`〔词义〕查無對應行：術語序列 ${seq.map((t) => g.terms[t]).join("、")}`);
        continue;
      }
      let variant = false;
      if (!opts.niLayer) {
        const d = ncDecision(g, gu);
        if (d === "drop") continue;
        variant = d === "variant";
      }
      withGloss.push({ member: gu, meta: "glossary", node: e.node, variant, blank: 0 });
      before |= g.glossMask.get(gu)!;
    }
    // 〔词义〕接在段後：它後面那一行的空行數沿用「段尾 → 下一行」（空行模型把〔词义〕當透明）
    const items: ReadingItem[] = withGloss.map((e) => {
      if (e.member < 0) {
        const m = g.gens.get(-e.member)!.meta;
        const v = e.variant && m.variant && !m.variant.dropped ? m.variant : null;
        const it: ReadingItem = { category: "render", id: -e.member, text: e.textT!, license: v ? v.license : m.license, source: m.source, nc: e.variant ? "none" : m.nc, ncFree: e.variant, blankBefore: e.blank };
        if (opts.simplified) it.textS = e.textS!;
        return it;
      }
      const u = g.units.get(e.member)!;
      const v = e.variant && u.variant && !u.variant.dropped ? u.variant : null;
      const it: ReadingItem = { category: u.klass, id: u.id, text: v ? v.textT : u.textT, license: v ? v.license : u.license, source: u.source, nc: e.variant ? "none" : u.nc, ncFree: e.variant, blankBefore: e.blank };
      if (opts.simplified) it.textS = v ? v.textS : u.textS;
      return it;
    });
    return { topic, items, issues };
  } finally {
    bits.unload(facts, topic);
  }
}

/** 由本命盤與 asOf 查一個主題（含事實抽取）。 */
export function queryChart(g: KnowledgeGraph, chart: NatalChart, asOf: Ymd, topic: TopicId, opts: QueryOptions): Reading {
  return queryTopic(g, extractFacts(chart, asOf), topic, opts);
}
