// 虛歲與目前大限：「現在」是參數。逐盤正確性由 `pnpm baseline diff --suite as-of` 把關（它在錯的系統時鐘下執行候選引擎）；
// 這裡只釘住邊界：正月初一換歲、還沒出生、超過最後一限。
import { describe, expect, it } from "vitest";
import { natalAsOf, natalChart } from "../src/chart/index.ts";

// 1990-05-17 辰時男：庚午年陽男，金四局 → 大限 4–13、14–23 …
const chart = natalChart({ year: 1990, month: 5, day: 17, hourBranchIndex: 4, gender: "male", leapMonthPolicy: "split" });

describe("natalAsOf", () => {
  it("虛歲以農曆正月初一換歲（2026 年正月初一是 2026-02-17）", () => {
    expect(natalAsOf(chart, { year: 2026, month: 2, day: 16 }).nominalAge).toBe(36);
    expect(natalAsOf(chart, { year: 2026, month: 2, day: 17 }).nominalAge).toBe(37);
  });
  it("目前大限：虛歲落在 [起, 迄] 的那一限，回傳在序列中的索引與宮序", () => {
    const now = natalAsOf(chart, { year: 2026, month: 11, day: 22 });
    const d = chart.decadal.sequence[now.decadalIndex]!;
    expect(now.nominalAge).toBeGreaterThanOrEqual(d.startAge);
    expect(now.nominalAge).toBeLessThanOrEqual(d.endAge);
    expect(now.decadalOrder).toBe(d.order);
  });
  it("還沒出生、或年紀小於第一限起點：虛歲照算（可能 ≤ 0），沒有目前大限", () => {
    const before = natalAsOf(chart, { year: 1960, month: 1, day: 1 });
    expect(before.nominalAge).toBeLessThanOrEqual(0);
    expect(before).toMatchObject({ decadalIndex: -1, decadalOrder: null });
  });
  it("同一張盤、不同的「現在」，本命盤本身不變", () => {
    const snapshot = JSON.stringify(chart, (_k, v: unknown) => (v instanceof Set ? [...v] : v));
    natalAsOf(chart, { year: 2100, month: 6, day: 1 });
    expect(JSON.stringify(chart, (_k, v: unknown) => (v instanceof Set ? [...v] : v))).toBe(snapshot);
  });
});
