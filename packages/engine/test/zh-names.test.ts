// domain 的繁體名 × 上游簡體名 對照：轉換(上游名) 必須等於繁體名。
// 這是「簡轉繁」的機械驗證：P1 的格局繁體名與條件標籤是人工轉的，差分只比簡體，繁體字到這裡才有人驗。
// 不相等的逐筆列進 EXCEPTIONS 並附理由；清單裡不可有死條目（已經相等或根本不存在的）。
import { describe, expect, it } from "vitest";
import { toTraditional } from "@ziwei/zh";
import {
  BRANCHES, BRIGHTNESSES, BRIGHTNESS_TONES, DING_ZA_GE, MAIN_CONDITIONS, MAIN_PATTERNS, PALACES, QUANSHU_GE, QUANSHU_TABLES,
  SIHUA, STARS, STEMS, WUXING_JU, YINYANG_GENDERS, LEAP_MONTH_POLICIES, LATE_ZISHI_RULES,
} from "@ziwei/domain";
import { QUANSHU_UPSTREAM_NAMES, UPSTREAM_CONDITION, UPSTREAM_MAIN_NAME, UPSTREAM_ZA_NAME } from "../baseline/candidates/engine.ts";

interface Pair {
  /** 唯一鍵：列舉類別:識別碼 */
  key: string;
  upstream: string;
  name: string;
}

const pairs: Pair[] = [];
const add = (kind: string, id: string | number, upstream: string, name: string): void => {
  pairs.push({ key: `${kind}:${id}`, upstream, name });
};

for (const [id, s] of Object.entries(STARS)) add("星曜", id, s.upstream, s.name);
for (const p of PALACES) add("宮位", p.id, p.upstream, p.name);
for (const s of STEMS) add("天干", s.id, s.upstream, s.name);
for (const b of BRANCHES) add("地支", b.id, b.upstream, b.name);
for (const b of BRIGHTNESSES) add("亮度", b.id, b.upstream, b.name);
for (const b of BRIGHTNESS_TONES) add("亮度類", b.id, b.upstream, b.name);
for (const s of SIHUA) add("四化", s.id, s.upstream, s.name);
for (const j of WUXING_JU) add("五行局", j.id, j.upstream, j.name);
for (const y of YINYANG_GENDERS) add("陰陽男女", y.id, y.upstream, y.name);
for (const l of LEAP_MONTH_POLICIES) add("閏月口徑", l.id, l.upstream, l.name);
for (const l of LATE_ZISHI_RULES) add("晚子時", l.id, l.upstream, l.name);
for (const t of QUANSHU_TABLES) {
  QUANSHU_GE[t.id].forEach((g) => add(`格表:${t.name}`, g.no, QUANSHU_UPSTREAM_NAMES[t.id][g.no - 1]!, g.name));
}
for (const g of DING_ZA_GE) add("定雜局", g.no, UPSTREAM_ZA_NAME[g.no], g.name);
for (const p of MAIN_PATTERNS) add("主格局", p.id, UPSTREAM_MAIN_NAME[p.id], p.name);
for (const [id, name] of Object.entries(MAIN_CONDITIONS)) add("主格局條件", id, UPSTREAM_CONDITION[id as keyof typeof UPSTREAM_CONDITION], name);

/** 上游值是純 ASCII 設定碼（bright、split…）的不是簡體文字，沒有「轉換」可驗 */
const isAsciiCode = (s: string): boolean => /^[\x20-\x7e]*$/.test(s);
const comparable = pairs.filter((p) => !isAsciiCode(p.upstream));
const asciiSkipped = pairs.filter((p) => isAsciiCode(p.upstream));

/**
 * 轉換結果與 domain 繁體名不同的逐筆例外。每筆都要附理由。
 * got 是轉換器實際輸出，用來鎖住「例外的內容」：轉換器之後改了輸出，這筆就會紅，逼人重審。
 */
const EXCEPTIONS: readonly { key: string; got: string; reason: string }[] = [
  {
    key: "地支:chou",
    got: "醜",
    reason:
      "單獨一個「丑」沒有語境，無法分辨地支與醜陋；保護表只能保護帶語境的詞（丑宮、丑未、子丑…，見 @ziwei/zh 的 PROTECTED_TERMS）。" +
      "domain 的值「丑」正確。管線轉的是整句斷語，不會單獨轉一個地支；需要地支名時一律取 domain，不經轉換。",
  },
];

/** 這次實際比對的筆數（含上游與繁體名相同的字，如天干）。數字變動要能解釋：多了是 domain 新增列舉，少了是列舉被刪。 */
const EXPECTED_COMPARED = 350;
/** 被略過的純 ASCII 設定碼（上游值是 bright、split 這類程式用的值，沒有簡繁可言）。 */
const EXPECTED_ASCII_SKIPPED: readonly string[] = [
  "亮度類:bright", "亮度類:dim", "亮度類:normal",
  "晚子時:all-current", "晚子時:current-day", "晚子時:day-cur-time-next", "晚子時:next-day",
  "閏月口徑:next-month", "閏月口徑:origin-month", "閏月口徑:prev-month", "閏月口徑:split",
];

const mismatches = comparable
  .map((p) => ({ ...p, got: toTraditional(p.upstream) }))
  .filter((p) => p.got !== p.name);

describe("domain 繁體名 × 上游簡體名", () => {
  it("空跑防護：比對筆數等於預期", () => {
    expect(comparable.length).toBe(EXPECTED_COMPARED);
  });
  it("key 唯一（不會因為鍵重複而少比）", () => {
    expect(new Set(pairs.map((p) => p.key)).size).toBe(pairs.length);
  });
  it("被略過的只有純 ASCII 設定碼，且數量固定", () => {
    expect(asciiSkipped.map((p) => p.key).sort()).toEqual(EXPECTED_ASCII_SKIPPED);
  });
  it("所有不一致都已列為例外（附理由）", () => {
    const listed = new Set(EXCEPTIONS.map((e) => e.key));
    const unlisted = mismatches.filter((m) => !listed.has(m.key)).map((m) => `${m.key}：${m.upstream} → ${m.got}，domain 是 ${m.name}`);
    expect(unlisted).toEqual([]);
  });
  it("例外清單沒有死條目，且轉換輸出與記錄相同", () => {
    const byKey = new Map(mismatches.map((m) => [m.key, m]));
    const dead = EXCEPTIONS.filter((e) => !byKey.has(e.key)).map((e) => e.key);
    expect(dead).toEqual([]);
    const drift = EXCEPTIONS.filter((e) => byKey.get(e.key)?.got !== e.got).map((e) => e.key);
    expect(drift).toEqual([]);
    expect(EXCEPTIONS.every((e) => e.reason.length > 0)).toBe(true);
  });
});
