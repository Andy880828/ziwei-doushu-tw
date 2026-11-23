// 樣板化的唯一決定點：一行 → 樣板＋槽位值，以及反方向的還原（fill）。
//
// 遮罩規則照 P2-3a 原型（templates.py）的順序逐趟套用：星 → 五行局 → 宮 → 括號內亮度 → 四化 → 干支 → 數字 → 星名串列。
// 後一趟看得到前一趟留下的槽位（星名串列就是由「星槽位＋分隔符」組成），所以要照順序，不能合併成一個大正規式。
//
// 實作：工作字串裡的槽位用私用區字元（每種一個）佔位，另以陣列依出現順序記槽位的原文；
// 每一趟只在比對到的範圍內消耗舊槽位，因此槽位順序永遠等於它在原行中的位置順序，還原時依序填回即可。
//
// 行先以 Python `str.strip()` 的口徑去頭尾空白（與普查、原型一致），頭尾空白另存，還原時接回。
import { pyStrip } from "../text.ts";
import { alternation, BRANCH_CHARS, BRIGHTNESS_WORDS, JU_NAMES, PALACE_NAMES, SIHUA_CHARS, STAR_NAMES, STEM_CHARS } from "./vocab.ts";

/** 槽位種類。值都是原文（簡體）的子字串。 */
export const SLOT_KINDS = {
  S: { marker: "", label: "星" },
  J: { marker: "", label: "五行局" },
  P: { marker: "", label: "宮" },
  B: { marker: "", label: "亮度" },
  H: { marker: "", label: "四化" },
  GZ: { marker: "", label: "干支" },
  N: { marker: "", label: "數字" },
  "S*": { marker: "", label: "星名串列" },
} as const;
export type SlotKind = keyof typeof SLOT_KINDS;
export const SLOT_KIND_IDS = Object.keys(SLOT_KINDS) as SlotKind[];

const MARKER_TO_KIND = new Map<string, SlotKind>(SLOT_KIND_IDS.map((k) => [SLOT_KINDS[k].marker, k]));
const M = (k: SlotKind): string => SLOT_KINDS[k].marker;
/** 原文裡不可出現的字元：私用區佔位字元。出現就拒絕樣板化（否則還原不唯一）。 */
const MARKER_RE = /[-]/u;
/** 顯示形式的槽位記號，例 `{S}`。原文裡若出現同樣字串就拒絕樣板化（否則還原不唯一）。 */
const PLACEHOLDER_RE = /\{(S\*|S|J|P|B|H|GZ|N)\}/gu;

interface Pass {
  kind: SlotKind;
  re: RegExp;
}

const PASSES: readonly Pass[] = [
  { kind: "S", re: new RegExp(alternation(STAR_NAMES), "gu") },
  { kind: "J", re: new RegExp(alternation(JU_NAMES), "gu") },
  { kind: "P", re: new RegExp(`(?:${alternation(PALACE_NAMES)})宫?`, "gu") },
  // 原型是 `([\[（(【])(亮度)([\]）)】])` 再把括號放回去；改成前後環視，只把亮度字本身當槽位，結果相同。
  { kind: "B", re: new RegExp(`(?<=[\\[（(【])(?:${alternation(BRIGHTNESS_WORDS)})(?=[\\]）)】])`, "gu") },
  { kind: "H", re: new RegExp(`化[${SIHUA_CHARS.join("")}]`, "gu") },
  { kind: "GZ", re: new RegExp(`[${STEM_CHARS.join("")}][${BRANCH_CHARS.join("")}]`, "gu") },
  // Python 3 的 `\d` 對 str 是 Unicode 十進位數字（Nd），不只 ASCII；照原型口徑用 \p{Nd}。
  { kind: "N", re: /\p{Nd}+/gu },
  // 原型：\{S\}(?:(?:\{B\})?[、，,/／+＋](?:\{S\})(?:\{H\})?(?:\{B\})?)+
  { kind: "S*", re: new RegExp(`${M("S")}(?:(?:${M("B")})?[、，,/／+＋](?:${M("S")})(?:${M("H")})?(?:${M("B")})?)+`, "gu") },
];

function applyPass(work: string, vals: readonly string[], p: Pass): [string, string[]] {
  let out = "";
  const next: string[] = [];
  let vi = 0;
  let last = 0;
  const marker = M(p.kind);
  const copyLiteral = (seg: string): void => {
    for (const ch of seg) if (MARKER_TO_KIND.has(ch)) next.push(vals[vi++]!);
    out += seg;
  };
  for (const m of work.matchAll(p.re)) {
    copyLiteral(work.slice(last, m.index));
    let orig = "";
    for (const ch of m[0]) orig += MARKER_TO_KIND.has(ch) ? vals[vi++]! : ch;
    next.push(orig);
    out += marker;
    last = m.index + m[0].length;
  }
  copyLiteral(work.slice(last));
  return [out, next];
}

export interface Slot {
  kind: SlotKind;
  /** 原文（簡體）子字串 */
  value: string;
}

export interface Templated {
  /** 頭部空白（Python strip 口徑） */
  lead: string;
  /** 樣板的顯示形式：槽位寫成 `{S}`、`{P}`…，其餘是原文 */
  template: string;
  /** 依出現順序的槽位 */
  slots: Slot[];
  /** 尾部空白 */
  trail: string;
}

/** 把一行拆成樣板與槽位。原文含私用區佔位字元或 `{S}` 這類記號時丟錯（還原會不唯一）。 */
export function templatize(line: string): Templated {
  if (MARKER_RE.test(line)) throw new Error(`行內含私用區佔位字元，無法樣板化：${JSON.stringify(line.slice(0, 80))}`);
  if (new RegExp(PLACEHOLDER_RE.source, "u").test(line)) throw new Error(`行內含槽位記號字串，無法樣板化：${JSON.stringify(line.slice(0, 80))}`);
  const body = pyStrip(line);
  const start = line.indexOf(body);
  const lead = body.length === 0 ? line : line.slice(0, start);
  const trail = body.length === 0 ? "" : line.slice(start + body.length);
  let work = body;
  let vals: string[] = [];
  for (const p of PASSES) [work, vals] = applyPass(work, vals, p);
  const slots: Slot[] = [];
  let template = "";
  let vi = 0;
  for (const ch of work) {
    const k = MARKER_TO_KIND.get(ch);
    if (k === undefined) template += ch;
    else {
      template += `{${k}}`;
      slots.push({ kind: k, value: vals[vi++]! });
    }
  }
  return { lead, template, slots, trail };
}

/** 樣板的槽位種類序列（依出現順序）。 */
export function templateSlotKinds(template: string): SlotKind[] {
  return [...template.matchAll(PLACEHOLDER_RE)].map((m) => m[1] as SlotKind);
}

/** 還原：樣板依序填回槽位值，接回頭尾空白。槽位數或種類對不上就丟錯。 */
export function fill(t: Templated): string {
  let i = 0;
  const body = t.template.replace(PLACEHOLDER_RE, (_m, kind: string) => {
    const s = t.slots[i++];
    if (s === undefined || s.kind !== kind) throw new Error(`槽位對不上：樣板第 ${i} 個是 ${kind}，值是 ${s?.kind ?? "（缺）"}`);
    return s.value;
  });
  if (i !== t.slots.length) throw new Error(`槽位多出 ${t.slots.length - i} 個`);
  return t.lead + body + t.trail;
}
