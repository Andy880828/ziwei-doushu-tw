// 《全書》定貴局、定富局、定貧賤局的偵測器。
// 範例盤取自 patterns 關卡母體裡每條格局的第一筆命中（1950 年起），期望值是上游 detectDing{Gui,Fu,Pin} 對同一張盤的完整命中序號
// （2026-11-23 以上游 39c0abd3 實際執行取得）。每張盤比完整清單：既是該條的正例，也是其他各條的反例。
import { DING_FU_GE, DING_GUI_GE, DING_PIN_GE, type GenderId } from "@ziwei/domain";
import { describe, expect, it } from "vitest";
import { natalChart } from "../src/chart/index.ts";
import { DING_FU_DETECTORS, DING_GUI_DETECTORS, DING_PIN_DETECTORS, detectQuanshu, nextBranch, oppositeBranch, prevBranch, sanFang } from "../src/patterns/index.ts";

/** [年-月-日-時辰支-性別, 定貴局, 定富局, 定貧賤局] */
const UPSTREAM: readonly [string, number[], number[], number[]][] = [
  ["1950-1-1-0-female", [], [], []],
  ["1950-1-1-1-male", [], [2], []],
  ["1950-1-1-4-male", [11], [], []],
  ["1950-1-1-6-male", [5], [], []],
  ["1950-1-1-7-male", [12], [], [7]],
  ["1950-1-1-9-male", [], [], [6]],
  ["1950-1-10-9-male", [18], [], []],
  ["1950-1-14-5-male", [22, 23], [2], []],
  ["1950-1-2-5-male", [15], [], [1]],
  ["1950-1-25-0-male", [1, 22], [2], []],
  ["1950-1-3-4-male", [19], [], [1]],
  ["1950-1-3-5-male", [13], [], []],
  ["1950-1-3-6-male", [11, 25], [], []],
  ["1950-1-4-0-male", [26], [], []],
  ["1950-1-4-1-male", [2, 3], [], []],
  ["1950-1-4-2-male", [], [], [5]],
  ["1950-1-4-3-male", [4], [], [1, 6]],
  ["1950-1-4-6-male", [], [6], []],
  ["1950-1-5-2-male", [], [], [4]],
  ["1950-1-5-5-male", [23], [], []],
  ["1950-1-6-2-male", [], [5], []],
  ["1950-1-6-4-male", [5, 20], [], []],
  ["1950-1-6-9-male", [24], [], []],
  ["1950-1-9-5-male", [14], [], []],
  ["1950-2-17-1-male", [9], [], []],
  ["1950-2-7-7-male", [], [], [8]],
  ["1950-3-10-6-male", [8], [], []],
  ["1950-5-26-10-male", [5, 6, 9], [], []],
  ["1950-7-25-9-male", [17], [], []],
  ["1951-10-31-6-male", [], [], [2, 3]],
  ["1951-2-6-9-male", [], [], [1, 3]],
  ["1951-2-7-2-male", [16], [], []],
  ["1953-2-15-3-male", [], [3], []],
];

const chartOf = (key: string) => {
  const [y, m, d, h, g] = key.split("-");
  return natalChart({ year: Number(y), month: Number(m), day: Number(d), hourBranchIndex: Number(h), gender: g as GenderId, leapMonthPolicy: "split" });
};

const judgeable = (table: readonly { no: number; status: string }[]): number[] => table.filter((g) => g.status !== "unreachable").map((g) => g.no);

describe("《全書》三張格表的偵測器", () => {
  it.each(UPSTREAM)("%s 的命中與上游相同", (key, gui, fu, pin) => {
    const hits = detectQuanshu(chartOf(key));
    expect(hits.dinggui.map((g) => g.no)).toEqual(gui);
    expect(hits.dingfu.map((g) => g.no)).toEqual(fu);
    expect(hits.dingpin.map((g) => g.no)).toEqual(pin);
  });

  it("範例涵蓋每一條有偵測器的格（各至少一個正例，且至少一張盤不命中）", () => {
    const cover = (table: readonly { no: number; status: string }[], col: 1 | 2 | 3): void => {
      for (const no of judgeable(table)) {
        expect(UPSTREAM.some((r) => r[col].includes(no)), `第 ${no} 條沒有正例`).toBe(true);
        expect(UPSTREAM.some((r) => !r[col].includes(no)), `第 ${no} 條沒有反例`).toBe(true);
      }
    };
    cover(DING_GUI_GE, 1);
    cover(DING_FU_GE, 2);
    cover(DING_PIN_GE, 3);
  });

  it("偵測器剛好對應 domain 裡非 unreachable 的條目", () => {
    expect(Object.keys(DING_GUI_DETECTORS).map(Number)).toEqual(judgeable(DING_GUI_GE));
    expect(Object.keys(DING_FU_DETECTORS).map(Number)).toEqual(judgeable(DING_FU_GE));
    expect(Object.keys(DING_PIN_DETECTORS).map(Number)).toEqual(judgeable(DING_PIN_GE));
  });

  it("命中結果帶 domain 的繁體名與 status", () => {
    const hits = detectQuanshu(chartOf("1950-5-26-10-male")).dinggui;
    expect(hits).toEqual([DING_GUI_GE[4], DING_GUI_GE[5], DING_GUI_GE[8]]);
    expect(hits.map((g) => g.name)).toEqual(["輔弼拱主", "君臣慶會", "坐貴向貴"]);
  });

  it("夾是相鄰前後一宮、三方四正是本宮 +4 +8 對宮（上游口徑），子亥交界要繞回", () => {
    expect([prevBranch(0), nextBranch(11), oppositeBranch(8)]).toEqual([11, 0, 2]);
    expect(sanFang(10)).toEqual([10, 2, 6, 4]);
  });
});
