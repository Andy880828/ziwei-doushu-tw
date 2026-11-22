// 骨架容易錯的邊界。逐盤全量正確性由 `pnpm baseline diff --suite natal@frame` 把關；
// 這裡只釘住曾經最容易出錯的點（宮名排列方向、五虎遁、命主看命宮支而身主看年支、閏月口徑對月份的影響）。
import { describe, expect, it } from "vitest";
import { calendarInfo } from "../src/calendar/index.ts";
import { chartBasis, computeFrame, wuxingJuOf } from "../src/chart/index.ts";
import { branchAt, stemAt } from "@ziwei/domain";

const frameOf = (y: number, m: number, d: number, hour: number, gender: "male" | "female" = "male") =>
  computeFrame(chartBasis(calendarInfo({ year: y, month: m, day: d }, hour, "split"), hour), gender);

describe("命宮與宮名", () => {
  it("正月子時命宮在寅，宮名由命宮沿逆時針（寅→丑→子…）排兄弟、夫妻", () => {
    // 2024-02-10 是甲辰年正月初一
    const f = frameOf(2024, 2, 10, 0);
    expect(f.mingBranch.name).toBe("寅");
    const byBranch = Object.fromEntries(f.palaces.map((p) => [p.branch.name, p.palace.name]));
    expect(byBranch["寅"]).toBe("命宮");
    expect(byBranch["丑"]).toBe("兄弟");
    expect(byBranch["子"]).toBe("夫妻");
    expect(byBranch["卯"]).toBe("父母");
  });
  it("身宮：月份順數時辰；正月子時命身同宮", () => {
    const f = frameOf(2024, 2, 10, 0);
    expect(f.shenBranch.name).toBe("寅");
    expect(f.palaces.find((p) => p.isShen)?.palace.name).toBe("命宮");
  });
});

describe("宮干（五虎遁）", () => {
  it("甲己年寅宮起丙；戊癸年寅宮起甲；壬年寅宮起壬", () => {
    const stemOfYin = (y: number, m: number, d: number) => frameOf(y, m, d, 0).palaces[0]!.stem.name;
    expect(stemOfYin(2024, 2, 10)).toBe("丙"); // 甲辰年
    expect(stemOfYin(2023, 6, 1)).toBe("甲"); // 癸卯年
    expect(stemOfYin(2022, 6, 1)).toBe("壬"); // 壬寅年
  });
  it("子丑宮的天干接在亥之後（甲年：丙寅…乙亥、丙子、丁丑），不會另起", () => {
    const f = frameOf(2024, 2, 10, 0);
    const stem = (b: string) => f.palaces.find((p) => p.branch.name === b)!.stem.name;
    expect(stem("亥")).toBe("乙");
    expect(stem("子")).toBe("丙");
    expect(stem("丑")).toBe("丁");
  });
});

describe("五行局", () => {
  it("納音：丙子水二局、辛未土五局、庚申木三局（iztro 註解的三個例子）", () => {
    expect(wuxingJuOf(stemAt(2), branchAt(0)).name).toBe("水二局");
    expect(wuxingJuOf(stemAt(7), branchAt(7)).name).toBe("土五局");
    expect(wuxingJuOf(stemAt(6), branchAt(8)).name).toBe("木三局");
  });
});

describe("命主身主與陰陽男女", () => {
  it("身主看年支、不看命宮支：同一個命宮支、不同年支會得到不同身主", () => {
    const a = frameOf(2024, 2, 10, 0); // 辰年
    const b = frameOf(2023, 6, 1, 0); // 卯年
    expect(a.shenZhu.name).not.toBe(b.shenZhu.name);
    expect(a.shenZhu.name).toBe("文昌"); // 辰年（上游 SHEN_ZHU_TABLE[4]）
  });
  it("陰陽男女取真實農曆年的年干，不是公曆年", () => {
    // 2024-01-15 仍是癸卯年（陰），公曆 2024 年的年干甲是陽
    expect(frameOf(2024, 1, 15, 0, "male").yinyangGender.name).toBe("陰男");
    expect(frameOf(2024, 2, 10, 0, "female").yinyangGender.name).toBe("陽女");
  });
});

describe("閏月口徑對月份的影響（預設 split）", () => {
  it("2023 閏二月：上半月算二月、下半月算三月，命宮隨之移一位", () => {
    // 閏二月初一是 2023-03-22；十五是 2023-04-05，十六是 2023-04-06
    const early = frameOf(2023, 3, 22, 0);
    const late = frameOf(2023, 4, 6, 0);
    expect(early.mingBranch.name).toBe("卯"); // 二月 → 寅起順數一位
    expect(late.mingBranch.name).toBe("辰"); // 三月
  });
});
