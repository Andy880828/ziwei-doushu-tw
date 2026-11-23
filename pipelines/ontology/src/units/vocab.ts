// 樣板化用的辨識表。星、宮、五行局、亮度、四化、干支一律從 @ziwei/domain 取上游名（簡體），
// 這裡只補 v4 自己多出來的寫法（宮名別稱、亮度的兩字寫法），每筆附理由。
import { BRANCHES, BRIGHTNESSES, PALACES, SIHUA, STAR_LIST, STEMS, WUXING_JU, type BrightnessId, type PalaceId } from "@ziwei/domain";

/**
 * v4 斷語裡出現、但不是上游宮名的寫法 → 對應的宮。
 * 交友：v4 把仆役宫也寫成「交友」（P2-3a 樣板普查的遮罩規則就含這一筆，6,101 個樣板以此為準）。
 */
export const V4_PALACE_ALIASES: Readonly<Record<string, PalaceId>> = { 交友: "puyi" };

/**
 * v4 括號內亮度的兩字寫法 → 代表的 7 級亮度（取最亮的那級，只供槽位辨識；不是亮度規則）。
 * 庙旺、落陷是 v4 的粗分標籤；平和、得地是古籍寫法。單字寫法直接取 domain 的 BRIGHTNESSES。
 */
export const V4_BRIGHTNESS_ALIASES: Readonly<Record<string, BrightnessId>> = { 庙旺: "miao", 落陷: "xian", 平和: "ping", 得地: "de" };

const byLengthDesc = (a: string, b: string): number => b.length - a.length;

/** 星名（70 顆，上游名），長的在前，讓「天空」不會被「天」之類的短名搶先（最長匹配）。 */
export const STAR_NAMES: readonly string[] = STAR_LIST.map((s) => s.upstream).sort(byLengthDesc);

/** 宮名（上游 12 宮＋v4 別稱）。命宫已含「宫」字，其餘可後接「宫」。順序照 PALACES，與 P2-3a 原型一致。 */
export const PALACE_NAMES: readonly string[] = [...PALACES.map((p) => p.upstream), ...Object.keys(V4_PALACE_ALIASES)];

export const JU_NAMES: readonly string[] = WUXING_JU.map((j) => j.upstream);

/**
 * 亮度寫法，順序決定交替的優先序：兩字寫法在前，單字在後。
 * 原型（templates.py）的順序是 庙旺|落陷|平和|庙|旺|得地|得|利|平|不|陷；
 * 因為兩側都要求括號，同一位置只有一種寫法能成立，順序不影響結果，這裡改成「兩字優先」的通則。
 */
export const BRIGHTNESS_WORDS: readonly string[] = [...Object.keys(V4_BRIGHTNESS_ALIASES), ...BRIGHTNESSES.map((b) => b.upstream)];

export const SIHUA_CHARS: readonly string[] = SIHUA.map((h) => h.upstream);
export const STEM_CHARS: readonly string[] = STEMS.map((s) => s.upstream);
export const BRANCH_CHARS: readonly string[] = BRANCHES.map((b) => b.upstream);

export function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function alternation(words: readonly string[]): string {
  return words.map(escapeRe).join("|");
}
