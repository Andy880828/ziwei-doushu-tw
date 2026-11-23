// 歸納的特徵空間：哪些事實建位元欄、每個主題能用哪些欄、事實與行文字的「相關性」。
//
// 欄：事實字典裡扣掉單宮主題角色（t.<主題>.<self|opp|triA|triB|jiaL|jiaR>.*）以外的全部事實。
// 單宮角色只是 p.<宮>.* 的別名（P2-3b 決策 3，facts.test 釘住），建欄只會讓特徵空間重複、規則有兩種寫法；
// 多宮角色（sf、ot）帶新資訊（合併與加總），要建。
import { BRANCHES, PALACES, STAR_LIST, TOPICS, type BranchId, type PalaceId, type StarId, type TopicId } from "@ziwei/domain";
import { FACT_COUNT, FACT_NAMES, SINGLE_ROLES } from "@ziwei/knowledge";
import { PALACE_NAMES, V4_PALACE_ALIASES, alternation } from "../units/vocab.ts";

const SINGLE_ROLE_IDS: ReadonlySet<string> = new Set(SINGLE_ROLES.map((r) => r.id));
const TOPIC_IDS: readonly TopicId[] = TOPICS.map((t) => t.id);
const TOPIC_INDEX: ReadonlyMap<string, number> = new Map(TOPIC_IDS.map((t, i) => [t, i]));

export interface FactSpace {
  /** 欄 → 事實 id（依事實 id 遞增，所以欄序＝名稱排序） */
  colFact: Int32Array;
  /** 事實 id → 欄；不建欄的是 -1 */
  factCol: Int32Array;
  /** 欄 → 只屬於哪個主題（t.<主題>.sf|ot.*）；全盤事實是 -1 */
  colTopic: Int8Array;
}

export function buildFactSpace(): FactSpace {
  const factCol = new Int32Array(FACT_COUNT).fill(-1);
  const cols: number[] = [];
  const topics: number[] = [];
  for (let id = 0; id < FACT_COUNT; id++) {
    const parts = FACT_NAMES[id]!.split(".");
    if (parts[0] === "t") {
      if (SINGLE_ROLE_IDS.has(parts[2]!)) continue;
      topics.push(TOPIC_INDEX.get(parts[1]!)!);
    } else topics.push(-1);
    factCol[id] = cols.length;
    cols.push(id);
  }
  return { colFact: Int32Array.from(cols), factCol, colTopic: Int8Array.from(topics) };
}

// ── 規則文字的名稱（kg.rules.dnf 的元素） ──

/**
 * 否定的前綴：kg.rules.dnf 的元素是事實名稱字串，「!p.ming.star.ziwei」表示「命宮沒有紫微」。
 * 唯一決定點：induce 寫入、induce:verify 求值、相關性判斷都經過這裡。
 */
export const NEGATION_PREFIX = "!";

export interface Literal {
  fact: string;
  negated: boolean;
}

export function parseLiteral(name: string): Literal {
  if (name.startsWith(NEGATION_PREFIX)) {
    const fact = name.slice(NEGATION_PREFIX.length);
    if (fact === "" || fact.startsWith(NEGATION_PREFIX)) throw new Error(`規則文字不合法（雙重否定或空名稱）：${name}`);
    return { fact, negated: true };
  }
  return { fact: name, negated: false };
}

export function literalName(fact: string, negated: boolean): string {
  return negated ? NEGATION_PREFIX + fact : fact;
}

// ── 相關性（過擬合防護） ──

const STAR_RE = new RegExp(alternation(STAR_LIST.map((s) => s.upstream).sort((a, b) => b.length - a.length)), "gu");
const PALACE_RE = new RegExp(alternation(PALACE_NAMES), "gu");
const STAR_BY_UP: ReadonlyMap<string, StarId> = new Map(STAR_LIST.map((s) => [s.upstream, s.id]));
const PALACE_BY_UP: ReadonlyMap<string, PalaceId> = new Map<string, PalaceId>([
  ...PALACES.map((p) => [p.upstream, p.id] as [string, PalaceId]),
  ...(Object.entries(V4_PALACE_ALIASES) as [string, PalaceId][]),
]);

/** 行內出現的星、宮（槽位引導的依據）。宮名「命宫」本身含宮字，其餘宮名可後接「宫」，比對時不需要。 */
export interface LineSlots {
  stars: StarId[];
  palaces: PalaceId[];
  /** 行內以地支標的宮位（「寅宫」「（寅、卯…」），例：杀星分散的地支清單 */
  branches: BranchId[];
}

/** 地支字後面接「宫」或「、」才算（避免「子女」的子、「午时」這類誤認） */
const BRANCH_RE = new RegExp(`[${BRANCHES.map((b) => b.upstream).join("")}](?=宫|、)`, "gu");
const BRANCH_BY_UP: ReadonlyMap<string, BranchId> = new Map(BRANCHES.map((b) => [b.upstream, b.id]));

export function lineSlots(text: string): LineSlots {
  const stars = new Set<StarId>();
  const palaces = new Set<PalaceId>();
  for (const m of text.matchAll(STAR_RE)) stars.add(STAR_BY_UP.get(m[0])!);
  // 星名裡也有宮名的字（例：「天府」不含宮名，但「福德」可能出現在星名以外）；先把星名挖掉再找宮名，避免誤認
  const rest = text.replace(STAR_RE, "　");
  for (const m of rest.matchAll(PALACE_RE)) palaces.add(PALACE_BY_UP.get(m[0])!);
  const branches = new Set<BranchId>();
  for (const m of rest.matchAll(BRANCH_RE)) branches.add(BRANCH_BY_UP.get(m[0])!);
  return { stars: [...stars].sort(), palaces: [...palaces].sort(), branches: [...branches].sort() };
}

/**
 * 事實名稱裡的語意記號：以「.」「+」切開的片段。t.<主題>.* 另外補上主題宮位（它就是以那一宮為座標）。
 * 例：p.guanlu.hua.tianliang.ke → {p, guanlu, hua, tianliang, ke}；t.career.sf.star.zuofu → {…, guanlu}。
 */
export function factTokens(name: string): Set<string> {
  const out = new Set(name.split(/[.+]/));
  const parts = name.split(".");
  if (parts[0] === "t") {
    const t = TOPICS.find((x) => x.id === parts[1]);
    if (t) out.add(t.palace);
  }
  return out;
}

export type Relation = "slot" | "context" | "unrelated";

/**
 * 事實與單元的關係：
 * - slot：事實提到行內出現的星、宮或地支（槽位引導）。
 * - context：沒提到行內的星宮，但描述這個主題的宮位（p.<主題宮>.*、t.<主題>.*、c.cur.<主題宮>）。
 * - unrelated：兩者皆非，例：「天梁化科入官禄」被歸成「贪狼在父母化权∧官禄天梁」裡的「贪狼在父母化权」。
 */
export function relationOf(name: string, slots: LineSlots, topicPalace: PalaceId): Relation {
  const tok = factTokens(parseLiteral(name).fact);
  for (const s of slots.stars) if (tok.has(s)) return "slot";
  for (const p of slots.palaces) if (tok.has(p)) return "slot";
  for (const b of slots.branches) if (tok.has(b)) return "slot";
  if (tok.has(topicPalace)) return "context";
  return "unrelated";
}
