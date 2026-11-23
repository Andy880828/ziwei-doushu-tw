// 圖譜載入（P2-3e）：圖譜檔的位元組 → 記憶體內的查詢結構。純函式：不讀檔、不讀時鐘、不讀環境變數，讀檔由呼叫端（api）負責。
//
// 載入時做的檢查（任何一項不過就丟錯，不降級）：
//   - 檔頭、格式版本、本體長度與 sha256（format.ts 的 decodeGraph）；
//   - 編譯時的事實字典摘要＝目前程式碼的字典摘要（條件都是整數 id，字典一變 id 就變）；
//   - 本體裡引用的單元、產生器、術語都存在；繁體對照表涵蓋渲染用到的每個字串。
import { createHash } from "node:crypto";
import { TOPICS, type SihuaId, type TopicId } from "@ziwei/domain";
import { FACT_COUNT, FACT_NAMES, factName } from "../facts/vocabulary.ts";
import { FactBits } from "../render/bits.ts";
import type { DnfNames, RenderBook, RenderGenerator, RenderValues, SlotExpr } from "../render/book.ts";
import { prepareBook, type Dnf, type PreparedBook, type PreparedGenerator } from "../render/render.ts";
import { decodeGraph, type DnfIds, type GraphGenerator, type GraphHeader, type GraphSlot, type GraphSource, type GraphUnit } from "./format.ts";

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
export interface PreparedTopic {
  rules: readonly { unit: number; dnf: Dnf }[];
  groups: readonly { key: string; members: readonly number[]; rules: ReadonlyMap<number, PreparedSelectRule> }[];
  anchors: readonly { id: number; anchors: readonly number[] }[];
  /** 「術語序列（逗號串接）」→〔词义〕單元 id */
  gloss: ReadonlyMap<string, number>;
  rank: ReadonlyMap<number, number>;
  blankAfter: ReadonlyMap<number, number>;
  /** 「前,後」→ 空行數 */
  blankPairs: ReadonlyMap<string, number>;
  /** 依星序重排的產生器（成員鍵 → 第一個槽位取的化） */
  starSorted: ReadonlyMap<number, SihuaId>;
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

export function loadGraph(bytes: Uint8Array): KnowledgeGraph {
  const { header, body } = decodeGraph(bytes);
  const dict = factDictionaryDigest();
  if (header.factDigest !== dict.digest || header.factCount !== dict.count) {
    throw new Error(`圖譜檔的事實字典與程式碼不一致：檔案 ${header.factCount} 筆 ${header.factDigest.slice(0, 12)}…，程式碼 ${dict.count} 筆 ${dict.digest.slice(0, 12)}…；請重新編譯圖譜（kg:compile）`);
  }
  if (header.renderBookVersion !== 2) throw new Error(`渲染書版本不支援：${String(header.renderBookVersion)}`);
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
    const inOrder = new Set(t.order);
    for (const g of bookS.byTopic[topic]) if (!inOrder.has(-g.id)) throw new Error(`主題 ${topic} 的產生器 ${g.id} 沒有版面次序`);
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
      rank: new Map(t.order.map((m, i) => [member(m, `主題 ${topic} 的版面次序`), i])),
      blankAfter: new Map(t.blankAfter),
      blankPairs: new Map(t.blankPairs.map(([a, b, n]) => [`${a},${b}`, n])),
      starSorted: new Map(t.starSorted.map((m) => {
        const s0 = m < 0 ? gens.get(-m)?.meta.slots[0] : undefined;
        if (!s0 || s0.kind !== "run" || typeof s0.run.pick !== "object" || !("huaOf" in s0.run.pick)) throw new Error(`主題 ${topic} 的星序重排成員 ${m} 不是「第一個槽位取某一化的星」的產生器`);
        return [m, s0.run.pick.huaOf];
      })),
    };
  }
  return { header, sources: body.sources, terms: body.terms, glossMaxTerms: body.glossMaxTerms, units, glossMask, bookS, valuesT: bookT.values, gens, topics, bits: new FactBits() };
}
