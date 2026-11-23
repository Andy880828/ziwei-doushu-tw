// 曆法查詢 API 的整合測試：真正的 API 子程序，一律打 HTTP；每個 200 都用 @ziwei/contracts 的 schema（strict）驗形狀。
// 結果與引擎直接比對（引擎是唯一的資料來源）。
import { lunarYearResponseSchema, type LunarYearResponse } from "@ziwei/contracts";
import { CHART_PROFILE_SETTINGS, leapMonthOfLunarYear, lunarMonthDayCount } from "@ziwei/engine";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client, startApi, type ApiResponse, type TestEnv } from "./harness.ts";

let env: TestEnv;
const anon = (): Client => new Client(env.baseUrl);

beforeAll(async () => {
  env = await startApi();
}, 60_000);
afterAll(async () => {
  await env?.stop();
}, 30_000);

function ok(r: ApiResponse): LunarYearResponse {
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  const parsed = lunarYearResponseSchema.safeParse(r.body);
  expect(parsed.success, parsed.success ? "" : JSON.stringify(parsed.error.issues.slice(0, 5))).toBe(true);
  return r.body as LunarYearResponse;
}
const get = (year: string | number, query = ""): Promise<ApiResponse> => anon().call("GET", `/calendar/lunar-years/${year}${query}`);

describe("GET /calendar/lunar-years/:year", () => {
  it("2023 年閏二月：13 個月，閏二月排在二月之後", async () => {
    const b = ok(await get(2023));
    expect(b.kind).toBe("lunar-year");
    if (b.kind !== "lunar-year") return;
    expect(b.leapMonth).toBe(2);
    expect(b.months).toHaveLength(13);
    expect(b.months.slice(1, 3).map((m) => [m.month, m.isLeap])).toEqual([
      [2, false],
      [2, true],
    ]);
  });

  it("2024 年沒有閏月：leapMonth 是 null（不是 0），12 個月", async () => {
    const b = ok(await get(2024));
    if (b.kind !== "lunar-year") throw new Error(JSON.stringify(b));
    expect(b.leapMonth).toBeNull();
    expect(b.months).toHaveLength(12);
    expect(b.months.some((m) => m.isLeap)).toBe(false);
  });

  it.each([1899, 2101])("%i 年超出台灣口徑的受理範圍：回 not-accepted 與受理區間，不回 0", async (y) => {
    const b = ok(await get(y));
    expect(b).toEqual({ kind: "not-accepted", reason: "out-of-range", year: y, accepted: { min: 1900, max: 2100 } });
  });

  it("上游口徑下 2051 年超出範圍（台灣口徑下受理）", async () => {
    expect(ok(await get(2051, "?profile=upstream"))).toEqual({ kind: "not-accepted", reason: "out-of-range", year: 2051, accepted: { min: 1900, max: 2050 } });
    expect(ok(await get(2051)).kind).toBe("lunar-year");
  });

  it("民國年由後端換算：民國 112 年＝2023；民前 1 年＝1911", async () => {
    const a = ok(await get(112, "?era=minguo"));
    expect(a.kind === "lunar-year" && a.year === 2023 && a.leapMonth === 2).toBe(true);
    const b = ok(await get(1, "?era=before-minguo"));
    expect(b.kind === "lunar-year" && b.year === 1911).toBe(true);
  });

  it("民國 0 年不合法；上游口徑不收民國年", async () => {
    expect(ok(await get(0, "?era=minguo"))).toMatchObject({ kind: "not-accepted", reason: "invalid-year", year: null });
    expect(ok(await get(112, "?era=minguo&profile=upstream"))).toMatchObject({ kind: "not-accepted", reason: "minguo-not-accepted", year: null });
  });

  it("年份不是整數、query 不認得 → 400 validation_failed", async () => {
    for (const path of ["abc", "20.5", "2023?profile=nope", "2023?extra=1", "2023?era=other"]) {
      const [seg, q] = path.split("?");
      const r = await get(seg!, q ? `?${q}` : "");
      expect(r.status, path).toBe(400);
      expect((r.body as { error: { code: string } }).error.code).toBe("validation_failed");
    }
  });
});

// 速率限制是每個 IP 每分鐘 60 次：掃描另開一個 API 程序，不吃上面那些測試的額度
describe("與引擎直接比對", () => {
  let sweepEnv: TestEnv;
  beforeAll(async () => {
    sweepEnv = await startApi();
  }, 60_000);
  afterAll(async () => {
    await sweepEnv?.stop();
  }, 30_000);

  it("台灣口徑 1900–2100 每 4 年抽一年（51 年）：閏月與每月天數都等於引擎", async () => {
    const years = CHART_PROFILE_SETTINGS.taiwan.lunarInputYears;
    const c = new Client(sweepEnv.baseUrl);
    let checked = 0;
    for (let y = 1900; y <= 2100; y += 4) {
      const b = ok(await c.call("GET", `/calendar/lunar-years/${y}`));
      if (b.kind !== "lunar-year") throw new Error(`${y}：${JSON.stringify(b)}`);
      expect(b.leapMonth, `${y} 閏月`).toBe(leapMonthOfLunarYear(y, years));
      for (const m of b.months) expect(m.dayCount, `${y} ${m.isLeap ? "閏" : ""}${m.month}`).toBe(lunarMonthDayCount(y, m.month, m.isLeap, years));
      expect(b.months.filter((m) => m.isLeap).map((m) => m.month)).toEqual(b.leapMonth === null ? [] : [b.leapMonth]);
      checked++;
    }
    expect(checked).toBeGreaterThanOrEqual(50);
  }, 60_000);
});
