// 單元分類的唯一決定點：行種類（版面角色）→ 單元類別（渲染／內容／結構）。
//
// 判定順序（結構單元的作用範圍見 scan.ts 的 scopeOf）：
//   1. 行種類由 strip 後的文字決定（LINE_KINDS）。標題、分隔線、引言、小標、〔词义〕＝結構單元。
//   2. 其餘的行看所屬樣板：樣板有 2 行以上（即至少一個槽位在不同行取不同值），
//      而且每個「會變」的槽位都是命盤事實 → 渲染單元。否則 → 內容單元。
//      「命盤事實」：星、宮、五行局、亮度、四化、干支、星名串列一律是；數字要看語境——
//      出處裡的集數、時間碼（《天纪》p05、第13集、00:32:58）不是命盤事實，其餘（大限歲數、煞星顆數）是。
//      只有一行的樣板沒有「會變」的槽位，槽位值等於原文的固定字，算內容。
import { isHeading, pyStrip } from "../text.ts";
import { templateSlotKinds, type SlotKind } from "./template.ts";

export const LINE_KINDS = {
  blank: { klass: "blank", label: "空行（段落分隔）" },
  h1: { klass: "structure", label: "一級標題 **【…】**" },
  h2: { klass: "structure", label: "二級標題 ## " },
  h3: { klass: "structure", label: "三級標題 ### " },
  hr: { klass: "structure", label: "分隔線 ---" },
  glossary: { klass: "structure", label: "〔词义〕名詞解釋" },
  quote_intro: { klass: "structure", label: "引言或附註（> 開頭，依附所在標題段的前後內容）" },
  colon_intro: { klass: "structure", label: "引言（▸ 或 ** 開頭、以「：」結尾）" },
  subheading: { klass: "structure", label: "小標（整行粗體）" },
  text: { klass: null, label: "一般文字（依樣板分渲染或內容）" },
} as const satisfies Record<string, { klass: UnitClass | null; label: string }>;
export type LineKind = keyof typeof LINE_KINDS;
export const LINE_KIND_IDS = Object.keys(LINE_KINDS) as LineKind[];

export const UNIT_CLASSES = ["render", "content", "structure", "blank"] as const;
export type UnitClass = (typeof UNIT_CLASSES)[number];

const COLON_INTRO = /^(?:▸ |\*\*)[^\n]*：\**$/u;
const SUBHEADING = /^(?:▍|▸)?\s*\*\*[^*\n]+\*\*$/u;

/** 行種類。輸入是原行（未 strip）。 */
export function lineKind(raw: string): LineKind {
  const t = pyStrip(raw);
  if (t === "") return "blank";
  if (isHeading(t)) return "h1";
  if (t.startsWith("## ")) return "h2";
  if (t.startsWith("### ")) return "h3";
  if (t === "---") return "hr";
  if (t.startsWith("〔词义〕")) return "glossary";
  if (/^>\s/u.test(t)) return "quote_intro";
  if (COLON_INTRO.test(t)) return "colon_intro";
  if (SUBHEADING.test(t)) return "subheading";
  return "text";
}

/** 結構單元的作用範圍分兩型：標題型（到下一個同級或更高級的邊界）與段落型（引言、小標往後；〔词义〕往前）。 */
export function isHeadingKind(k: LineKind): k is "h1" | "h2" | "h3" | "hr" {
  return k === "h1" || k === "h2" || k === "h3" || k === "hr";
}

const FACT_SLOT_KINDS: ReadonlySet<SlotKind> = new Set<SlotKind>(["S", "P", "J", "B", "H", "GZ", "S*"]);

/** 數字槽位是不是出處（集數、時間碼）：看樣板裡緊鄰的字。 */
export function isCitationNumber(template: string, slotIndex: number): boolean {
  const re = /\{(S\*|S|J|P|B|H|GZ|N)\}/gu;
  let i = -1;
  for (const m of template.matchAll(re)) {
    if (++i !== slotIndex) continue;
    const before = template.slice(Math.max(0, m.index - 1), m.index);
    const after = template.slice(m.index + m[0].length, m.index + m[0].length + 1);
    return before === "p" || before === "第" || before === ":" || after === "集" || after === ":";
  }
  throw new Error(`樣板沒有第 ${slotIndex} 個槽位`);
}

export interface TemplateVariation {
  template: string;
  /** 屬於這個樣板、且行種類是 text 的行數 */
  textLines: number;
  /** 每個槽位位置的不同值個數 */
  distinct: readonly number[];
}

export interface RenderVerdict {
  render: boolean;
  /** 判定依據（寫進報告與 kg.templates.render_basis） */
  basis: string;
}

/** 樣板層級的渲染判定。只看行種類是 text 的行。 */
export function renderVerdict(v: TemplateVariation): RenderVerdict {
  if (v.textLines < 2) return { render: false, basis: "只有一行：沒有會變的槽位" };
  const kinds = templateSlotKinds(v.template);
  const varying = kinds.map((k, i) => ({ k, i })).filter(({ i }) => (v.distinct[i] ?? 0) > 1);
  if (varying.length === 0) throw new Error(`樣板有 ${v.textLines} 行卻沒有會變的槽位（不可能）：${v.template.slice(0, 80)}`);
  const notFact = varying.filter(({ k, i }) => !(FACT_SLOT_KINDS.has(k) || (k === "N" && !isCitationNumber(v.template, i))));
  if (notFact.length > 0) return { render: false, basis: `會變的槽位含非命盤事實：${notFact.map(({ k, i }) => `#${i}${k}`).join(",")}` };
  return { render: true, basis: `會變的槽位全是命盤事實：${[...new Set(varying.map(({ k }) => k))].join(",")}` };
}

const STAR_RUN = String.raw`\{S\*?\}(?:\{H\})?(?:（\{B\}）|\[\{B\}\]|\[闲\]|（闲）)?`;
/** 家族鍵的星曜串列區段（渲染產生器 induce/render-common.ts 也用它切槽位） */
export const STAR_LIST_RE = new RegExp(`${STAR_RUN}(?:[、，,/／+＋]${STAR_RUN})*`, "gu");

/** 家族鍵：把「星＋四化＋亮度」的串列收成 {STARS}，同一種句型的各種星數變體歸成一族。只供彙總與報告。 */
export function familyKey(template: string): string {
  return template.replace(STAR_LIST_RE, "{STARS}");
}
