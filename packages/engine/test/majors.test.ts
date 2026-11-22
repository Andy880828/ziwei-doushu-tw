// 主星容易錯的邊界。全量正確性由 `pnpm baseline diff --suite natal@majors` 把關；這裡釘住起紫微訣的餘數補數與結構不變量。
import { STARS, WUXING_JU } from "@ziwei/domain";
import { describe, expect, it } from "vitest";
import { placeMajors, placeZiwei } from "../src/chart/index.ts";

// 宮序以寅為 0：卯1 辰2 巳3 午4 未5 申6 酉7 戌8 亥9 子10 丑11
const juOf = (id: string) => WUXING_JU.find((j) => j.id === id)!;

describe("紫微定位（起紫微星訣）", () => {
  it("整除：木三局 27 日，寅進 9 格在戌", () => {
    expect(placeZiwei(juOf("wood3"), 27).ziweiOrder).toBe(8);
  });
  it("補數為奇數逆行：火六局 13 日，補 5，商 3 到辰，逆回 5 宮在亥", () => {
    expect(placeZiwei(juOf("fire6"), 13).ziweiOrder).toBe(9);
  });
  it("補數為偶數順行：土五局 6 日，補 4，商 2 到卯，順 4 格在未", () => {
    expect(placeZiwei(juOf("earth5"), 6).ziweiOrder).toBe(5);
  });
  it("日數小於局數：水二局初一補 1，商 1 到寅，逆回 1 宮在丑", () => {
    expect(placeZiwei(juOf("water2"), 1).ziweiOrder).toBe(11);
  });
  it("商剛好 12（取餘變 0）：水二局 24 日落在丑，與商 12 不取餘的結果相同", () => {
    expect(placeZiwei(juOf("water2"), 24).ziweiOrder).toBe(11);
  });
  it("農曆日不合法就丟錯，不補預設值", () => {
    expect(() => placeZiwei(juOf("water2"), 0)).toThrow(RangeError);
    expect(() => placeZiwei(juOf("water2"), 1.5)).toThrow(RangeError);
  });
});

describe("十四主星安星", () => {
  const cases = WUXING_JU.flatMap((ju) => Array.from({ length: 30 }, (_, i) => ({ ju, day: i + 1 })));

  it("每個局、每個農曆日（1–30）：十四主星各出現恰好一次，天府與紫微對稱於寅申軸", () => {
    expect(cases.length).toBe(150);
    const majorIds = Object.entries(STARS).filter(([, s]) => s.category === "major").map(([id]) => id).sort();
    for (const { ju, day } of cases) {
      const m = placeMajors({ wuxingJu: ju }, day);
      expect(m.palaces.flatMap((p) => p.majors).sort(), `${ju.id} ${day}`).toEqual(majorIds);
      expect((m.ziweiOrder + m.tianfuOrder) % 12, `${ju.id} ${day}`).toBe(0);
      expect(m.palaces[m.ziweiOrder]!.majors).toContain("ziwei");
      expect(m.palaces[m.tianfuOrder]!.majors).toContain("tianfu");
    }
  });

  it("紫微在寅：紫府同宮，天機在丑、太陽在亥、武曲在戌、天同在酉、廉貞在午；七殺在申、破軍在子", () => {
    const m = placeMajors({ wuxingJu: juOf("wood3") }, 3); // 3/3=1 無餘，商 1 → 寅
    expect(m.ziweiOrder).toBe(0);
    const at = (order: number) => m.palaces[order]!.majors;
    expect(at(0)).toEqual(["ziwei", "tianfu"]);
    expect(at(11)).toEqual(["tianji"]);
    expect(at(9)).toEqual(["taiyang"]);
    expect(at(8)).toEqual(["wuqu"]);
    expect(at(7)).toEqual(["tiantong"]);
    expect(at(4)).toEqual(["lianzhen", "tianxiang"]);
    expect(at(6)).toEqual(["qisha"]);
    expect(at(10)).toContain("pojun");
  });

  it("空宮借對宮：對宮永遠是宮序 +6；有主星的宮不帶借宮欄位", () => {
    let empties = 0;
    for (const { ju, day } of cases) {
      placeMajors({ wuxingJu: ju }, day).palaces.forEach((p, order) => {
        if (p.isEmpty) {
          empties++;
          expect(p.borrowedFromOrder).toBe((order + 6) % 12);
        } else expect(p.borrowedFromOrder).toBeUndefined();
      });
    }
    expect(empties).toBeGreaterThan(0); // 空跑防護：確實掃到空宮
  });
});
