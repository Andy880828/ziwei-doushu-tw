// mixed 行的去倪師版本：草稿規則與機械檢查（唯一決定點；起草程式與驗證程式都用這裡）。
//
// 起草口徑（P2-4 決定，交使用者在 PHASE 審查時確認）：
//   - 刪掉倪師的歸屬與引文：「倪师说／讲／断…」、倪師原話的「」引文、《天纪》集數與時間碼出處；
//   - 只屬於倪師的論點整句刪掉，不改寫成無歸屬的一般斷語（那會把「倪師認為」改成「就是如此」，改變原意）；
//   - 其餘文字逐字保留，只做讓句子接得上的最小修補（連接詞、標點、「兩說並列」這類失去對象的話）；
//   - 刪完沒有實質內容 → dropped（關閉倪師層時與 pure 一樣整行移除）；
//   - 渲染樣板：留下的槽位不可改種類、不可換順序、不可新增；只能隨被刪的倪師片段一起刪掉。
import { NC_MARKER_RE, detectNc } from "../units/nc.ts";
import { templateSlotKinds, type SlotKind } from "../units/template.ts";

/** 草稿裡一律不可出現的字（比 NC 偵測器更嚴：任何「倪」字、沒有書名號的「天纪」都不可以）。 */
export const FORBIDDEN_RE = /倪|天纪|天紀/u;

/** 新增字詞比例的上限：草稿裡不被原文任何 3 字片段覆蓋的漢字比例。超過代表模型自己寫了新內容。 */
export const MAX_NOVEL_RATIO = 0.15;

export type TargetKind = "unit" | "template";

export interface DraftTarget {
  kind: TargetKind;
  /** unit：kg.units.id；template：kg.templates.id */
  id: number;
  /** 簡體原文，去掉頭尾空白（template 是 template_s，槽位寫成 {P}…；unit 的頭尾空白在 lead／trail，草稿接回去） */
  original: string;
  lead: string;
  trail: string;
  /** 單元類別（content／structure／render） */
  klass: string;
}

/** 送給模型的樣板寫法：槽位帶序號（{P1}、{S2}…），模型照抄序號，刪掉的槽位就不出現。 */
export function indexSlots(template: string): string {
  let i = 0;
  return template.replace(/\{(S\*|S|J|P|B|H|GZ|N)\}/gu, (_m, k: string) => `{${k}#${++i}}`);
}

const INDEXED_RE = /\{(S\*|S|J|P|B|H|GZ|N)#(\d+)\}/gu;

export interface SlotParse {
  /** 換回一般寫法（{P}）的樣板 */
  template: string;
  /** 留下的槽位在原樣板的 0 起算位置 */
  slotMap: number[];
  problems: string[];
}

/** 把模型回來的帶序號樣板換回一般寫法，並檢查槽位：種類與原樣板相同、序號嚴格遞增、沒有新增。 */
export function parseIndexedSlots(draft: string, originalTemplate: string): SlotParse {
  const kinds = templateSlotKinds(originalTemplate);
  const problems: string[] = [];
  const slotMap: number[] = [];
  if (/\{(S\*|S|J|P|B|H|GZ|N)\}/u.test(draft)) problems.push("槽位沒有序號（不認得的大括號記號）");
  const template = draft.replace(INDEXED_RE, (_m, k: string, n: string) => {
    const idx = Number(n) - 1;
    if (kinds[idx] === undefined) problems.push(`槽位 #${n} 不存在於原樣板`);
    else if (kinds[idx] !== (k as SlotKind)) problems.push(`槽位 #${n} 種類是 ${kinds[idx]}，草稿寫成 ${k}`);
    if (slotMap.length > 0 && idx <= slotMap.at(-1)!) problems.push(`槽位 #${n} 順序改變或重複`);
    slotMap.push(idx);
    return `{${k}}`;
  });
  if (/\{[^}]*\}/u.test(template.replace(/\{(S\*|S|J|P|B|H|GZ|N)\}/gu, ""))) problems.push("草稿裡有不認得的大括號記號");
  return { template, slotMap, problems };
}

/** 倪師的稱呼（引文歸屬用）。 */
const NI_NAME_RE = /倪师|倪海厦|倪氏/gu;
/** 引文前後出現這些字，代表引的是書（《全书》、古书、赋…），不是倪師。 */
const BOOK_CUE_RE = /《|书|赋|卷|诀|经/u;
/** 引文後緊接的倪師出處：（倪海厦《天纪》…）、〔倪海厦…〕、——《天纪》… */
const NI_CITE_AFTER_RE = /^\s?(?:[（〔(]\s?(?:倪海厦|倪师|《天纪》|天纪》)|——\s?《天纪》)/u;

/**
 * 原文裡屬於倪師的「」引文（啟發式；草稿不可原樣帶著它們）。判定：
 *   - 引文後緊接括號裡的倪師出處（（倪海厦《天纪》…）、〔倪海厦…〕、——《天纪》）；或
 *   - 同一句裡，前面 20 字內有倪師的稱呼，中間沒有書名號或「书／赋／卷／诀／经」；或
 *   - 緊接在上一個倪師引文之後（中間 6 字內、沒有書的線索），例：倪师说「A」，又说「B」。
 */
export function niQuotes(original: string): string[] {
  const out: string[] = [];
  const sentences = original.match(/[^。！？；]*[。！？；]?/gu) ?? [];
  for (const s of sentences) {
    if (!NC_MARKER_RE.test(s)) continue;
    const names = [...s.matchAll(NI_NAME_RE)].map((m) => m.index! + m[0].length);
    let prevEnd = -1;
    for (const m of s.matchAll(/「([^」]{4,})」/gu)) {
      const at = m.index!;
      const end = at + m[0].length;
      const after = NI_CITE_AFTER_RE.test(s.slice(end));
      const name = names.filter((n) => n <= at).at(-1);
      const byName = name !== undefined && at - name <= 20 && !BOOK_CUE_RE.test(s.slice(name, at));
      const chained = prevEnd >= 0 && at - prevEnd <= 6 && !BOOK_CUE_RE.test(s.slice(prevEnd, at));
      if (after || byName || chained) {
        out.push(m[1]!);
        prevEnd = end;
      } else prevEnd = -1;
    }
  }
  return out;
}

/** 草稿中不被原文任何 3 字片段（含標點，槽位記號除外）覆蓋的漢字比例。 */
export function novelRatio(draft: string, original: string): number {
  const norm = (x: string): string[] => [...x.replace(/\{[^}]*\}/gu, "〓")];
  const o = norm(original);
  const grams = new Set<string>();
  for (let i = 0; i + 3 <= o.length; i++) {
    const g = o.slice(i, i + 3).join("");
    if (!g.includes("〓")) grams.add(g);
  }
  const d = norm(draft);
  const hit = new Uint8Array(d.length);
  for (let i = 0; i + 3 <= d.length; i++) {
    const g = d.slice(i, i + 3).join("");
    if (!g.includes("〓") && grams.has(g)) hit.fill(1, i, i + 3);
  }
  let total = 0;
  let novel = 0;
  d.forEach((ch, i) => {
    if (!/[㐀-鿿]/u.test(ch)) return;
    total++;
    if (!hit[i]) novel++;
  });
  return total === 0 ? 0 : novel / total;
}

export interface DraftCheck {
  ok: boolean;
  problems: string[];
  /** 換回一般寫法的草稿（template 的槽位已去序號） */
  draft: string;
  slotMap: number[] | null;
  novelRatio: number;
}

/** 一份草稿的全部機械檢查。dropped 時草稿必須是空字串。 */
export function checkDraft(t: DraftTarget, rawDraft: string, dropped: boolean): DraftCheck {
  const problems: string[] = [];
  let draft = rawDraft;
  let slotMap: number[] | null = null;
  if (t.kind === "template") {
    const p = parseIndexedSlots(rawDraft, t.original);
    draft = p.template;
    slotMap = p.slotMap;
    problems.push(...p.problems);
  } else if (/\{(S\*|S|J|P|B|H|GZ|N)(#\d+)?\}/u.test(rawDraft)) problems.push("內容單元的草稿出現槽位記號");
  if (dropped) {
    if (draft.trim() !== "") problems.push("標了 dropped，草稿卻不是空的");
  } else {
    if (draft.trim() === "") problems.push("草稿是空的但沒有標 dropped");
    if (detectNc(draft) !== "none") problems.push(`NC 偵測器判為 ${detectNc(draft)}`);
    if (FORBIDDEN_RE.test(draft)) problems.push("草稿含「倪」或「天纪」");
    for (const q of niQuotes(t.original)) if (draft.includes(q)) problems.push(`草稿保留了倪師引文「${q.slice(0, 20)}」`);
  }
  const nr = dropped ? 0 : novelRatio(draft, t.original);
  if (nr > MAX_NOVEL_RATIO) problems.push(`新增字詞比例 ${(nr * 100).toFixed(1)}% 超過 ${MAX_NOVEL_RATIO * 100}%`);
  return { ok: problems.length === 0, problems, draft, slotMap, novelRatio: nr };
}
