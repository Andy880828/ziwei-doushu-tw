// 雜曜容易錯的邊界。全量正確性由 `pnpm baseline diff --suite natal@misc` 把關；
// 這裡釘住上游對 iztro 的修正（截空副截陰干對調、年支大耗、副旬、劫煞龍德）與列舉完整性。
import { STARS } from "@ziwei/domain";
import { describe, expect, it } from "vitest";
import { MISC_EXPECTED_IDS, MISC_STAR_IDS, miscUpstream, placeMisc, type MiscInput, type MiscStarId } from "../src/chart/index.ts";

// 宮序以寅為 0：卯1 辰2 巳3 午4 未5 申6 酉7 戌8 亥9 子10 丑11；天干甲=0；地支子=0
const base: MiscInput = {
  month: 1, day: 1, hourBranchIndex: 0, yearStem: 0, yearBranch: 0, mingOrder: 0, shenOrder: 0,
  zuofu: 2, youbi: 8, wenchang: 8, wenqu: 2,
};
const at = (patch: Partial<MiscInput>): Record<MiscStarId, number> => placeMisc({ ...base, ...patch }).order;

describe("雜曜列舉", () => {
  it("安星清單與 domain 的『非主星、非輔煞』完全相同（42 顆，無重複）", () => {
    expect(new Set(MISC_STAR_IDS).size).toBe(MISC_STAR_IDS.length);
    expect([...MISC_STAR_IDS].sort()).toEqual([...MISC_EXPECTED_IDS].sort());
    expect(MISC_STAR_IDS).toHaveLength(42);
  });
  it("分類取自 domain：劫煞龍德是 minor、大耗截空副截旬空副旬是 sha", () => {
    expect(miscUpstream("jiesha")).toEqual({ name: "劫煞", type: "minor" });
    expect(miscUpstream("longde")).toEqual({ name: "龙德", type: "minor" });
    for (const id of ["dahao", "jiekong", "fujie", "xunkong", "fuxun"] as const) expect(STARS[id].category).toBe("sha");
  });
});

describe("上游對截空副截的修正", () => {
  it("陽干（甲）：截空在申、副截在酉；陰干（乙）對調：截空在酉、副截在申… 以乙為例截空在未、副截在午", () => {
    // 甲、己年：截路（陽宮）申、空亡（陰宮）酉
    expect(at({ yearStem: 0 })).toMatchObject({ jiekong: 6, fujie: 7 });
    // 乙年：iztro 截路在午(4)、空亡在未(5)；陰干對調 → 截空在未、副截在午
    expect(at({ yearStem: 1 })).toMatchObject({ jiekong: 5, fujie: 4 });
    // 辛年（金標準盤：辛丑 巳截空/辰副截）
    expect(at({ yearStem: 7, yearBranch: 1 })).toMatchObject({ jiekong: 3, fujie: 2 });
  });
  it("陰干年的截空副截排在該宮的 late 段（魁鉞搬動之後），陽干年留在 early", () => {
    const yang = placeMisc({ ...base, yearStem: 0 });
    expect(yang.palaces[6]!.early).toContain("jiekong");
    const yin = placeMisc({ ...base, yearStem: 1 });
    expect(yin.palaces[5]!.late).toContain("jiekong");
    expect(yin.palaces.flatMap((p) => p.early)).not.toContain("jiekong");
  });
});

describe("上游補上的年支大耗與副旬", () => {
  it("大耗：歲破陽支後移一位、陰支前移一位（子年歲破在午，大耗在未；丑年歲破在未，大耗在午）", () => {
    expect(at({ yearBranch: 0 }).dahao).toBe(5); // 未
    expect(at({ yearBranch: 1 }).dahao).toBe(4); // 午
  });
  it("副旬：旬空在陽支則後一位、陰支則前一位", () => {
    for (let b = 0; b < 12; b++) for (let s = 0; s < 10; s++) {
      if (b % 2 !== s % 2) continue; // 干支陰陽不同的年不存在
      const o = at({ yearStem: s, yearBranch: b });
      expect(Math.abs(o.xunkong - o.fuxun) % 12 === 1 || Math.abs(o.xunkong - o.fuxun) === 11).toBe(true);
      // 旬空與副旬成對：子丑/寅卯… 即同一對地支（宮序 +2 轉地支後 floor(/2) 相同）
      expect(Math.floor(((o.xunkong + 2) % 12) / 2)).toBe(Math.floor(((o.fuxun + 2) % 12) / 2));
    }
  });
});

describe("上游補上的劫煞與龍德", () => {
  it("劫煞：申子辰在巳、亥卯未在申、寅午戌在亥、巳酉丑在寅（以宮序 3、6、9、0）", () => {
    expect(at({ yearBranch: 0 }).jiesha).toBe(3);
    expect(at({ yearBranch: 3 }).jiesha).toBe(6);
    expect(at({ yearBranch: 2 }).jiesha).toBe(9);
    expect(at({ yearBranch: 5 }).jiesha).toBe(0);
  });
  it("龍德：歲前十二神的第八位（年支後第七宮）", () => {
    expect(at({ yearBranch: 0 }).longde).toBe(mod12(10 + 7)); // 子年：子宮序 10，+7 繞回
    expect(at({ yearBranch: 2 }).longde).toBe(7);
  });
});

describe("月系、日系、時系", () => {
  it("天姚丑起正月順數、天刑酉起正月順數；十二月繞回", () => {
    expect(at({ month: 1 })).toMatchObject({ tianyao: 11, tianxing: 7 });
    expect(at({ month: 12 })).toMatchObject({ tianyao: mod12(11 + 11), tianxing: mod12(7 + 11) });
  });
  it("三台自左輔起初一順數、八座自右弼起初一逆數；十五日", () => {
    const o = at({ day: 15 });
    expect([o.santai, o.bazuo]).toEqual([mod12(2 + 14), mod12(8 - 14)]);
  });
  it("台輔封誥：子時台輔在午、封誥在寅，逐時順數", () => {
    expect(at({ hourBranchIndex: 0 })).toMatchObject({ taifu: 4, fenggao: 0 });
    expect(at({ hourBranchIndex: 3 })).toMatchObject({ taifu: 7, fenggao: 3 });
  });
  it("天傷在命宮起第 5 位、天使在第 7 位（iztro PALACES 序：交友、疾厄）", () => {
    expect(at({ mingOrder: 2 })).toMatchObject({ tianshang: 7, tianshi: 9 });
  });
});

describe("輸入檢查", () => {
  it("不合法的輸入丟錯，不默默算出一張錯的盤", () => {
    expect(() => placeMisc({ ...base, month: 13 })).toThrow(RangeError);
    expect(() => placeMisc({ ...base, day: 0 })).toThrow(RangeError);
    expect(() => placeMisc({ ...base, yearStem: 10 })).toThrow(RangeError);
  });
});

function mod12(n: number): number {
  return ((n % 12) + 12) % 12;
}
