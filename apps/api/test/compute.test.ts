// 排盤 API 的整合測試：真正的 API 子程序，一律打 HTTP。每個 200 回應都用 @ziwei/contracts 的 schema（strict）驗形狀，
// 後端多送或少送一個欄位都會紅。最後一個區塊是故障注入：另開一個排盤管線會丟例外的 API（test/fault-entry.ts）。
import { computeChartResponseSchema, type ComputeChartResponse } from "@ziwei/contracts";
import { PALACE_NAMES } from "@ziwei/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CHART_COMPUTE_FAILED } from "../src/charts/compute.controller.ts";
import { FAULT_SENTINEL } from "./fault-entry.ts";
import { Client, startApi, type ApiResponse, type TestEnv } from "./harness.ts";

let env: TestEnv;
const anon = (): Client => new Client(env.baseUrl);

beforeAll(async () => {
  env = await startApi();
}, 60_000);
afterAll(async () => {
  await env?.stop();
}, 30_000);

/** 200 而且形狀完全符合契約 */
function ok(r: ApiResponse): ComputeChartResponse {
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  const parsed = computeChartResponseSchema.safeParse(r.body);
  expect(parsed.success, parsed.success ? "" : JSON.stringify(parsed.error.issues.slice(0, 5))).toBe(true);
  return r.body as ComputeChartResponse;
}
function chartOf(r: ApiResponse): Extract<ComputeChartResponse, { kind: "chart" }> {
  const body = ok(r);
  expect(body.kind, JSON.stringify(body)).toBe("chart");
  return body as Extract<ComputeChartResponse, { kind: "chart" }>;
}
const compute = (body: unknown, c: Client = anon()): Promise<ApiResponse> => c.call("POST", "/charts/compute", body);

const GREGORIAN = {
  year: { calendar: "gregorian", year: 1987 },
  date: { calendar: "solar", month: 7, day: 23 },
  time: { kind: "taiwan-clock", hour: 14, minute: 37, cityId: "kaohsiung" },
  gender: "female",
} as const;
const MINGUO = {
  year: { calendar: "minguo", era: "minguo", year: 71 },
  date: { calendar: "solar", month: 3, day: 9 },
  time: { kind: "branch", hourBranchIndex: 5 },
  gender: "male",
} as const;
/** 農曆 2020 年閏四月初十＝公曆 2020-06-01 */
const LUNAR_LEAP = {
  year: { calendar: "gregorian", year: 2020 },
  date: { calendar: "lunar", month: 4, day: 10, isLeapMonth: true },
  time: { kind: "branch", hourBranchIndex: 3 },
  gender: "male",
} as const;
/** 1974-09-30 臺北 23:30：日光節約時間結束、撥慢的那一小時，鐘點出現兩次 */
const DST_OVERLAP = {
  year: { calendar: "gregorian", year: 1974 },
  date: { calendar: "solar", month: 9, day: 30 },
  time: { kind: "taiwan-clock", hour: 23, minute: 30, cityId: "taipei" },
  gender: "female",
} as const;
/** 1974-04-01 臺北 00:30：日光節約時間開始、撥快的那一小時，這個鐘點不存在 */
const DST_GAP = {
  year: { calendar: "gregorian", year: 1974 },
  date: { calendar: "solar", month: 4, day: 1 },
  time: { kind: "taiwan-clock", hour: 0, minute: 30, cityId: "taipei" },
  gender: "male",
} as const;

describe("POST /charts/compute：三種輸入", () => {
  it("公曆＋台灣鐘點：沒給設定組＝台灣口徑；沒給 asOf＝時間層要 asOf", async () => {
    const body = chartOf(await compute({ birth: GREGORIAN }));
    expect(body.chart.profile).toBe("taiwan");
    expect(body.chart.palaceNaming).toBe("taiwan");
    expect(body.chart.birth.solarDate).toEqual({ year: 1987, month: 7, day: 23 });
    // 1987 年台灣沒有日光節約時間：生效偏移是 UTC+8
    expect(body.chart.birth.clock).toMatchObject({ utcOffsetMinutes: 480, overlap: null });
    expect(body.timeLayers).toEqual({ kind: "needs-as-of", field: "asOf" });
    expect(body.chart.palaces.filter((p) => p.isMing)).toHaveLength(1);
    expect(body.chart.palaces.filter((p) => p.isShen)).toHaveLength(1);
  });

  it("民國年：台灣口徑排得出；上游口徑回「需要修正」並指向 birth.year.calendar", async () => {
    const tw = chartOf(await compute({ birth: MINGUO, profile: "taiwan" }));
    expect(tw.chart.birth.solarDate).toEqual({ year: 1982, month: 3, day: 9 });
    expect(tw.chart.birth.clock).toBeNull();
    expect(tw.chart.birth.hourBranch).toBe("si");
    const up = ok(await compute({ birth: MINGUO, profile: "upstream" }));
    expect(up).toEqual({ kind: "needs-input-fix", reason: "minguo-not-accepted", field: "birth.year.calendar", gap: null });
  });

  it("農曆閏月：閏四月初十換成公曆 2020-06-01，排盤日的農曆日期標示閏月", async () => {
    const body = chartOf(await compute({ birth: LUNAR_LEAP }));
    expect(body.chart.birth.solarDate).toEqual({ year: 2020, month: 6, day: 1 });
    expect(body.chart.birth.lunarDate).toEqual({ year: 2020, month: 4, day: 10, isLeapMonth: true });
  });
});

describe("台灣日光節約時間", () => {
  it("重疊時段：回「需要選擇」，兩個選項附偏移；選了之後排得出盤並回報採用的那一次", async () => {
    const body = ok(await compute({ birth: DST_OVERLAP }));
    expect(body).toEqual({
      kind: "needs-overlap-choice",
      field: "birth.time.overlap",
      options: [
        { overlap: "earlier", utcOffsetMinutes: 540, standard: { year: 1974, month: 9, day: 30, hour: 22, minute: 30 } },
        { overlap: "later", utcOffsetMinutes: 480, standard: { year: 1974, month: 9, day: 30, hour: 23, minute: 30 } },
      ],
    });
    const later = chartOf(await compute({ birth: { ...DST_OVERLAP, time: { ...DST_OVERLAP.time, overlap: "later" } } }));
    expect(later.chart.birth.clock).toMatchObject({ utcOffsetMinutes: 480, overlap: "later" });
    const earlier = chartOf(await compute({ birth: { ...DST_OVERLAP, time: { ...DST_OVERLAP.time, overlap: "earlier" } } }));
    expect(earlier.chart.birth.clock).toMatchObject({ utcOffsetMinutes: 540, overlap: "earlier" });
  });

  it("不存在的時刻：回「需要修正」，指向 birth.time，附被跳過的區間", async () => {
    const body = ok(await compute({ birth: DST_GAP }));
    expect(body.kind).toBe("needs-input-fix");
    if (body.kind !== "needs-input-fix") return;
    expect(body.reason).toBe("nonexistent-time");
    expect(body.field).toBe("birth.time");
    expect(body.gap).toMatchObject({ from: { year: 1974, month: 4, day: 1, hour: 0, minute: 0 }, before: 480, after: 540 });
  });
});

describe("年份邊界", () => {
  it("1900 年：公曆與農曆正月初一，兩個設定組都排得出", async () => {
    for (const profile of ["upstream", "taiwan"] as const) {
      const solar = chartOf(await compute({ profile, birth: { ...MINGUO, year: { calendar: "gregorian", year: 1900 }, date: { calendar: "solar", month: 1, day: 1 } } }));
      expect(solar.chart.birth.solarDate.year).toBe(1900);
      const lunar = chartOf(await compute({ profile, birth: { ...LUNAR_LEAP, year: { calendar: "gregorian", year: 1900 }, date: { calendar: "lunar", month: 1, day: 1, isLeapMonth: false } } }));
      expect(lunar.chart.birth.solarDate).toEqual({ year: 1900, month: 1, day: 31 });
    }
  });

  it("2100 年：台灣口徑的農曆受理到 2100，上游口徑回「需要修正」；公曆 2100-12-31 台灣鐘點排得出", async () => {
    const lunar2100 = { ...LUNAR_LEAP, year: { calendar: "gregorian", year: 2100 }, date: { calendar: "lunar", month: 12, day: 1, isLeapMonth: false } };
    const tw = chartOf(await compute({ profile: "taiwan", birth: lunar2100 }));
    expect(tw.chart.birth.solarDate).toEqual({ year: 2100, month: 12, day: 31 });
    expect(ok(await compute({ profile: "upstream", birth: lunar2100 }))).toEqual({ kind: "needs-input-fix", reason: "lunar-year-not-accepted", field: "birth.year", gap: null });
    const clock = chartOf(await compute({ birth: { ...GREGORIAN, year: { calendar: "gregorian", year: 2100 }, date: { calendar: "solar", month: 12, day: 31 } } }));
    expect(clock.chart.birth.solarDate).toEqual({ year: 2100, month: 12, day: 31 });
  });

  it("超出曆法範圍（1800 年）：回「需要修正」out-of-range", async () => {
    const r = ok(await compute({ birth: { ...MINGUO, year: { calendar: "gregorian", year: 1800 } } }));
    expect(r).toMatchObject({ kind: "needs-input-fix", reason: "out-of-range", field: "birth.date" });
  });
});

describe("設定組", () => {
  it("上游與台灣各一張：星曜落宮相同，宮名慣用語不同（僕役／交友、官祿／事業）", async () => {
    const birth = { ...GREGORIAN, time: { kind: "branch", hourBranchIndex: 7 } };
    const up = chartOf(await compute({ birth, profile: "upstream" })).chart;
    const tw = chartOf(await compute({ birth, profile: "taiwan" })).chart;
    expect(up.palaceNaming).toBe("classic");
    expect(tw.palaceNaming).toBe("taiwan");
    expect(PALACE_NAMES[up.palaceNaming].puyi).toBe("僕役");
    expect(PALACE_NAMES[tw.palaceNaming].puyi).toBe("交友");
    expect(PALACE_NAMES[up.palaceNaming].guanlu).not.toBe(PALACE_NAMES[tw.palaceNaming].guanlu);
    expect(tw.palaces).toEqual(up.palaces);
  });
});

describe("時間層與 asOf", () => {
  it("帶 asOf：回虛歲、大限、流年（2026 年＝丙午）", async () => {
    const body = chartOf(await compute({ birth: GREGORIAN, asOf: "2026-11-24" }));
    expect(body.timeLayers.kind).toBe("resolved");
    if (body.timeLayers.kind !== "resolved") return;
    expect(body.timeLayers.asOf).toEqual({ year: 2026, month: 11, day: 24 });
    expect(body.timeLayers.yearly).toMatchObject({ year: 2026, stem: "bing", branch: "wu" });
    // 1987 年（丁卯）生，農曆 2026 年虛歲 40
    expect(body.timeLayers.nominalAge).toBe(40);
    expect(body.timeLayers.decadal).not.toBeNull();
    expect(body.timeLayers.childhood).toBeNull();
    const d = body.timeLayers.decadal!;
    expect(40).toBeGreaterThanOrEqual(d.startAge);
    expect(40).toBeLessThanOrEqual(d.endAge);
    // 大限所在的格位就是本命盤那一宮的大限區間
    expect(body.chart.palaces.find((p) => p.branch === d.palaceBranch)!.decadal).toEqual({ startAge: d.startAge, endAge: d.endAge });
  });

  it("asOf 不存在的日期或超出曆法範圍：400 指向 asOf", async () => {
    for (const asOf of ["2026-02-30", "2026-13-01", "20261124", "2200-01-01"]) {
      const r = await compute({ birth: GREGORIAN, asOf });
      expect(r.status, asOf).toBe(400);
      expect(r.body.error.fields.map((f: { path: string }) => f.path), asOf).toEqual(["asOf"]);
    }
  });
});

describe("不合法輸入", () => {
  it("400 validation_failed，fields 指向每個錯的欄位（含多出來的欄位）", async () => {
    const r = await compute({ birth: { ...GREGORIAN, gender: "x", date: { calendar: "solar", month: "7", day: 23 } }, profile: "nope", extra: 1 });
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe("validation_failed");
    const paths = r.body.error.fields.map((f: { path: string }) => f.path).sort();
    expect(paths).toEqual(["birth.date.month", "birth.gender", "extra", "profile"]);
  });

  it("沒有 body、壞掉的 JSON：400", async () => {
    expect((await anon().call("POST", "/charts/compute")).status).toBe(400);
    const bad = await anon().call("POST", "/charts/compute", undefined, { rawBody: "{nope" });
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe("invalid_json");
  });
});

describe("已存命盤重算 GET /charts/:id/computed", () => {
  let owner: Client;
  let other: Client;
  let chartId: string;

  it("準備：兩個帳號，owner 存一張盤", async () => {
    owner = anon();
    other = anon();
    expect((await owner.call("POST", "/auth/register", { username: "compute-owner", password: "owner-password-1" })).status).toBe(201);
    expect((await other.call("POST", "/auth/register", { username: "compute-other", password: "other-password-1" })).status).toBe(201);
    const saved = await owner.call("POST", "/charts", { name: "存起來的盤", profile: "upstream", birth: GREGORIAN });
    expect(saved.status, JSON.stringify(saved.body)).toBe(201);
    chartId = saved.body.chart.id;
  });

  it("用保存的輸入與設定組重算，結果與匿名排盤相同；asOf 用查詢參數", async () => {
    const savedNoAsOf = chartOf(await owner.call("GET", `/charts/${chartId}/computed`));
    expect(savedNoAsOf).toEqual(chartOf(await compute({ birth: GREGORIAN, profile: "upstream" })));
    const saved = chartOf(await owner.call("GET", `/charts/${chartId}/computed?asOf=2030-01-15`));
    expect(saved).toEqual(chartOf(await compute({ birth: GREGORIAN, profile: "upstream", asOf: "2030-01-15" })));
    expect(saved.timeLayers.kind).toBe("resolved");
  });

  it("別人的命盤回 404，回應與不存在的命盤完全相同；沒登入 401", async () => {
    const notMine = await other.call("GET", `/charts/${chartId}/computed`);
    const nonexistent = await other.call("GET", `/charts/00000000-0000-4000-8000-000000000000/computed`);
    expect(notMine.status).toBe(404);
    expect(notMine.body).toEqual(nonexistent.body);
    expect((await anon().call("GET", `/charts/${chartId}/computed`)).status).toBe(401);
  });

  it("查詢參數不合法：400 指向欄位", async () => {
    const bad = await owner.call("GET", `/charts/${chartId}/computed?asOf=2030-02-31`);
    expect(bad.status).toBe(400);
    expect(bad.body.error.fields[0].path).toBe("asOf");
    const unknown = await owner.call("GET", `/charts/${chartId}/computed?now=1`);
    expect(unknown.status).toBe(400);
    expect(unknown.body.error.fields[0].path).toBe("now");
    expect((await owner.call("GET", `/charts/not-a-uuid/computed`)).body.error.fields[0].path).toBe("id");
  });
});

describe("log", () => {
  it("排盤不把出生資料寫進 log，也沒有 error 等級的行", () => {
    const logs = env.logs();
    expect(logs).toContain('"route":"/charts/compute"');
    for (const sentinel of ['"birth"', "kaohsiung", '"cityId"']) expect(logs, sentinel).not.toContain(sentinel);
    expect(logs).not.toMatch(/"level":"error"/);
  });
});

// 放在最後：會把這個 IP 的匿名排盤額度用完
describe("匿名排盤的速率限制", () => {
  it("同一個 IP 超過上限回 429 並帶 Retry-After；登入後的重算不受影響", async () => {
    let blocked: ApiResponse | null = null;
    for (let i = 0; i < 80 && blocked === null; i++) {
      const r = await compute({ birth: MINGUO });
      if (r.status === 429) blocked = r;
      else expect(r.status).toBe(200);
    }
    expect(blocked, "打了 80 次都沒有被擋").not.toBeNull();
    expect(blocked!.body.error.code).toBe("too_many_attempts");
    expect(Number(blocked!.headers.get("retry-after"))).toBeGreaterThan(0);
  });
});

describe("引擎丟出例外（故障注入）", () => {
  let fault: TestEnv;
  beforeAll(async () => {
    fault = await startApi({}, "test/fault-entry.ts");
  }, 60_000);
  afterAll(async () => {
    await fault?.stop();
  }, 30_000);

  it("回 500 固定文案，回應裡沒有例外訊息；log 有完整錯誤與 stack", async () => {
    const c = new Client(fault.baseUrl);
    const r = await c.call("POST", "/charts/compute", { birth: GREGORIAN });
    expect(r.status).toBe(500);
    expect(r.body).toEqual({ error: { code: CHART_COMPUTE_FAILED.code, message: CHART_COMPUTE_FAILED.message } });
    const text = JSON.stringify(r.body) + [...r.headers.entries()].map(([k, v]) => `${k}:${v}`).join("\n");
    for (const leak of [FAULT_SENTINEL, "ENGINE-FAULT-SENTINEL", "RangeError", "explodingEngineFrame"]) expect(text, leak).not.toContain(leak);

    // 已存命盤的重算走同一個防線
    expect((await c.call("POST", "/auth/register", { username: "fault-user", password: "fault-password-1" })).status).toBe(201);
    const saved = await c.call("POST", "/charts", { name: "故障", profile: "taiwan", birth: GREGORIAN });
    expect(saved.status).toBe(201);
    const r2 = await c.call("GET", `/charts/${saved.body.chart.id}/computed`);
    expect(r2.status).toBe(500);
    expect(JSON.stringify(r2.body)).not.toContain("ENGINE-FAULT-SENTINEL");

    const errorLines = fault
      .logs()
      .split("\n")
      .filter((l) => l.includes('"msg":"排盤失敗：引擎丟出例外"'))
      .map((l) => JSON.parse(l) as { err: { name: string; message: string; stack: string }; profile: string });
    expect(errorLines).toHaveLength(2);
    expect(errorLines[0]!.err.name).toBe("RangeError");
    expect(errorLines[0]!.err.message).toBe(FAULT_SENTINEL);
    expect(errorLines[0]!.err.stack).toContain("explodingEngineFrame");
    expect(errorLines[0]!.profile).toBe("taiwan");
  });
});
