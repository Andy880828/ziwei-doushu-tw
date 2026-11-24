// 命盤總覽白話端點（P7-W7a）的整合測試：真的 API 子程序＋真的 HTTP／SSE＋替身閘道（fake-gateway.ts）＋測試小圖譜（knowledge-fixture.ts）。
// 小圖譜只有 career（content:1、3、4、render:1、structure:10；倪師層關閉時 content:2 不在讀本）與 health（content:5）有讀本，
// 其餘四段是空讀本：它們不送 LLM、直接 failed no_reading。所以一張盤自動生成只會有 2 次 LLM 呼叫。
// 事件一律過兩道契約檢查：官方 JSON Schema（形狀）與 @ag-ui/client 的 verifyEvents（順序）。
// 同一檔內的測試依序執行，後面的區塊用到前面建立的帳號與命盤。
import type { BaseEvent } from "@ag-ui/core";
import { checkEventSequence, checkEventShapes } from "@ziwei/agent/contract";
import { A2UI_SURFACE_ACTIVITY_TYPE, HEALTH_DISCLAIMER, OVERVIEW_GENERATED_SECTIONS, overviewOperationsSchema } from "@ziwei/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { OVERVIEW_PROMPT_VERSION, OVERVIEW_SYSTEM_PROMPT } from "../src/overview/prompt.ts";
import { FAKE_MODEL, FAKE_PRICE_TABLE, startFakeGateway, type FakeGateway, type RecordedRequest, type Script } from "./fake-gateway.ts";
import { Client, runCli, startApi, type TestEnv } from "./harness.ts";

let env: TestEnv;
let gw: FakeGateway;

beforeAll(async () => {
  gw = await startFakeGateway();
  env = await startApi({ LLM_GATEWAY_URL: gw.url, LLM_GATEWAY_KEY: "sk-fake-test-key", LLM_MODEL_MAIN: FAKE_MODEL, LLM_PRICE_TABLE: FAKE_PRICE_TABLE });
}, 60_000);
afterAll(async () => {
  await env?.stop();
  await gw?.close();
}, 30_000);

const BIRTH = {
  year: { calendar: "gregorian", year: 1990 },
  date: { calendar: "solar", month: 5, day: 17 },
  time: { kind: "taiwan-clock", hour: 8, minute: 20, cityId: "taipei" },
  gender: "male",
} as const;
const GW_SECRET = "GW-SECRET-MESSAGE-sk-live-91ab";

interface SseResult {
  status: number;
  contentType: string | null;
  events: BaseEvent[];
  json: any;
}

async function runOverview(c: Client | null, chartId: string, body: unknown = {}, opts: { abortWhen?: (events: BaseEvent[]) => boolean } = {}): Promise<SseResult> {
  const ctl = new AbortController();
  const headers: Record<string, string> = { "content-type": "application/json", accept: "text/event-stream" };
  if (c?.cookie) headers.cookie = c.cookie;
  const res = await fetch(`${env.baseUrl}/charts/${chartId}/overview/run`, { method: "POST", headers, body: JSON.stringify(body), signal: ctl.signal });
  const contentType = res.headers.get("content-type");
  if (!contentType?.startsWith("text/event-stream")) return { status: res.status, contentType, events: [], json: await res.json() };
  const events: BaseEvent[] = [];
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let buf = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i: number;
      while ((i = buf.indexOf("\n\n")) >= 0) {
        const frame = buf.slice(0, i);
        buf = buf.slice(i + 2);
        const data = frame.split("\n").find((l) => l.startsWith("data: "));
        if (data) events.push(JSON.parse(data.slice(6)) as BaseEvent);
      }
      if (opts.abortWhen?.(events)) {
        ctl.abort();
        break;
      }
    }
  } catch (err) {
    if (!(err instanceof Error && err.name === "AbortError")) throw err;
  }
  return { status: res.status, contentType, events, json: null };
}

async function expectContract(events: readonly BaseEvent[]): Promise<void> {
  expect(checkEventShapes(events)).toEqual([]);
  expect(await checkEventSequence(events)).toBeNull();
}
const types = (events: readonly BaseEvent[]): string[] => events.map((e) => e.type);
const ofType = <T = any>(events: readonly BaseEvent[], t: string): T[] => events.filter((e) => e.type === t) as T[];

const userText = (b: RecordedRequest["body"]): string => JSON.stringify(b.messages);
const isCareer = (b: RecordedRequest["body"]): boolean => userText(b).includes("content:1｜");
const isHealth = (b: RecordedRequest["body"]): boolean => userText(b).includes("content:5｜");
/** 契約形狀（陣列）→ 模型實際交的形狀（編號欄位，見 prompt.ts 的 OVERVIEW_OUTPUT_SCHEMA） */
const asSlots = (o: any): unknown => {
  if (typeof o !== "object" || o === null) return o;
  const slots = (xs: unknown, p: string) => (Array.isArray(xs) ? Object.fromEntries(xs.map((x, i) => [`${p}${i + 1}`, x])) : xs);
  return { ...o, keywords: slots(o.keywords, "k"), points: slots(o.points, "p"), quotes: slots(o.quotes, "q") };
};
const json = (o: unknown, extra: Partial<Script> = {}): Script => ({ blocks: [{ type: "text", text: JSON.stringify(asSlots(o)) }], usage: { input: 1000, output: 50 }, ...extra });
const CAREER_OK = { prose: "事業宜穩定發展，守住手上的位置比四處冒進更有利，按部就班累積。", keywords: ["穩定", "守成"], points: ["宜守成", "挑穩定的平臺"], quotes: ["content:1", "content:4"] };
const HEALTH_OK = { prose: "生活作息是這張盤最要顧好的地方，規律的步調能讓精神與體力都更平穩。", keywords: ["作息"], points: ["作息要規律"], quotes: ["content:5"] };
const careerScript = (o: unknown = CAREER_OK, extra: Partial<Script> = {}): Script => ({ ...json(o, extra), match: isCareer });
const healthScript = (o: unknown = HEALTH_OK, extra: Partial<Script> = {}): Script => ({ ...json(o, extra), match: isHealth });

async function rowsOf(chartId: string): Promise<{ section_id: string; status: string; error_code: string | null; params: any; ni_layer: boolean; prompt_version: string; lunar_year: number }[]> {
  return (await env.db.query(`SELECT section_id, status, error_code, params, ni_layer, prompt_version, lunar_year FROM chart_overview_sections WHERE chart_id = $1 ORDER BY section_id`, [chartId])).rows;
}
async function usageCount(userId: string): Promise<number> {
  return Number((await env.db.query(`SELECT COUNT(*)::int AS n FROM ai_quota_ledger WHERE user_id = $1 AND kind = 'usage'`, [userId])).rows[0].n);
}
const stateOf = (ops: any, section: string): string => ops[1].updateComponents.components.find((c: any) => c.component === "Section" && c.section === section).state;
const lastSnapshot = (events: readonly BaseEvent[]): any => ofType(events, "ACTIVITY_SNAPSHOT").at(-1);

describe("提示詞（P1 結論要收緊的三點與健康規則）", () => {
  it("健康段不點名臟腑或器官、不勸檢查就醫、不給診斷與用藥；伴侶用「對方／另一半」；白話只說讀本裡有的事；不附聲明文字", () => {
    const p = OVERVIEW_SYSTEM_PROMPT;
    expect(p).toContain("不點名任何臟腑或器官");
    expect(p).toContain("不勸使用者去檢查或就醫");
    expect(p).toContain("不寫疾病診斷");
    expect(p).toContain("不給用藥建議");
    expect(p).toContain("一律稱「對方」或「另一半」，不用「他」「她」");
    expect(p).toContain("白話只能說讀本裡有的事");
    expect(p).toContain("不附任何聲明或警語文字");
    expect(p).not.toContain(HEALTH_DISCLAIMER);
  });
});

// ── 帳號與命盤 ──

let admin: Client;
type Who = "amy" | "ben" | "cara" | "dan";
const users: Record<Who, { c: Client; id: string; chartId: string }> = {} as never;
async function newChart(c: Client, name: string): Promise<string> {
  const r = await c.call("POST", "/charts", { name, profile: "taiwan", birth: BIRTH });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.chart.id;
}
async function setupUser(name: Who, grantUsd: string | null): Promise<void> {
  const c = new Client(env.baseUrl);
  const r = await c.call("POST", "/auth/register", { username: name, password: `${name}-password-123` });
  expect(r.status).toBe(201);
  if (grantUsd) expect((await admin.call("POST", `/admin/users/${r.body.user.id}/ai-approval`, { grantUsd })).status).toBe(200);
  users[name] = { c, id: r.body.user.id, chartId: await newChart(c, `${name} 的盤`) };
}

describe("準備", () => {
  it("管理員；amy 核可 5 美元、ben 未核可、cara 核可後額度用完、dan 核可（命盤給別人冒用）", async () => {
    const cli = await runCli(env.dbConfig, ["create-admin", "ov-admin"], "ov-admin-password-1\n");
    expect(cli.code, cli.out).toBe(0);
    admin = new Client(env.baseUrl);
    expect((await admin.call("POST", "/auth/login", { username: "ov-admin", password: "ov-admin-password-1" })).status).toBe(200);
    await setupUser("amy", "5");
    await setupUser("ben", null);
    await setupUser("cara", "0.01");
    await setupUser("dan", "5");
    await env.db.query(`INSERT INTO ai_quota_ledger (user_id, kind, amount_usd, litellm_call_id) VALUES ($1, 'usage', -0.02, 'ov-test-exhaust')`, [users.cara.id]);
  });
});

describe("開串流前擋下：一個 LLM 請求都不送", () => {
  it("未登入：GET／POST／DELETE 都是 401", async () => {
    const before = gw.requests.length;
    const anon = new Client(env.baseUrl);
    expect((await anon.call("GET", `/charts/${users.amy.chartId}/overview`)).status).toBe(401);
    expect((await runOverview(null, users.amy.chartId)).status).toBe(401);
    expect((await anon.call("DELETE", `/charts/${users.amy.chartId}/overview`)).status).toBe(401);
    expect(gw.requests.length).toBe(before);
  });

  it("別人的盤：GET／POST／DELETE 都 404，與不存在的盤回應相同；沒有寫入任何列", async () => {
    const before = gw.requests.length;
    const missing = "00000000-0000-4000-8000-000000000000";
    const g = await users.amy.c.call("GET", `/charts/${users.dan.chartId}/overview`);
    expect(g.status).toBe(404);
    expect(g.body).toEqual((await users.amy.c.call("GET", `/charts/${missing}/overview`)).body);
    const p = await runOverview(users.amy.c, users.dan.chartId);
    expect(p.status).toBe(404);
    expect(p.json).toEqual((await runOverview(users.amy.c, missing)).json);
    expect((await users.amy.c.call("DELETE", `/charts/${users.dan.chartId}/overview`)).status).toBe(404);
    expect(gw.requests.length).toBe(before);
    expect(await rowsOf(users.dan.chartId)).toEqual([]);
  });

  it("未核可：403 ai_not_approved，閘道 0 次、沒有寫入；GET 的 autoGenerate 是 false", async () => {
    const before = gw.requests.length;
    const r = await runOverview(users.ben.c, users.ben.chartId);
    expect(gw.requests.length, "未核可送出了 LLM 請求").toBe(before);
    expect(r.status).toBe(403);
    expect(r.contentType).toMatch(/application\/json/);
    expect(r.json.error.code).toBe("ai_not_approved");
    expect(await rowsOf(users.ben.chartId)).toEqual([]);
    const g = await users.ben.c.call("GET", `/charts/${users.ben.chartId}/overview`);
    expect(g.status).toBe(200);
    expect(g.body.autoGenerate).toBe(false);
  });

  it("額度用完：403 ai_quota_exhausted，閘道 0 次", async () => {
    const before = gw.requests.length;
    const r = await runOverview(users.cara.c, users.cara.chartId);
    expect(r.status).toBe(403);
    expect(r.json.error.code).toBe("ai_quota_exhausted");
    expect(gw.requests.length).toBe(before);
  });

  it("輸入不合法：400、不開串流（year 段、不認得的段、重複、空陣列、多出欄位）", async () => {
    const before = gw.requests.length;
    for (const body of [{ sections: ["year"] }, { sections: ["nope"] }, { sections: ["career", "career"] }, { sections: [] }, { extra: 1 }]) {
      const r = await runOverview(users.amy.c, users.amy.chartId, body);
      expect(r.status, JSON.stringify(body)).toBe(400);
      expect(r.json.error.code).toBe("validation_failed");
    }
    expect((await runOverview(users.amy.c, "not-a-uuid")).status).toBe(400);
    expect(gw.requests.length).toBe(before);
  });
});

describe("自動生成一張盤", () => {
  it("GET（生成前）：全部 skeleton、沒有 generatedAt、autoGenerate true；過 overviewOperationsSchema", async () => {
    const g = await users.amy.c.call("GET", `/charts/${users.amy.chartId}/overview`);
    expect(g.status).toBe(200);
    expect(g.body.autoGenerate).toBe(true);
    expect(g.body.asOf).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    overviewOperationsSchema.parse(g.body.operations);
    expect(g.body.sections.map((s: any) => s.state)).toEqual(["skeleton", "skeleton", "skeleton", "skeleton", "skeleton", "skeleton", "skeleton"]);
    expect(g.body.sections.at(-1).section).toBe("year");
  });

  it("POST run：只對有讀本的兩段送 LLM（year 與空讀本不送）；每段完成送整份 ACTIVITY_SNAPSHOT（固定 messageId）；落庫與記帳", async () => {
    const before = gw.requests.length;
    const usageBefore = await usageCount(users.amy.id);
    gw.enqueue(careerScript(), healthScript());
    const r = await runOverview(users.amy.c, users.amy.chartId);
    expect(r.status).toBe(200);
    await expectContract(r.events);
    expect(types(r.events)[0]).toBe("RUN_STARTED");
    expect(types(r.events).at(-1)).toBe("RUN_FINISHED");
    expect(types(r.events)).not.toContain("STATE_DELTA");
    const snaps = ofType(r.events, "ACTIVITY_SNAPSHOT");
    expect(snaps).toHaveLength(OVERVIEW_GENERATED_SECTIONS.length);
    expect(new Set(snaps.map((s) => s.messageId))).toEqual(new Set([`overview_${users.amy.chartId}`]));
    for (const s of snaps) {
      expect(s.activityType).toBe(A2UI_SURFACE_ACTIVITY_TYPE);
      expect(s.replace).toBe(true);
      overviewOperationsSchema.parse(s.content.a2ui_operations);
    }
    const ops = lastSnapshot(r.events).content.a2ui_operations;
    expect(stateOf(ops, "career")).toBe("ready");
    expect(stateOf(ops, "health")).toBe("ready");
    expect(stateOf(ops, "overview")).toBe("failed");
    expect(stateOf(ops, "year")).toBe("skeleton");

    // 只有兩次請求，而且是 career 與 health；請求形狀照 P1 定案
    const reqs = gw.requests.slice(before);
    expect(reqs).toHaveLength(2);
    expect(reqs.filter((q) => isCareer(q.body))).toHaveLength(1);
    expect(reqs.filter((q) => isHealth(q.body))).toHaveLength(1);
    for (const q of reqs) {
      expect(q.body.model).toBe(FAKE_MODEL);
      expect(q.body.max_tokens).toBe(1500);
      expect(q.body).not.toHaveProperty("thinking");
      expect(q.body).not.toHaveProperty("tools");
      expect((q.body.output_config as any).format.type).toBe("json_schema");
      // 數量上限放在格式裡：json_schema 不支援 maxItems，所以三個清單是編號欄位，模型交不出超過上限的那一個
      const props = (q.body.output_config as any).format.schema.properties;
      for (const [field, prefix, max] of [["keywords", "k", 3], ["points", "p", 3], ["quotes", "q", 2]] as const) {
        expect(props[field].type, field).toBe("object");
        expect(Object.keys(props[field].properties), field).toEqual(Array.from({ length: max }, (_, i) => `${prefix}${i + 1}`));
        expect(props[field].additionalProperties, field).toBe(false);
      }
      expect(q.body.system).toBe(OVERVIEW_SYSTEM_PROMPT);
      expect(q.body.messages).toHaveLength(1);
      // 倪師層關閉（測試預設）：倪師單元 content:2 不在讀本
      expect(userText(q.body)).not.toContain("content:2｜");
    }

    const rows = await rowsOf(users.amy.chartId);
    expect(rows.map((x) => `${x.section_id}:${x.status}:${x.error_code ?? ""}`).sort()).toEqual(
      ["career:ready:", "health:ready:", "love:failed:no_reading", "overview:failed:no_reading", "personality:failed:no_reading", "wealth:failed:no_reading"].sort(),
    );
    expect(rows.find((x) => x.section_id === "career")!.params).toEqual(CAREER_OK);
    expect(rows.every((x) => x.prompt_version === OVERVIEW_PROMPT_VERSION && x.ni_layer === false)).toBe(true);
    // 每次呼叫記帳：兩次呼叫兩筆
    expect(await usageCount(users.amy.id)).toBe(usageBefore + 2);
  });

  it("已有列（含 failed）就不自動生成：409 overview_exists、閘道 0 次；GET 回 ready、autoGenerate false", async () => {
    const before = gw.requests.length;
    const r = await runOverview(users.amy.c, users.amy.chartId);
    expect(r.status).toBe(409);
    expect(r.json.error.code).toBe("overview_exists");
    expect(gw.requests.length).toBe(before);
    const g = await users.amy.c.call("GET", `/charts/${users.amy.chartId}/overview`);
    expect(g.status).toBe(200);
    expect(g.body.autoGenerate).toBe(false);
    const ops = overviewOperationsSchema.parse(g.body.operations);
    expect(stateOf(ops, "career")).toBe("ready");
    const comps = ops[1].updateComponents.components as any[];
    expect(comps.filter((c) => c.component === "Quote" && c.id.startsWith("career_")).map((c) => [c.unitKey, c.topic, c.asOf])).toEqual([
      ["content:1", "career", g.body.asOf],
      ["content:4", "career", g.body.asOf],
    ]);
    expect(comps.find((c) => c.id === "career_prose").text).toBe(CAREER_OK.prose);
    expect(g.body.sections.find((s: any) => s.section === "overview")).toMatchObject({ state: "failed", errorCode: "no_reading" });
  });
});

describe("stale：讀取時比出來", () => {
  it("換了大限 → decadal_changed（只跨一年不算）；倪師層開 → 關 → ni_layer_off；引文不在現在的讀本 → quotes_unavailable", async () => {
    const id = users.amy.chartId;
    await env.db.query(`UPDATE chart_overview_sections SET lunar_year = lunar_year - 10 WHERE chart_id = $1 AND section_id = 'career'`, [id]);
    await env.db.query(`UPDATE chart_overview_sections SET ni_layer = true WHERE chart_id = $1 AND section_id = 'health'`, [id]);
    let g = await users.amy.c.call("GET", `/charts/${id}/overview`);
    let ops = overviewOperationsSchema.parse(g.body.operations);
    expect(stateOf(ops, "career")).toBe("stale");
    expect(stateOf(ops, "health")).toBe("stale");
    expect(g.body.sections.find((s: any) => s.section === "career").staleReasons).toEqual(["decadal_changed"]);
    expect(g.body.sections.find((s: any) => s.section === "health").staleReasons).toEqual(["ni_layer_off"]);
    // stale 的內容照樣給（按了才重生）
    expect((ops[1].updateComponents.components as any[]).some((c) => c.id === "career_prose")).toBe(true);

    // 同一個大限內的另一年：不算過期（跨年過期只針對今年運勢段，而 year 段不生成白話）
    const row = await env.db.query(`SELECT lunar_year, as_of FROM chart_overview_sections WHERE chart_id = $1 AND section_id = 'career'`, [id]);
    const genYear = (row.rows[0].lunar_year as number) + 10;
    const asOf = String(row.rows[0].as_of instanceof Date ? row.rows[0].as_of.toISOString().slice(0, 10) : row.rows[0].as_of).slice(0, 10);
    const comp = await users.amy.c.call("GET", `/charts/${id}/computed?asOf=${asOf}`);
    const years = comp.body.timeLayers.years as { year: number; decadalIndex: number | null }[];
    const nowIdx = years.find((y) => y.year === genYear)!.decadalIndex;
    const sibling = years.find((y) => y.year !== genYear && y.decadalIndex === nowIdx && nowIdx !== null)!.year;
    await env.db.query(`UPDATE chart_overview_sections SET lunar_year = $2 WHERE chart_id = $1 AND section_id = 'career'`, [id, sibling]);
    g = await users.amy.c.call("GET", `/charts/${id}/overview`);
    expect(g.body.sections.find((s: any) => s.section === "career").state).toBe("ready");

    await env.db.query(`UPDATE chart_overview_sections SET lunar_year = ${genYear}, params = jsonb_set(params, '{quotes}', '["content:2"]') WHERE chart_id = $1 AND section_id = 'career'`, [id]);
    g = await users.amy.c.call("GET", `/charts/${id}/overview`);
    ops = overviewOperationsSchema.parse(g.body.operations);
    expect(g.body.sections.find((s: any) => s.section === "career").staleReasons).toEqual(["quotes_unavailable"]);

    // 資料庫裡的參數不合契約：不顯示，當成 failed stored_invalid（log 有 error）
    await env.db.query(`UPDATE chart_overview_sections SET params = '{"prose":"x"}' WHERE chart_id = $1 AND section_id = 'career'`, [id]);
    g = await users.amy.c.call("GET", `/charts/${id}/overview`);
    expect(g.body.sections.find((s: any) => s.section === "career")).toMatchObject({ state: "failed", errorCode: "stored_invalid" });
  });

  it("單段重生：只送那一段（1 次請求），重生後回到 ready；其他段不動", async () => {
    const before = gw.requests.length;
    const healthBefore = (await rowsOf(users.amy.chartId)).find((x) => x.section_id === "health");
    gw.enqueue(careerScript());
    const r = await runOverview(users.amy.c, users.amy.chartId, { sections: ["career"] });
    expect(r.status).toBe(200);
    await expectContract(r.events);
    expect(gw.requests.length).toBe(before + 1);
    expect(isCareer(gw.requests.at(-1)!.body)).toBe(true);
    expect(ofType(r.events, "ACTIVITY_SNAPSHOT")).toHaveLength(1);
    expect(stateOf(lastSnapshot(r.events).content.a2ui_operations, "career")).toBe("ready");
    expect((await rowsOf(users.amy.chartId)).find((x) => x.section_id === "health")).toEqual(healthBefore);
  });

  it("重生失敗不蓋掉已有的白話：career 回不合法的參數 → 那一列仍是原本的 ready 參數", async () => {
    gw.enqueue(careerScript({ ...CAREER_OK, quotes: ["content:999"] }));
    const r = await runOverview(users.amy.c, users.amy.chartId, { sections: ["career"] });
    await expectContract(r.events);
    expect((await rowsOf(users.amy.chartId)).find((x) => x.section_id === "career")).toMatchObject({ status: "ready", params: CAREER_OK });
  });
});

describe("驗證模型輸出：只有出錯的那一段 failed", () => {
  it("引文不在讀本（content:999、倪師層關閉時的 content:2）→ 該段 failed quote_not_in_reading，另一段照樣 ready", async () => {
    const chartId = await newChart(users.amy.c, "引文探針");
    gw.enqueue(careerScript({ ...CAREER_OK, quotes: ["content:1", "content:999"] }), healthScript());
    const r = await runOverview(users.amy.c, chartId);
    await expectContract(r.events);
    expect(types(r.events).at(-1)).toBe("RUN_FINISHED");
    const rows = await rowsOf(chartId);
    expect(rows.find((x) => x.section_id === "career")).toMatchObject({ status: "failed", error_code: "quote_not_in_reading", params: null });
    expect(rows.find((x) => x.section_id === "health")).toMatchObject({ status: "ready" });

    const c2 = await newChart(users.amy.c, "倪師引文探針");
    gw.enqueue(careerScript({ ...CAREER_OK, quotes: ["content:2"] }), healthScript());
    await runOverview(users.amy.c, c2);
    expect((await rowsOf(c2)).find((x) => x.section_id === "career")).toMatchObject({ status: "failed", error_code: "quote_not_in_reading" });
  });

  it("白話夾帶單元鍵、超過上限、不是 JSON、max_tokens 停止 → invalid_output／stop_max_tokens", async () => {
    const chartId = await newChart(users.amy.c, "輸出探針");
    gw.enqueue(careerScript({ ...CAREER_OK, prose: `${CAREER_OK.prose}（content:1）` }), healthScript({ ...HEALTH_OK, keywords: ["一", "二", "三", "四"] }));
    await runOverview(users.amy.c, chartId);
    let rows = await rowsOf(chartId);
    expect(rows.find((x) => x.section_id === "career")).toMatchObject({ status: "failed", error_code: "invalid_output" });
    expect(rows.find((x) => x.section_id === "health")).toMatchObject({ status: "failed", error_code: "invalid_output" });

    gw.enqueue({ blocks: [{ type: "text", text: "不是 JSON" }], match: isCareer }, healthScript(HEALTH_OK, { stopReason: "max_tokens" }));
    await runOverview(users.amy.c, chartId, { sections: ["career", "health"] });
    rows = await rowsOf(chartId);
    expect(rows.find((x) => x.section_id === "career")).toMatchObject({ error_code: "invalid_output" });
    expect(rows.find((x) => x.section_id === "health")).toMatchObject({ error_code: "stop_max_tokens" });
    // log 不記模型寫的文字
    expect(env.logs()).not.toContain(CAREER_OK.prose);
  });
});

describe("閘道錯誤", () => {
  it("429：該段 failed llm_rate-limited、不重試；閘道原始訊息不進 log 與事件", async () => {
    const chartId = await newChart(users.amy.c, "429 探針");
    const before = gw.requests.length;
    gw.enqueue({ blocks: [], error: { status: 429, type: "rate_limit_error", code: "429", message: GW_SECRET }, match: isCareer }, healthScript());
    const r = await runOverview(users.amy.c, chartId);
    await expectContract(r.events);
    expect(gw.requests.length).toBe(before + 2);
    expect(types(r.events).at(-1)).toBe("RUN_FINISHED");
    expect((await rowsOf(chartId)).find((x) => x.section_id === "career")).toMatchObject({ status: "failed", error_code: "llm_rate-limited" });
    expect(JSON.stringify(r.events)).not.toContain(GW_SECRET);
    expect(env.logs()).toContain("rate_limit_error");
    expect(env.logs()).not.toContain(GW_SECRET);
  });

  it("全部失敗（401）：RUN_ERROR llm_configuration，固定文案", async () => {
    const chartId = await newChart(users.amy.c, "401 探針");
    const err = { status: 401, type: "token_not_found_in_db", code: "401", message: GW_SECRET };
    gw.enqueue({ blocks: [], error: err, match: isCareer }, { blocks: [], error: err, match: isHealth });
    const r = await runOverview(users.amy.c, chartId);
    await expectContract(r.events);
    const e = ofType(r.events, "RUN_ERROR")[0];
    expect(e).toMatchObject({ code: "llm_configuration" });
    expect(JSON.stringify(r.events)).not.toContain(GW_SECRET);
    expect(env.logs()).not.toContain(GW_SECRET);
  });
});

describe("斷線", () => {
  it("第一段完成後前端斷線：已完成的段留著，進行中的段被中止、不寫入", async () => {
    const chartId = await newChart(users.amy.c, "斷線探針");
    gw.enqueue(careerScript(), healthScript(HEALTH_OK, { hangAfterText: true }));
    const before = gw.requests.length;
    const r = await runOverview(users.amy.c, chartId, { sections: ["career", "health"] }, { abortWhen: (ev) => ev.some((e) => e.type === "ACTIVITY_SNAPSHOT") });
    expect(ofType(r.events, "ACTIVITY_SNAPSHOT")).toHaveLength(1);
    const health = gw.requests.slice(before).find((q) => isHealth(q.body))!;
    await health.closed;
    expect(health.closedEarly).toBe(true);
    // 等 API 收尾（log 寫出「總覽生成結束」）
    for (let i = 0; i < 100; i++) {
      if (env.logs().split("\n").some((l) => l.includes("總覽生成結束") && l.includes(chartId))) break;
      await new Promise((res) => setTimeout(res, 50));
    }
    const rows = await rowsOf(chartId);
    expect(rows.map((x) => `${x.section_id}:${x.status}`)).toEqual(["career:ready"]);
  });
});

describe("刪除", () => {
  it("DELETE 總覽：204、列清空、GET 回到 autoGenerate true", async () => {
    const id = users.amy.chartId;
    expect((await users.amy.c.call("DELETE", `/charts/${id}/overview`)).status).toBe(204);
    expect(await rowsOf(id)).toEqual([]);
    expect((await users.amy.c.call("GET", `/charts/${id}/overview`)).body.autoGenerate).toBe(true);
  });

  it("刪命盤、刪帳號後 SQL 查無列", async () => {
    const chartId = await newChart(users.dan.c, "要刪的盤");
    gw.enqueue(careerScript(), healthScript());
    await runOverview(users.dan.c, chartId);
    expect((await rowsOf(chartId)).length).toBe(6);
    expect((await users.dan.c.call("DELETE", `/charts/${chartId}`)).status).toBe(204);
    expect(await rowsOf(chartId)).toEqual([]);

    gw.enqueue(careerScript(), healthScript());
    await runOverview(users.dan.c, users.dan.chartId);
    expect((await rowsOf(users.dan.chartId)).length).toBe(6);
    expect((await users.dan.c.call("DELETE", "/me", { password: "dan-password-123" })).status).toBe(204);
    const left = await env.db.query(`SELECT COUNT(*)::int AS n FROM chart_overview_sections WHERE user_id = $1`, [users.dan.id]);
    expect(left.rows[0].n).toBe(0);
  });
});
