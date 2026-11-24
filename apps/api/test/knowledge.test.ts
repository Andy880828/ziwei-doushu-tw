// 知識圖譜接進 api（P3-4b）：載入失敗的四種原因、倪師層開關、出處卡端點的權限與單元驗證、健康檢查。
// 每種情境各起一個真的 API 子程序（環境變數不同），都接替身閘道：要確定擋下 AI 的是圖譜，而不是閘道沒設定。
import { randomUUID } from "node:crypto";
import { healthResponseSchema, sourceCardsResponseSchema } from "@ziwei/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FAKE_MODEL, FAKE_PRICE_TABLE, startFakeGateway, type FakeGateway } from "./fake-gateway.ts";
import { Client, runCli, startApi, type TestEnv } from "./harness.ts";
import { FIXTURE_ATTRIBUTION, FIXTURE_TEXT, knowledgeFixture } from "./knowledge-fixture.ts";

const BIRTH = {
  year: { calendar: "gregorian", year: 1990 },
  date: { calendar: "solar", month: 5, day: 17 },
  time: { kind: "taiwan-clock", hour: 8, minute: 20, cityId: "taipei" },
  gender: "male",
} as const;

type Scenario = "off" | "on" | "notConfigured" | "missing" | "garbage" | "mismatch";
const envs = {} as Record<Scenario, TestEnv>;
let gw: FakeGateway;

beforeAll(async () => {
  gw = await startFakeGateway();
  const f = knowledgeFixture();
  const llm = { LLM_GATEWAY_URL: gw.url, LLM_GATEWAY_KEY: "sk-fake-test-key", LLM_MODEL_MAIN: FAKE_MODEL, LLM_PRICE_TABLE: FAKE_PRICE_TABLE };
  const plan: Record<Scenario, NodeJS.ProcessEnv> = {
    off: llm, // 不設 APP_NI_LAYER：預設關閉
    on: { ...llm, APP_NI_LAYER: "on" },
    notConfigured: { ...llm, KNOWLEDGE_GRAPH_PATH: "" },
    missing: { ...llm, KNOWLEDGE_GRAPH_PATH: f.missing },
    garbage: { ...llm, KNOWLEDGE_GRAPH_PATH: f.garbage },
    mismatch: { ...llm, KNOWLEDGE_GRAPH_PATH: f.mismatch },
  };
  const started = await Promise.all(Object.entries(plan).map(async ([k, e]) => [k, await startApi(e)] as const));
  for (const [k, e] of started) envs[k as Scenario] = e;
}, 120_000);
afterAll(async () => {
  await Promise.all(Object.values(envs).map((e) => e.stop()));
  await gw?.close();
}, 60_000);

const logLines = (e: TestEnv): any[] =>
  e
    .logs()
    .split("\n")
    .filter((l) => l.startsWith("{"))
    .map((l) => JSON.parse(l));

/** 註冊、保存一張盤；approve 時由管理員核可 AI 額度 */
async function userWithChart(e: TestEnv, name: string, approve: boolean): Promise<{ c: Client; chartId: string }> {
  const c = new Client(e.baseUrl);
  expect((await c.call("POST", "/auth/register", { username: name, password: `${name}-password-123` })).status).toBe(201);
  const chart = await c.call("POST", "/charts", { name: `${name} 的盤`, profile: "taiwan", birth: BIRTH });
  expect(chart.status).toBe(201);
  if (approve) {
    const adminName = `admin${randomUUID().slice(0, 6)}`;
    expect((await runCli(e.dbConfig, ["create-admin", adminName], "admin-password-123\n")).code).toBe(0);
    const admin = new Client(e.baseUrl);
    expect((await admin.call("POST", "/auth/login", { username: adminName, password: "admin-password-123" })).status).toBe(200);
    const me = await c.call("GET", "/me");
    expect((await admin.call("POST", `/admin/users/${me.body.user.id}/ai-approval`, { grantUsd: "1" })).status).toBe(200);
  }
  return { c, chartId: chart.body.chart.id };
}

const runInput = (chartId: string): unknown => ({
  threadId: randomUUID(),
  runId: randomUUID(),
  state: { chartId },
  messages: [{ id: randomUUID(), role: "user", content: "我的事業如何？" }],
  tools: [],
  context: [],
  forwardedProps: {},
});

async function agentRun(e: TestEnv, c: Client, chartId: string): Promise<{ status: number; contentType: string | null; body: string }> {
  const res = await fetch(`${e.baseUrl}/agent/run`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "text/event-stream", cookie: c.cookie! },
    body: JSON.stringify(runInput(chartId)),
  });
  return { status: res.status, contentType: res.headers.get("content-type"), body: await res.text() };
}

const sourcesPath = (chartId: string, q: Record<string, string>): string => `/charts/${chartId}/sources?${new URLSearchParams(q).toString()}`;
const AS_OF = "2026-06-01";

describe("載入失敗：AI 解讀停用，其餘照常（API 不掛）", () => {
  const cases: { s: Scenario; reason: string; path: boolean }[] = [
    { s: "notConfigured", reason: "not_configured", path: false },
    { s: "missing", reason: "file_missing", path: true },
    { s: "garbage", reason: "file_invalid", path: true },
    { s: "mismatch", reason: "fact_dictionary_mismatch", path: true },
  ];
  for (const { s, reason, path } of cases) {
    it(`${reason}：/health 列出原因；AI 端點與出處卡 503 knowledge_unavailable、閘道 0 次；排盤與命盤照常；log 寫原因${path ? "與路徑" : ""}、不寫檔案內容`, async () => {
      const e = envs[s];
      const h = await new Client(e.baseUrl).call("GET", "/health");
      expect(h.status).toBe(200);
      expect(healthResponseSchema.parse(h.body)).toEqual({ status: "ok", knowledge: { status: "unavailable", reason } });

      const u = await userWithChart(e, `k${s.toLowerCase()}`, true);
      const before = gw.requests.length;
      const r = await agentRun(e, u.c, u.chartId);
      expect(r.status).toBe(503);
      expect(r.contentType).toMatch(/^application\/json/u);
      expect(JSON.parse(r.body).error.code).toBe("knowledge_unavailable");
      expect(r.body).not.toContain(reason); // 原因只給管理員看（/health、log），不在 AI 端點的回應
      expect(gw.requests.length).toBe(before);

      const src = await u.c.call("GET", sourcesPath(u.chartId, { topic: "career", asOf: AS_OF, units: "content:1" }));
      expect([src.status, src.body.error.code]).toEqual([503, "knowledge_unavailable"]);

      // 其餘照常：排盤（匿名與保存的盤）、讀取命盤
      expect((await u.c.call("GET", `/charts/${u.chartId}/computed?asOf=${AS_OF}`)).body.kind).toBe("chart");
      expect((await new Client(e.baseUrl).call("POST", "/charts/compute", { birth: BIRTH })).status).toBe(200);
      expect((await u.c.call("GET", `/charts/${u.chartId}`)).status).toBe(200);

      const line = logLines(e).find((l) => l.module === "api:knowledge" || String(l.module).endsWith("knowledge"));
      expect(line, "要有一行 knowledge 模組的 log").toBeDefined();
      expect([line.level, line.reason]).toEqual(["warn", reason]);
      if (path) expect(line.path).toBe(knowledgeFixture()[s === "missing" ? "missing" : s === "garbage" ? "garbage" : "mismatch"]);
      expect(e.logs()).not.toContain("KG-SENTINEL-CONTENT");
      if (s === "mismatch") expect(line.fileFactDigest).toBe("000000000000");
    });
  }
});

describe("倪師層（APP_NI_LAYER）：全站一個值，改變工具與出處卡的輸出", () => {
  it("/health：不設＝off，設 on＝on", async () => {
    expect((await new Client(envs.off.baseUrl).call("GET", "/health")).body.knowledge).toEqual({ status: "ready", niLayer: "off" });
    expect((await new Client(envs.on.baseUrl).call("GET", "/health")).body.knowledge).toEqual({ status: "ready", niLayer: "on" });
  });

  it("設了不認得的值：拒絕啟動，不默默當成預設值", async () => {
    await expect(startApi({ APP_NI_LAYER: "yes" })).rejects.toThrow(/APP_NI_LAYER 只能是 on 或 off/u);
  }, 60_000);

  it("lookup_readings：開啟時有 pure 與原版的 mixed，關閉時一個倪師單元都沒有", async () => {
    const out: Record<"on" | "off", any> = {} as never;
    for (const s of ["on", "off"] as const) {
      const u = await userWithChart(envs[s], `ni${s}`, true);
      gw.enqueue({ blocks: [{ type: "tool_use", name: "lookup_readings", input: { topic: "career" } }] }, { blocks: [{ type: "text", text: "好。" }] });
      const r = await agentRun(envs[s], u.c, u.chartId);
      expect(r.status).toBe(200);
      const result = r.body
        .split("\n")
        .filter((l) => l.startsWith("data: "))
        .map((l) => JSON.parse(l.slice(6)))
        .find((e) => e.type === "TOOL_CALL_RESULT");
      out[s] = JSON.parse(result.content);
    }
    const ids = (x: any): string[] => x.單元.map((u: { id: string }) => u.id);
    expect(ids(out.on)).toEqual(["structure:10", "content:1", "content:2", "content:3", "content:4", "render:1"]);
    expect(out.on.單元.filter((u: Record<string, unknown>) => u.倪師內容).map((u: { id: string }) => u.id)).toEqual(["content:2", "content:3", "content:4"]);
    expect(out.on.單元.find((u: { id: string }) => u.id === "content:4").文字).toBe(FIXTURE_TEXT.c4Original);
    expect(ids(out.off)).toEqual(["structure:10", "content:1", "content:4", "render:1"]);
    expect(out.off.單元.filter((u: Record<string, unknown>) => u.倪師內容)).toEqual([]);
    expect(out.off.單元.find((u: { id: string }) => u.id === "content:4").文字).toBe(FIXTURE_TEXT.c4);
  });

  it("出處卡：開啟時倪師單元帶 niContent；關閉時同一個 pure 單元被拒、mixed 換成去倪師版本（ncFree）", async () => {
    const on = await userWithChart(envs.on, "cardon", false);
    const r = await on.c.call("GET", sourcesPath(on.chartId, { topic: "career", asOf: AS_OF, units: "content:2,content:4" }));
    expect(r.status).toBe(200);
    expect(r.body.cards.map((c: any) => [c.key, c.nc, c.niContent, c.ncFree, c.text])).toEqual([
      ["content:2", "pure", true, false, FIXTURE_TEXT.c2],
      ["content:4", "mixed", true, false, FIXTURE_TEXT.c4Original],
    ]);
    const off = await userWithChart(envs.off, "cardoff", false);
    const rejected = await off.c.call("GET", sourcesPath(off.chartId, { topic: "career", asOf: AS_OF, units: "content:2" }));
    expect([rejected.status, rejected.body.cards]).toEqual([200, [{ key: "content:2", status: "unavailable" }]]);
    const v = await off.c.call("GET", sourcesPath(off.chartId, { topic: "career", asOf: AS_OF, units: "content:4" }));
    expect(v.body.cards.map((c: any) => [c.nc, c.niContent, c.ncFree, c.text])).toEqual([["none", false, true, FIXTURE_TEXT.c4]]);
  });
});

describe("出處卡端點 GET /charts/:id/sources", () => {
  let owner: { c: Client; chartId: string };
  let other: { c: Client; chartId: string };
  beforeAll(async () => {
    owner = await userWithChart(envs.off, "srcowner", false);
    other = await userWithChart(envs.off, "srcother", false);
  });

  it("自己的盤 200：回應符合 contracts 的 schema（strict），帶繁體文字、授權、來源名稱與來源標註；依請求順序", async () => {
    const r = await owner.c.call("GET", sourcesPath(owner.chartId, { topic: "career", asOf: AS_OF, units: "render:1,content:1,structure:10" }));
    expect(r.status).toBe(200);
    const body = sourceCardsResponseSchema.parse(r.body);
    expect(body.cards.flatMap((c) => (c.status === "ok" ? [[c.key, c.category, c.text]] : []))).toEqual([
      ["render:1", "render", FIXTURE_TEXT.r1],
      ["content:1", "content", FIXTURE_TEXT.c1],
      ["structure:10", "structure", FIXTURE_TEXT.s10],
    ]);
    for (const c of body.cards) expect(c.status === "ok" ? [c.license, c.source] : c).toEqual(["CC-BY-4.0", { id: 1, name: "測試資料集", attribution: FIXTURE_ATTRIBUTION, license: "CC-BY-4.0" }]);
  });

  it("別人的盤 404（與不存在相同）；未登入 401", async () => {
    const q = { topic: "career", asOf: AS_OF, units: "content:1" };
    const r = await owner.c.call("GET", sourcesPath(other.chartId, q));
    const none = await owner.c.call("GET", sourcesPath(randomUUID(), q));
    expect([r.status, r.body]).toEqual([404, none.body]);
    expect(none.status).toBe(404);
    expect((await new Client(envs.off.baseUrl).call("GET", sourcesPath(owner.chartId, q))).status).toBe(401);
  });

  it("逐單元回報：不存在、屬於別的主題的單元只有那一個是 unavailable，其餘照常（200）；格式、主題、asOf、數量、重複仍是 400", async () => {
    const bad = async (q: Record<string, string>): Promise<any> => {
      const r = await owner.c.call("GET", sourcesPath(owner.chartId, q));
      expect(r.status).toBe(400);
      return r.body.error.fields.map((f: { path: string; code: string }) => [f.path, f.code]);
    };
    const mixed = await owner.c.call("GET", sourcesPath(owner.chartId, { topic: "career", asOf: AS_OF, units: "content:1,content:999,content:5" }));
    expect(mixed.status).toBe(200);
    expect(mixed.body.cards.map((c: { key: string; status: string }) => [c.key, c.status])).toEqual([
      ["content:1", "ok"],
      ["content:999", "unavailable"],
      ["content:5", "unavailable"],
    ]);
    // unavailable 的那一筆不帶內容
    expect(mixed.body.cards[1]).toEqual({ key: "content:999", status: "unavailable" });
    // content:5 在 health 主題查得到
    expect((await owner.c.call("GET", sourcesPath(owner.chartId, { topic: "health", asOf: AS_OF, units: "content:5" }))).body.cards[0].status).toBe("ok");
    expect(await bad({ topic: "career", asOf: AS_OF, units: "1" })).toEqual([["units.0", "invalid_format"]]);
    expect((await bad({ topic: "nope", asOf: AS_OF, units: "content:1" }))[0][0]).toBe("topic");
    expect((await bad({ topic: "career", asOf: "2026-02-30", units: "content:1" }))[0][0]).toBe("asOf");
    expect(await bad({ topic: "career", asOf: "1800-01-01", units: "content:1" })).toEqual([["asOf", "out_of_range"]]);
    expect((await bad({ topic: "career", asOf: AS_OF, units: Array.from({ length: 9 }, (_, i) => `content:${i}`).join(",") }))[0][0]).toBe("units");
    expect((await bad({ topic: "career", asOf: AS_OF, units: "content:1,content:1" }))[0][0]).toBe("units");
    expect((await bad({ topic: "career", asOf: AS_OF }))[0][0]).toBe("units");
  });

  it("log：沒有 error 等級；不記單元的文字", () => {
    expect(logLines(envs.off).filter((l) => l.level === "error").map((l) => `${l.module} ${l.msg}`)).toEqual([]);
    expect(envs.off.logs()).not.toContain(FIXTURE_TEXT.c1);
  });
});
