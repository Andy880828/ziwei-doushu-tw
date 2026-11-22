// 天干、地支與六十甲子。序號一律從 0 起算：甲=0、子=0、甲子=0。
// 純函式、無 IO。

export const STEMS = [
  { id: "jia", name: "甲", upstream: "甲" },
  { id: "yi", name: "乙", upstream: "乙" },
  { id: "bing", name: "丙", upstream: "丙" },
  { id: "ding", name: "丁", upstream: "丁" },
  { id: "wu", name: "戊", upstream: "戊" },
  { id: "ji", name: "己", upstream: "己" },
  { id: "geng", name: "庚", upstream: "庚" },
  { id: "xin", name: "辛", upstream: "辛" },
  { id: "ren", name: "壬", upstream: "壬" },
  { id: "gui", name: "癸", upstream: "癸" },
] as const;

export const BRANCHES = [
  { id: "zi", name: "子", upstream: "子" },
  { id: "chou", name: "丑", upstream: "丑" },
  { id: "yin", name: "寅", upstream: "寅" },
  { id: "mao", name: "卯", upstream: "卯" },
  { id: "chen", name: "辰", upstream: "辰" },
  { id: "si", name: "巳", upstream: "巳" },
  { id: "wu", name: "午", upstream: "午" },
  { id: "wei", name: "未", upstream: "未" },
  { id: "shen", name: "申", upstream: "申" },
  { id: "you", name: "酉", upstream: "酉" },
  { id: "xu", name: "戌", upstream: "戌" },
  { id: "hai", name: "亥", upstream: "亥" },
] as const;

export type Stem = (typeof STEMS)[number];
export type StemId = Stem["id"];
export type Branch = (typeof BRANCHES)[number];
export type BranchId = Branch["id"];

/** 取模後的非負餘數（JS 的 % 對負數會回負值）。 */
export function mod(n: number, m: number): number {
  return ((n % m) + m) % m;
}

function must<T>(v: T | undefined, what: string): T {
  if (v === undefined) throw new Error(`domain: 找不到 ${what}`);
  return v;
}

/** 序號轉天干，序號對 10 取模（可傳負數或超過 9）。 */
export function stemAt(index: number): Stem {
  return must(STEMS[mod(index, 10)], `天干序號 ${index}`);
}

/** 序號轉地支，序號對 12 取模。 */
export function branchAt(index: number): Branch {
  return must(BRANCHES[mod(index, 12)], `地支序號 ${index}`);
}

export function stemIndex(id: StemId): number {
  return STEMS.findIndex((s) => s.id === id);
}

export function branchIndex(id: BranchId): number {
  return BRANCHES.findIndex((b) => b.id === id);
}

export interface Sexagenary {
  /** 六十甲子序號 0–59，甲子=0。 */
  index: number;
  stem: Stem;
  branch: Branch;
  /** 例如「甲子」。 */
  name: string;
}

/** 六十甲子序號（對 60 取模）轉干支。 */
export function sexagenaryAt(index: number): Sexagenary {
  const i = mod(index, 60);
  const stem = stemAt(i);
  const branch = branchAt(i);
  return { index: i, stem, branch, name: stem.name + branch.name };
}

/** 干支轉六十甲子序號；天干與地支陰陽不同（如甲丑）不存在，直接丟錯。 */
export function sexagenaryIndex(stem: StemId, branch: BranchId): number {
  const s = stemIndex(stem);
  const b = branchIndex(branch);
  if ((s + b) % 2 !== 0) throw new Error(`domain: 干支不存在 ${stem}${branch}（陰陽不同）`);
  for (let i = s; i < 60; i += 10) if (i % 12 === b) return i;
  throw new Error(`domain: 干支不存在 ${stem}${branch}`);
}
