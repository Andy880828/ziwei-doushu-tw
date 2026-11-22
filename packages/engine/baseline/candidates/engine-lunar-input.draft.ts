// lunar-input 關卡的草稿候選：在 engine.ts 之上只加這一個關卡（P1-13b）。主線整合時把這段併進 engine.ts 後刪除本檔。
import { isValidLunarDate, leapMonthOfLunarYear, lunarMonthDayCount, lunarToSolar } from "../../src/calendar/index.ts";
import type { BaselineCandidate, LunarInput } from "../suites.ts";
import base from "./engine.ts";

const candidate: BaselineCandidate = {
  ...base,
  "lunar-input": (input: LunarInput) => {
    const { year, month, isLeapMonth, day } = input;
    // 上游以 0 表示「不存在／不受理」；引擎回 null，只在這裡換成上游形狀
    return {
      dayCount: lunarMonthDayCount(year, month, isLeapMonth) ?? 0,
      leapMonth: leapMonthOfLunarYear(year) ?? 0,
      valid: isValidLunarDate(year, month, day, isLeapMonth),
      solar: lunarToSolar(year, month, day, isLeapMonth),
    };
  },
};

export default candidate;
