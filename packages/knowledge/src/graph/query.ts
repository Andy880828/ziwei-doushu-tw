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
//   6. 版面：依編譯期由全量讀本求出的次序排列；行與行之間的空行數查空行模型。
//   7. 〔词义〕：每段（連續的內文行）依行序串起各行觸發的術語，扣掉前面已解釋過的，取前 glossMaxTerms 個，
//      查（主題, 術語序列）對應的〔词义〕行，接在段後。
import { SIHUA, STAR_IDS, STEMS, TOPICS, type SihuaId, type StarId, type TopicId } from "@ziwei/domain";
import type { NatalChart, Ymd } from "@ziwei/engine";
import { extractFacts, type ChartFacts } from "../facts/extract.ts";
import { tryFactId } from "../facts/vocabulary.ts";
import type { FactBits } from "../render/bits.ts";
import { STAR_ORDER_BY_STEM } from "../render/order.ts";
import { evalDnf, renderGenerator, type PreparedGenerator } from "../render/render.ts";
import { SEQ_START, type LineMeta, type NcClass } from "./format.ts";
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
  items: ReadingItem[];
  /** 查詢中遇到、但沒有讓整個查詢失敗的問題（例如渲染產生器沒有成立的槽位值）。正常情況是空陣列 */
  issues: string[];
}

interface Entry {
  member: number;
  meta: LineMeta;
  rank: number;
  /** 用去倪師版本 */
  variant: boolean;
  blank: number;
  textS?: string;
  textT?: string;
}

const TOPIC_IDS: ReadonlySet<string> = new Set(TOPICS.map((t) => t.id));

const isBoundary = (m: LineMeta, level: LineMeta): boolean =>
  m === "h1" || m === "h2" || m === "hr" || (m === "h3" && (level === "h3" || level === "intro" || level === "glossary" || level === "quote"));

/**
 * 結構行在版面裡的範圍內有幾行內文（同 pipelines units/scan.ts 的 scopeOf；空行以 entries[q].blank 表示「q 前面有空行」）。
 * 只用在倪師層關閉後判斷孤立的結構行。
 */
export function scopeDepCount(es: readonly { meta: LineMeta; blank: number }[], p: number): number {
  const m = es[p]!.meta;
  let n = 0;
  if (m === "h1" || m === "h2" || m === "h3") {
    for (let q = p + 1; q < es.length && !isBoundary(es[q]!.meta, m); q++) if (es[q]!.meta === "dep") n++;
    return n;
  }
  if (m === "hr") {
    for (let q = p + 1; q < es.length && es[q]!.meta !== "hr" && es[q]!.meta !== "h1"; q++) if (es[q]!.meta === "dep") n++;
    return n;
  }
  if (m === "quote") {
    for (let q = p - 1; q >= 0 && !isBoundary(es[q]!.meta, m); q--) if (es[q]!.meta === "dep") n++;
    for (let q = p + 1; q < es.length && !isBoundary(es[q]!.meta, m); q++) if (es[q]!.meta === "dep") n++;
    return n;
  }
  const step = m === "glossary" ? -1 : 1;
  // 中間有空行就停：往後看 q 自己的 blank；往前看 q+1 的 blank
  const blankBetween = (q: number): boolean => (step === 1 ? es[q]!.blank > 0 : es[q + 1]!.blank > 0);
  for (let q = p + step; q >= 0 && q < es.length; q += step) {
    if (blankBetween(q) || isBoundary(es[q]!.meta, m)) break;
    if (es[q]!.meta === "dep") n++;
  }
  if (n > 0) return n;
  for (let q = p + step; q >= 0 && q < es.length; q += step) {
    if (isBoundary(es[q]!.meta, m)) break;
    if (es[q]!.meta === "dep") n++;
  }
  return n;
}

// 星序重排用：年干事實、（化 → [星, c.hua.<星>.<化> 事實]）
const C_YSTEM = STEMS.map((x) => tryFactId(`c.ystem.${x.id}`) ?? -1);
const HUA_STARS: ReadonlyMap<SihuaId, readonly (readonly [StarId, number])[]> = new Map(
  SIHUA.map((h) => [h.id, STAR_IDS.flatMap((st): [StarId, number][] => {
    const id = tryFactId(`c.hua.${st}.${h.id}`);
    return id === undefined ? [] : [[st, id]];
  })]),
);
/** 帶某一化的那顆星在宮內星序的位置；沒有（不該發生）回傳很大的數 */
function starKey(bits: FactBits, h: SihuaId): number {
  const stem = C_YSTEM.findIndex((id) => id >= 0 && bits.has(id));
  const hit = HUA_STARS.get(h)!.find(([, id]) => bits.has(id));
  if (stem < 0 || !hit) return Number.MAX_SAFE_INTEGER;
  return STAR_ORDER_BY_STEM[stem]!.indexOf(hit[0]);
}

function blankOf(tp: PreparedTopic, prev: number, next: number): number {
  return tp.blankPairs.get(`${prev},${next}`) ?? tp.blankAfter.get(prev) ?? 0;
}

function setBlanks(tp: PreparedTopic, es: Entry[]): void {
  for (let i = 0; i < es.length; i++) es[i]!.blank = blankOf(tp, i === 0 ? SEQ_START : es[i - 1]!.member, es[i]!.member);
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
    let es: Entry[] = [];
    const drop = new Set<Entry>();
    const add = (m: number, meta: LineMeta): void => {
      const rank = tp.rank.get(m);
      if (rank === undefined) issues.push(`成員 ${m} 沒有版面次序，排在最後`);
      const e: Entry = { member: m, meta, rank: rank ?? Number.MAX_SAFE_INTEGER, variant: false, blank: 0 };
      if (!opts.niLayer) {
        const d = ncDecision(g, m);
        if (d === "drop") drop.add(e);
        e.variant = d === "variant";
      }
      es.push(e);
    };
    for (const m of present) add(m, m < 0 ? "dep" : g.units.get(m)!.meta);
    for (const s of structs) add(s, g.units.get(s)!.meta);
    es.sort((a, b) => a.rank - b.rank || a.member - b.member);
    if (tp.starSorted.size > 0) {
      for (let i = 0; i < es.length; ) {
        if (!tp.starSorted.has(es[i]!.member)) {
          i++;
          continue;
        }
        let j = i;
        while (j < es.length && tp.starSorted.has(es[j]!.member)) j++;
        if (j - i > 1) {
          const block = es.slice(i, j).map((e) => ({ e, k: starKey(bits, tp.starSorted.get(e.member)!) }));
          block.sort((x, y) => x.k - y.k || x.e.rank - y.e.rank);
          block.forEach((x, n) => (es[i + n] = x.e));
        }
        i = j;
      }
    }
    setBlanks(tp, es);
    if (!opts.niLayer) {
      // 開啟時範圍內有內文、過濾後一行都不剩的結構行才拿掉。開啟時就沒有內文的（版面次序近似造成，見 kg-check 的報告）
      // 不是倪師層造成的，留著，不讓開關默默多刪東西。
      const hadDeps = new Set<Entry>();
      es.forEach((e, i) => {
        if (e.meta !== "dep" && scopeDepCount(es, i) > 0) hadDeps.add(e);
      });
      es = es.filter((e) => !drop.has(e));
      setBlanks(tp, es);
      for (let changed = true; changed; ) {
        changed = false;
        for (let i = 0; i < es.length; i++) {
          if (es[i]!.meta === "dep" || !hadDeps.has(es[i]!) || scopeDepCount(es, i) > 0) continue;
          es.splice(i, 1);
          changed = true;
          break;
        }
        if (changed) setBlanks(tp, es);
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
      const next = out[i + 1];
      if (next && next.meta === "dep" && next.blank === 0) continue; // 段落還沒結束
      // 段落＝往前連續、中間沒有空行的內文行
      let from = i;
      while (from > 0 && out[from - 1]!.meta === "dep" && out[from]!.blank === 0) from--;
      const seq: number[] = [];
      let seen = before;
      for (let j = from; j <= i && seq.length < g.glossMaxTerms; j++) {
        for (const t of triggersOf(out[j]!)) {
          if ((seen >> t) & 1) continue;
          seen |= 1 << t;
          seq.push(t);
          if (seq.length === g.glossMaxTerms) break;
        }
      }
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
      withGloss.push({ member: gu, meta: "glossary", rank: e.rank, variant, blank: 0 });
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
