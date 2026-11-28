// NC 偵測器的正反例。例句的格式照 P2-3a 報告 §4（v4 實際的行）；倪師引號裡的話是自編的。
// 探針：把 nc.ts 的 NC_NEGATIONS 清空，「非倪师断法」那一句反例必須變紅。
import { describe, expect, it } from "vitest";
import { detectNc, finalNc, ncBlockOpener, NC_BLOCKS } from "../src/units/nc.ts";

describe("NC 偵測：正例（應判 NC）", () => {
  const cases: [string, "pure" | "mixed"][] = [
    ["倪师讲天相「是很稳的辅佐星，适合跟在主管身边」（倪海厦《天纪》第11集05:40）", "pure"],
    ["· 〔倪师断法·紫微解厄〕煞【陀罗(拖磨·暗损)】凶照发(无紫微可解)（盘面术语） ——《天纪》p21 00:37:59", "pure"],
    ["**关键推导**（倪师断法引擎 · 可回溯《天纪》）：", "pure"],
    ["  天机化科（庙旺）：智慧星，倪师称文官带、走正财；善策划，宜公职顾问教育，辅佐型人才。 ｜ 化科：化科，因才艺或学识获得名声。", "mixed"],
    ["倪师《天纪》BV1KJsLekEfA_p11 00:58:38 更示：巨门化忌本已「很重」", "pure"],
    ["天梁在官禄，倪师讲主当官、应酬交际多。", "pure"],
  ];
  for (const [text, want] of cases) {
    it(`${want}：${text.trim().slice(0, 30)}`, () => {
      expect(detectNc(text)).toBe(want);
    });
  }
});

describe("NC 偵測：反例（不應判 NC）", () => {
  const cases = [
    "▸ 《紫微斗数全书》卷二十二宫断语（明清刻本原文·传统流派参考，非倪师断法）：",
    "· 《紫微斗数全书·卷二·官禄》天相条：「天相入庙文武皆宜，官禄得之则显荣」",
    "天相在官禄，《全书》说「官禄得之则显荣」。",
    "· 《紫微斗数全书·卷一·斗数骨髓赋》：「梁居午位官资清显」",
  ];
  for (const text of cases) {
    it(text.slice(0, 30), () => {
      expect(detectNc(text)).toBe("none");
    });
  }
  it("否定語只抵銷它自己：同一行另有倪師標記仍判 NC", () => {
    expect(detectNc("（非倪师断法）倪师讲天相是良佐。")).not.toBe("none");
  });
});

describe("NC 區塊歸屬", () => {
  const opener = "*你的官禄宫除主星「天梁」外还同坐：禄存、地劫。以下为各组合专属论断（基于倪师 168 主辅煞组合矩阵）：*";
  it("區塊開頭行被辨識", () => {
    expect(ncBlockOpener(opener)).toBe("matrix168");
    expect(ncBlockOpener("天梁 + 地劫，主荫缘被劫——长辈的资源被别人夺走。")).toBeNull();
  });
  it("區塊內本身沒有標記的行，依判定標 pure；文字本身的類別優先", () => {
    expect(NC_BLOCKS.matrix168.isNc).toBe(true);
    expect(finalNc("none", "matrix168")).toBe("pure");
    expect(finalNc("mixed", "matrix168")).toBe("mixed");
    expect(finalNc("none", null)).toBe("none");
  });
});
