// 大限：起點歲數＝五行局數、陽男陰女順行；全量正確性由 `pnpm baseline diff --suite natal@decadal` 把關。
import { describe, expect, it } from "vitest";
import { calendarInfo } from "../src/calendar/index.ts";
import { chartBasis, computeDecadal, computeFrame } from "../src/chart/index.ts";

const frameOf = (y: number, m: number, d: number, hour: number, gender: "male" | "female") => computeFrame(chartBasis(calendarInfo({ year: y, month: m, day: d }, hour, "split"), hour), gender);

describe("大限", () => {
  it("1990-05-17 辰時男（庚午年陽男）：順行、命宮起 5–14，次宮 15–24", () => {
    const f = frameOf(1990, 5, 17, 4, "male");
    const dec = computeDecadal(f);
    expect(dec.forward).toBe(true);
    const mingOrder = f.palaces.findIndex((p) => p.isMing);
    expect(dec.sequence[0]).toMatchObject({ order: mingOrder, startAge: f.wuxingJu.num, endAge: f.wuxingJu.num + 9 });
    expect(dec.sequence[1]!.order).toBe((mingOrder + 1) % 12);
    expect(dec.sequence[11]!.startAge).toBe(f.wuxingJu.num + 110);
  });
  it("同一天的陽男與陽女反向；十二宮各一段、年齡首尾相接", () => {
    const male = computeDecadal(frameOf(1990, 5, 17, 4, "male"));
    const female = computeDecadal(frameOf(1990, 5, 17, 4, "female"));
    expect(male.forward).toBe(true);
    expect(female.forward).toBe(false);
    for (const d of [male, female]) {
      expect(new Set(d.sequence.map((x) => x.order)).size).toBe(12);
      d.sequence.forEach((x, i) => i > 0 && expect(x.startAge).toBe(d.sequence[i - 1]!.endAge + 1));
    }
  });
});
