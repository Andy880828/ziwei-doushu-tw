// 圖譜載入（P2-3e）：圖譜檔的位元組 → 記憶體內的查詢結構。純函式：不讀檔、不讀時鐘、不讀環境變數，讀檔由呼叫端（api）負責。
//
// 載入時做的檢查（任何一項不過就丟錯，不降級）：
//   - 檔頭、格式版本、本體長度與 sha256（format.ts 的 decodeGraph）；
//   - 編譯時的事實字典摘要＝目前程式碼的字典摘要（條件都是整數 id，字典一變 id 就變）；
//   - 本體裡引用的單元、產生器、術語、版面節點都存在；每個版面節點恰好屬於一個成員；繁體對照表涵蓋渲染用到的每個字串；
//     〔词义〕術語上限與程式碼相同。
import { createHash } from "node:crypto";
import { TOPICS, type TopicId } from "@ziwei/domain";
import { FACT_COUNT, FACT_NAMES, factName } from "../facts/vocabulary.ts";
import { FactBits } from "../render/bits.ts";
import type { DnfNames, RenderBook, RenderGenerator, RenderValues, SlotExpr } from "../render/book.ts";
import { prepareBook, type Dnf, type PreparedBook, type PreparedGenerator } from "../render/render.ts";
import { SEQ_END, SEQ_START, decodeGraph, type DnfIds, type GraphPlacement, type GraphGenerator, type GraphHeader, type GraphSlot, type GraphSource, type GraphUnit } from "./format.ts";
import { GLOSS_MAX_TERMS } from "./layout.ts";

let digestMemo: string | null = null;
/** 目前程式碼的事實字典摘要：sha256(FACT_NAMES 以換行串接)。與 test/facts.test.ts 釘住的值同一個算法。 */
export function factDictionaryDigest(): { count: number; digest: string } {
  digestMemo ??= createHash("sha256").update(FACT_NAMES.join("\n")).digest("hex");
  return { count: FACT_COUNT, digest: digestMemo };
}

export interface PreparedSelectRule {
  rank: number;
  cap: number;
  kind: "natural" | "depends";
  natural: Dnf | null;
  depends: readonly number[] | null;
}
/** 一個版面節點的佔位條件（fact：-1＝不看事實；member：null＝不看成員） */
export interface PreparedPlacement {
  node: number;
  fact: number;
  member: number | null;
  fallback: boolean;
}
export interface PreparedTopic {
  rules: readonly { unit: number; dnf: Dnf }[];
  groups: readonly { key: string; members: readonly number[]; rules: ReadonlyMap<number, PreparedSelectRule> }[];
  anchors: readonly { id: number; anchors: readonly number[] }[];
  /** 「術語序列（逗號串接）」→〔词义〕單元 id */
  gloss: ReadonlyMap<string, number>;
  /** 只有一個無條件節點的成員 → 節點序號 */
  single: ReadonlyMap<number, number>;
  /** 有多個節點或有條件的成員 → 佔位（依節點序號排） */
  multi: ReadonlyMap<number, readonly PreparedPlacement[]>;
  /** 節點 → 空行數（開頭以 SEQ_START 當前一個節點） */
  blankAfter: ReadonlyMap<number, number>;
  /** 「前節點,後節點」→ 空行數 */
  blankPairs: ReadonlyMap<string, number>;
  /** 段落切點「前節點,後節點」 */
  paraBreaks: ReadonlySet<string>;
}

export interface PreparedGen {
  meta: GraphGenerator;
  s: PreparedGenerator;
  t: PreparedGenerator;
  /** 去倪師版本（approved、未刪除）的簡體／繁體產生器 */
  variantS: PreparedGenerator | null;
  variantT: PreparedGenerator | null;
  /** 觸發術語：常數，或依簡體渲染行查 */
  triggersConst: readonly number[] | null;
  triggersByText: ReadonlyMap<string, readonly number[]> | null;
}

export interface KnowledgeGraph {
  header: GraphHeader;
  sources: readonly GraphSource[];
  terms: readonly string[];
  glossMaxTerms: number;
  units: ReadonlyMap<number, GraphUnit>;
  /** 〔词义〕單元 → 它解釋的術語位元遮罩 */
  glossMask: ReadonlyMap<number, number>;
  bookS: PreparedBook;
  valuesT: RenderValues;
  gens: ReadonlyMap<number, PreparedGen>;
  topics: Readonly<Record<TopicId, PreparedTopic>>;
  /** 查詢用的事實位元表（查詢是同步的，不會重入） */
  bits: FactBits;
}

const litName = (id: number): string => (id >= 0 ? factName(id) : `!${factName(~id)}`);
const toNames = (d: DnfIds): DnfNames => d.map((t) => t.map(litName));
const toDnf = (d: DnfIds): Dnf => {
  for (const t of d) for (const l of t) litName(l); // id 超出字典範圍就丟錯
  return d.map((t) => Int32Array.from(t));
};

function slotNames(s: GraphSlot, tr: (x: string) => string): SlotExpr {
  if (s.kind === "const") return { kind: "const", value: tr(s.value) };
  if (s.kind === "switch") return { kind: "switch", cases: s.cases.map((c) => ({ when: toNames(c.when), value: tr(c.value) })) };
  const r = s.run;
  return { kind: "run", run: { ...r, sep: tr(r.sep), mark: r.mark ? { by: r.mark.by, open: tr(r.mark.open), close: tr(r.mark.close) } : null } };
}

function mapValues(v: RenderValues, tr: (x: string) => string): RenderValues {
  const m = <K extends string>(o: Readonly<Partial<Record<K, string>>>): Record<K, string> => Object.fromEntries(Object.entries(o).map(([k, x]) => [k, tr(x as string)])) as Record<K, string>;
  return { star: m(v.star), palace: m(v.palace), hua: m(v.hua), tone: m(v.tone), level: m(v.level) };
}

function bookOf(gens: readonly GraphGenerator[], values: RenderValues, tr: (x: string) => string): RenderBook {
  return {
    version: 2,
    values: mapValues(values, tr),
    generators: gens.map((g): RenderGenerator => {
      const out: RenderGenerator = { id: g.id, family: g.family, topic: g.topic, parts: g.parts.map(tr), slots: g.slots.map((s) => slotNames(s, tr)), presence: toNames(g.presence) };
      if (g.select) out.select = g.select;
      return out;
    }),
  };
}

/**
 * 版面節點 → 查詢用的兩張表。每個節點恰好屬於一個成員：沒列在 placements 的成員在 order 裡只能出現一次（無條件節點）；
 * 列了的成員，order 裡它的每個節點都要恰好出現在它的佔位裡一次。
 */
function prepareNodes(
  topic: TopicId,
  order: readonly number[],
  placements: readonly (readonly [number, readonly GraphPlacement[]])[],
  member: (m: number, where: string) => number,
): { single: Map<number, number>; multi: Map<number, PreparedPlacement[]> } {
  const multi = new Map<number, PreparedPlacement[]>();
  const owner = new Map<number, number>();
  for (const [m, ps] of placements) {
    member(m, `主題 ${topic} 的佔位`);
    if (multi.has(m)) throw new Error(`主題 ${topic} 的成員 ${m} 佔位重複列出`);
    if (ps.length === 0) throw new Error(`主題 ${topic} 的成員 ${m} 佔位是空的`);
    const out: PreparedPlacement[] = [];
    for (const p of ps) {
      if (!(Number.isInteger(p.node) && p.node >= 0 && p.node < order.length) || order[p.node] !== m) throw new Error(`主題 ${topic} 的成員 ${m} 佔位指到不屬於它的節點 ${p.node}`);
      if (owner.has(p.node)) throw new Error(`主題 ${topic} 的節點 ${p.node} 被佔位兩次`);
      owner.set(p.node, m);
      if (p.fact !== undefined) factName(p.fact); // id 超出字典範圍就丟錯
      if (p.member !== undefined) member(p.member, `主題 ${topic} 成員 ${m} 的佔位條件`);
      out.push({ node: p.node, fact: p.fact ?? -1, member: p.member ?? null, fallback: p.fallback === true });
    }
    multi.set(m, out.sort((a, b) => a.node - b.node));
  }
  const single = new Map<number, number>();
  order.forEach((m, i) => {
    member(m, `主題 ${topic} 的版面次序`);
    if (multi.has(m)) {
      if (owner.get(i) !== m) throw new Error(`主題 ${topic} 的節點 ${i}（成員 ${m}）沒有列在它的佔位裡`);
      return;
    }
    if (single.has(m)) throw new Error(`主題 ${topic} 的成員 ${m} 有多個節點卻沒有佔位條件`);
    single.set(m, i);
  });
  return { single, multi };
}

export function loadGraph(bytes: Uint8Array): KnowledgeGraph {
  const { header, body } = decodeGraph(bytes);
  const dict = factDictionaryDigest();
  if (header.factDigest !== dict.digest || header.factCount !== dict.count) {
    throw new Error(`圖譜檔的事實字典與程式碼不一致：檔案 ${header.factCount} 筆 ${header.factDigest.slice(0, 12)}…，程式碼 ${dict.count} 筆 ${dict.digest.slice(0, 12)}…；請重新編譯圖譜（kg:compile）`);
  }
  if (header.renderBookVersion !== 2) throw new Error(`渲染書版本不支援：${String(header.renderBookVersion)}`);
  if (body.glossMaxTerms !== GLOSS_MAX_TERMS) throw new Error(`圖譜檔的〔词义〕術語上限 ${body.glossMaxTerms} 與程式碼的 ${GLOSS_MAX_TERMS} 不同；請重新編譯圖譜（kg:compile）`);
  const trMap = new Map(body.traditional);
  const tr = (s: string): string => {
    const t = trMap.get(s);
    if (t === undefined) throw new Error(`繁體對照表缺字串：${JSON.stringify(s.slice(0, 40))}（圖譜檔不完整）`);
    return t;
  };
  const same = (s: string): string => s;
  const bookS = prepareBook(bookOf(body.render.generators, body.render.values, same));
  const bookT = prepareBook(bookOf(body.render.generators, body.render.values, tr));
  const byIdS = new Map(bookS.generators.map((g) => [g.id, g]));
  const byIdT = new Map(bookT.generators.map((g) => [g.id, g]));
  const nTerms = body.terms.length;
  if (nTerms > 30) throw new Error(`〔词义〕術語 ${nTerms} 個，超過位元遮罩上限 30`);
  const checkTerms = (ts: readonly number[], where: string): void => {
    for (const t of ts) if (!(Number.isInteger(t) && t >= 0 && t < nTerms)) throw new Error(`${where} 引用了不存在的術語 ${t}`);
  };
  const gens = new Map<number, PreparedGen>();
  for (const g of body.render.generators) {
    const s = byIdS.get(g.id)!, t = byIdT.get(g.id)!;
    let variantS: PreparedGenerator | null = null, variantT: PreparedGenerator | null = null;
    if (g.variant && !g.variant.dropped) {
      const v = g.variant;
      if (v.parts.length !== v.slotIdx.length + 1) throw new Error(`產生器 ${g.id} 的去倪師版本 parts 與槽位數對不上`);
      for (const i of v.slotIdx) if (!(i >= 0 && i < s.slots.length)) throw new Error(`產生器 ${g.id} 的去倪師版本引用了不存在的槽位 ${i}`);
      variantS = { ...s, parts: v.parts, slots: v.slotIdx.map((i) => s.slots[i]!) };
      variantT = { ...t, parts: v.parts.map(tr), slots: v.slotIdx.map((i) => t.slots[i]!) };
    }
    let triggersConst: readonly number[] | null = null, triggersByText: Map<string, readonly number[]> | null = null;
    if (g.triggers && "const" in g.triggers) {
      checkTerms(g.triggers.const, `產生器 ${g.id}`);
      triggersConst = g.triggers.const;
    } else if (g.triggers) {
      triggersByText = new Map(g.triggers.byText);
      for (const ts of triggersByText.values()) checkTerms(ts, `產生器 ${g.id}`);
    }
    gens.set(g.id, { meta: g, s, t, variantS, variantT, triggersConst, triggersByText });
  }
  const units = new Map<number, GraphUnit>();
  const glossMask = new Map<number, number>();
  for (const u of body.units) {
    units.set(u.id, u);
    if (u.triggers) checkTerms(u.triggers, `單元 ${u.id}`);
    if (u.glossTerms) {
      checkTerms(u.glossTerms, `單元 ${u.id}`);
      glossMask.set(u.id, u.glossTerms.reduce((m, t) => m | (1 << t), 0));
    }
  }
  const member = (m: number, where: string): number => {
    if (m < 0 ? !gens.has(-m) : !units.has(m)) throw new Error(`${where} 引用了不存在的成員 ${m}`);
    return m;
  };
  const topics = {} as Record<TopicId, PreparedTopic>;
  for (const { id: topic } of TOPICS) {
    const t = body.topics[topic];
    if (!t) throw new Error(`圖譜檔缺主題 ${topic}`);
    const { single, multi } = prepareNodes(topic, t.order, t.placements ?? [], member);
    for (const g of bookS.byTopic[topic]) if (!single.has(-g.id) && !multi.has(-g.id)) throw new Error(`主題 ${topic} 的產生器 ${g.id} 沒有版面節點`);
    const nodeIdx = (n: number, where: string): number => {
      if (n !== SEQ_START && n !== SEQ_END && !(Number.isInteger(n) && n >= 0 && n < t.order.length)) throw new Error(`主題 ${topic} 的${where}引用了不存在的版面節點 ${n}`);
      return n;
    };
    topics[topic] = {
      rules: t.rules.map(([unit, d]) => ({ unit: member(unit, `主題 ${topic} 的規則`), dnf: toDnf(d) })),
      groups: t.select.map((g) => ({
        key: g.key,
        members: g.members.map((m) => member(m, `清單 ${g.key}`)),
        rules: new Map(g.rules.map((r) => [r.item, { rank: r.rank, cap: r.cap, kind: r.kind, natural: r.natural ? toDnf(r.natural) : null, depends: r.depends ?? null }])),
      })),
      anchors: t.anchors.map(([id, as]) => ({ id: member(id, `主題 ${topic} 的結構`), anchors: as.map((a) => member(a, `結構 ${id} 的錨點`)) })),
      gloss: new Map(t.glossLines.map(([ts, u]) => {
        checkTerms(ts, `主題 ${topic} 的〔词义〕`);
        if (!glossMask.has(u)) throw new Error(`主題 ${topic} 的〔词义〕對到不是〔词义〕的單元 ${u}`);
        return [ts.join(","), u];
      })),
      single,
      multi,
      blankAfter: new Map(t.blankAfter.map(([a, n]) => [nodeIdx(a, "空行模型"), n])),
      blankPairs: new Map(t.blankPairs.map(([a, b, n]) => [`${nodeIdx(a, "空行模型")},${nodeIdx(b, "空行模型")}`, n])),
      paraBreaks: new Set((t.paraBreaks ?? []).map(([a, b]) => `${nodeIdx(a, "段落切點")},${nodeIdx(b, "段落切點")}`)),
    };
  }
  return { header, sources: body.sources, terms: body.terms, glossMaxTerms: body.glossMaxTerms, units, glossMask, bookS, valuesT: bookT.values, gens, topics, bits: new FactBits() };
}
