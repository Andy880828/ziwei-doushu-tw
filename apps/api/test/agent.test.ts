// AG-UI 端點（POST /agent/run）的整合測試：真的 API 子程序＋真的 HTTP／SSE＋替身閘道（test/fake-gateway.ts）。
// 不打真的閘道；真閘道的 smoke 在 agent.smoke.test.ts（預設跳過）。
// 每一輪送出的事件都要過兩道契約檢查：官方 JSON Schema（形狀）與 @ag-ui/client 的 verifyEvents（順序）。
// 同一檔內的測試依序執行，後面的區塊用到前面建立的帳號與命盤。
import { randomUUID } from "node:crypto";
import { HttpAgent } from "@ag-ui/client";
import type { BaseEvent } from "@ag-ui/core";
import { RUN_ERROR_MESSAGE, activityMessageId } from "@ziwei/agent";
import { checkEventSequence, checkEventShapes } from "@ziwei/agent/contract";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { A2UI_SURFACE_ACTIVITY_TYPE, HEALTH_DISCLAIMER, SUMMARY_CARD_CATALOG_ID, summaryCardOperationsSchema } from "@ziwei/contracts";
import { buildSystemPrompt } from "../src/agent/system-prompt.ts";
import { FAKE_MODEL, FAKE_PRICE_TABLE, startFakeGateway, type FakeGateway, type Script } from "./fake-gateway.ts";
import { Client, runCli, startApi, type TestEnv } from "./harness.ts";
import { FIXTURE_ATTRIBUTION, FIXTURE_TEXT } from "./knowledge-fixture.ts";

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

// ── 工具 ──

const BIRTH = {
  year: { calendar: "gregorian", year: 1990 },
  date: { calendar: "solar", month: 5, day: 17 },
  time: { kind: "taiwan-clock", hour: 8, minute: 20, cityId: "taipei" },
  gender: "male",
} as const;
/** 對話內容的哨兵：最後確認沒有出現在 log 裡 */
const SECRET_TEXT = "我的祕密問題-7f3a";

interface SseResult {
  status: number;
  contentType: string | null;
  events: BaseEvent[];
  /** 每個事件被 client 讀到的時間（performance.now()，毫秒）；用來守「串流不聚團」 */
  arrivals: { at: number; event: BaseEvent }[];
  json: any;
}

/** 打 /agent/run。SSE 一路讀到結束；abortWhen 回 true 時由前端主動斷線。 */
async function run(c: Client | null, input: unknown, opts: { abortWhen?: (events: BaseEvent[]) => boolean; signal?: AbortSignal } = {}): Promise<SseResult> {
  const ctl = new AbortController();
  opts.signal?.addEventListener("abort", () => ctl.abort(), { once: true });
  const headers: Record<string, string> = { "content-type": "application/json", accept: "text/event-stream" };
  if (c?.cookie) headers.cookie = c.cookie;
  const res = await fetch(`${env.baseUrl}/agent/run`, { method: "POST", headers, body: JSON.stringify(input), signal: ctl.signal });
  const contentType = res.headers.get("content-type");
  if (!contentType?.startsWith("text/event-stream")) return { status: res.status, contentType, events: [], arrivals: [], json: await res.json() };
  const events: BaseEvent[] = [];
  const arrivals: SseResult["arrivals"] = [];
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let buf = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      const at = performance.now();
      buf += dec.decode(value, { stream: true });
      let i: number;
      while ((i = buf.indexOf("\n\n")) >= 0) {
        const frame = buf.slice(0, i);
        buf = buf.slice(i + 2);
        const data = frame.split("\n").find((l) => l.startsWith("data: "));
        if (!data) continue;
        const event = JSON.parse(data.slice(6)) as BaseEvent;
        events.push(event);
        arrivals.push({ at, event });
      }
      if (opts.abortWhen?.(events)) {
        ctl.abort();
        break;
      }
    }
  } catch (err) {
    if (!(err instanceof Error && err.name === "AbortError")) throw err;
  }
  return { status: res.status, contentType, events, arrivals, json: null };
}

function input(threadId: string, over: Record<string, unknown> = {}): Record<string, unknown> {
  return { threadId, runId: randomUUID(), state: {}, messages: [], tools: [], context: [], forwardedProps: {}, ...over };
}
const userMsg = (content: string, id: string = randomUUID()): { id: string; role: "user"; content: string } => ({ id, role: "user", content });

async function expectContract(events: readonly BaseEvent[]): Promise<void> {
  expect(checkEventShapes(events)).toEqual([]);
  expect(await checkEventSequence(events)).toBeNull();
}
const types = (events: readonly BaseEvent[]): string[] => events.map((e) => e.type);
const ofType = <T = any>(events: readonly BaseEvent[], t: string): T[] => events.filter((e) => e.type === t) as T[];

/** 套用 JSON Patch（只用到 replace） */
function applyPatch(state: Record<string, unknown>, ops: { op: string; path: string; value: unknown }[]): Record<string, unknown> {
  const next = structuredClone(state);
  for (const o of ops) {
    expect(o.op).toBe("replace");
    next[o.path.slice(1)] = o.value;
  }
  return next;
}

async function messagesOf(threadId: string, userId: string): Promise<{ role: string; content: any }[]> {
  const r = await env.db.query<{ message: { role: string; content: any } }>(
    `SELECT m.message FROM conversation_messages m JOIN conversations c ON c.id = m.conversation_id WHERE c.agui_thread_id = $1 AND c.user_id = $2 ORDER BY m.seq`,
    [threadId, userId],
  );
  return r.rows.map((x) => x.message);
}
async function conversationRow(threadId: string, userId: string): Promise<any> {
  const r = await env.db.query(`SELECT * FROM conversations WHERE agui_thread_id = $1 AND user_id = $2`, [threadId, userId]);
  return r.rows[0] ?? null;
}

/** 等 API 的 log 出現符合條件的一行（log 是非同步寫出的）。 */
async function waitForLog(pred: (line: any) => boolean, timeoutMs = 5_000): Promise<any> {
  const start = Date.now();
  for (;;) {
    for (const raw of env.logs().split("\n")) {
      if (!raw.startsWith("{")) continue;
      const line = JSON.parse(raw);
      if (pred(line)) return line;
    }
    if (Date.now() - start > timeoutMs) throw new Error("等不到預期的 log 行");
    await new Promise((r) => setTimeout(r, 50));
  }
}
const logLines = (): any[] =>
  env
    .logs()
    .split("\n")
    .filter((l) => l.startsWith("{"))
    .map((l) => JSON.parse(l));

const CARD_TOOL_USE_ID = "toolu_card_ok";
const text = (t: string): Script => ({ blocks: [{ type: "text", text: t }] });

// ── 帳號與命盤 ──

let admin: Client;
const users: Record<"carol" | "dave" | "erin" | "frank", { c: Client; id: string; chartId: string }> = {} as never;

async function setupUser(name: "carol" | "dave" | "erin" | "frank", grantUsd: string | null): Promise<void> {
  const c = new Client(env.baseUrl);
  const r = await c.call("POST", "/auth/register", { username: name, password: `${name}-password-123` });
  expect(r.status).toBe(201);
  const chart = await c.call("POST", "/charts", { name: `${name} 的盤`, profile: "taiwan", birth: BIRTH });
  expect(chart.status, JSON.stringify(chart.body)).toBe(201);
  if (grantUsd) expect((await admin.call("POST", `/admin/users/${r.body.user.id}/ai-approval`, { grantUsd })).status).toBe(200);
  users[name] = { c, id: r.body.user.id, chartId: chart.body.chart.id };
}

describe("準備", () => {
  it("管理員與四個使用者：carol 核可 5 美元、dave 未核可、erin 核可 0.001 美元、frank 核可（命盤給別人冒用）", async () => {
    const cli = await runCli(env.dbConfig, ["create-admin", "agent-admin"], "agent-admin-password-1\n");
    expect(cli.code, cli.out).toBe(0);
    admin = new Client(env.baseUrl);
    expect((await admin.call("POST", "/auth/login", { username: "agent-admin", password: "agent-admin-password-1" })).status).toBe(200);
    await setupUser("carol", "5");
    await setupUser("dave", null);
    await setupUser("erin", "0.001");
    await setupUser("frank", "5");
  });
});

// ── 開串流前就擋下 ──

describe("開串流前擋下：一個 LLM 請求都不送", () => {
  it("未登入：401 unauthenticated", async () => {
    const before = gw.requests.length;
    const r = await run(null, input(randomUUID(), { messages: [userMsg("你好")] }));
    expect(r.status).toBe(401);
    expect(r.json.error.code).toBe("unauthenticated");
    expect(gw.requests.length).toBe(before);
  });

  it("未核可：403 ai_not_approved，閘道被呼叫 0 次，也沒有建立對話", async () => {
    const before = gw.requests.length;
    const threadId = randomUUID();
    const r = await run(users.dave.c, input(threadId, { state: { chartId: users.dave.chartId }, messages: [userMsg("你好")] }));
    expect(gw.requests.length, "未核可的帳號送出了 LLM 請求").toBe(before);
    expect(r.status).toBe(403);
    expect(r.contentType).toMatch(/application\/json/);
    expect(r.json.error.code).toBe("ai_not_approved");
    expect(await conversationRow(threadId, users.dave.id)).toBeNull();
  });

  it("輸入不合法：400、不開串流、欄位路徑指向錯處（官方 schema 與本服務的限制各一）", async () => {
    const before = gw.requests.length;
    const noThread = input(randomUUID(), { messages: [userMsg("你好")] });
    delete noThread.threadId;
    const a = await run(users.carol.c, noThread);
    expect(a.status).toBe(400);
    expect(a.contentType).toMatch(/application\/json/);
    expect(a.json.error.code).toBe("invalid_run_agent_input");

    const b = await run(users.carol.c, input(randomUUID(), { state: { chartId: users.carol.chartId }, messages: [userMsg("x".repeat(4001)), userMsg("含\u0000字元")] }));
    expect(b.status).toBe(400);
    expect(b.json.error.fields.map((f: { path: string; code: string }) => `${f.path}:${f.code}`)).toEqual(["messages.0.content:too_long", "messages.1.content:nul_char"]);

    const c = await run(users.carol.c, input(randomUUID(), { state: {}, messages: [userMsg("你好")] }));
    expect(c.status).toBe(400);
    expect(c.json.error.fields[0]).toMatchObject({ path: "state.chartId", code: "required" });
    // 錯誤訊息是中文（ajv 原文是英文，不直接回給前端）
    expect(JSON.stringify([a.json, b.json, c.json])).not.toMatch(/must have|Invalid input/);
    expect(gw.requests.length).toBe(before);
  });

  it("用別人的命盤 id 開新對話：404，跟不存在的命盤回應相同；閘道 0 次、沒建立對話", async () => {
    const before = gw.requests.length;
    const t1 = randomUUID();
    const other = await run(users.carol.c, input(t1, { state: { chartId: users.frank.chartId }, messages: [userMsg("你好")] }));
    const missing = await run(users.carol.c, input(randomUUID(), { state: { chartId: "00000000-0000-4000-8000-000000000000" }, messages: [userMsg("你好")] }));
    expect(other.status).toBe(404);
    expect(other.json).toEqual(missing.json);
    expect(gw.requests.length).toBe(before);
    expect(await conversationRow(t1, users.carol.id)).toBeNull();
  });
});

// ── 正常路徑 ──

describe("純文字一輪", () => {
  const threadId = randomUUID();
  let firstUserId: string;
  let firstAnswer: string;

  it("RUN_STARTED → STATE_SNAPSHOT → 文字 → RUN_FINISHED；系統提示帶健康聲明；訊息與花費寫進資料庫", async () => {
    const before = gw.requests.length;
    firstAnswer = "命宮有紫微星。";
    gw.enqueue({ ...text(firstAnswer), usage: { input: 1000, output: 50 } });
    const u = userMsg(`${SECRET_TEXT}：我的命宮有什麼？`);
    firstUserId = u.id;
    const r = await run(users.carol.c, input(threadId, { state: { chartId: users.carol.chartId }, messages: [u] }));
    expect(r.status).toBe(200);
    await expectContract(r.events);
    expect(types(r.events)).toEqual(["RUN_STARTED", "STATE_SNAPSHOT", "TEXT_MESSAGE_START", "TEXT_MESSAGE_CONTENT", "TEXT_MESSAGE_CONTENT", "TEXT_MESSAGE_END", "RUN_FINISHED"]);
    expect(ofType(r.events, "RUN_FINISHED")[0].outcome).toEqual({ type: "success" });
    // 第一輪沒帶完整 state：快照把預設值補齊，chartId 是後端綁定的那張
    expect(ofType(r.events, "STATE_SNAPSHOT")[0].snapshot).toEqual({ chartId: users.carol.chartId, timeLayer: { layer: "natal" }, focusPalace: null, sihuaPath: null, sanfang: null });

    expect(gw.requests.length).toBe(before + 1);
    const req = gw.requests.at(-1)!;
    expect(req.body.model).toBe(FAKE_MODEL);
    expect(req.body.system).toContain(HEALTH_DISCLAIMER);
    expect(req.body.tools?.map((t) => t.name).sort()).toEqual(["ask_user", "clear_marks", "focus_palace", "highlight_sanfang", "lookup_readings", "read_chart", "read_year", "set_time_layer", "show_sihua_path", "show_summary"]);
    expect(JSON.stringify(req.body.messages.at(-1))).toContain("<ui_state>");

    const msgs = await messagesOf(threadId, users.carol.id);
    expect(msgs.map((m) => m.role)).toEqual(["user", "assistant"]);
    expect(msgs[1]!.content).toEqual([{ type: "text", text: firstAnswer }]);
    // 花費：串流沒有花費標頭，用 usage × 單價算：1000×2/1e6 + 50×10/1e6 = 0.0025 美元，以 call id 記一筆
    const ledger = await env.db.query(`SELECT amount_usd::text AS a FROM ai_quota_ledger WHERE user_id = $1 AND litellm_call_id = $2`, [users.carol.id, req.callId]);
    expect(ledger.rows).toEqual([{ a: "-0.0025000000" }]);
  });

  it("第二輪：前端送回竄改過的 assistant 訊息與重送的舊 user 訊息，後端只採用新的 user 訊息", async () => {
    gw.enqueue(text("好的。"));
    const r = await run(
      users.carol.c,
      input(threadId, {
        state: { chartId: users.carol.chartId, timeLayer: { layer: "natal" }, focusPalace: null, sihuaPath: null, sanfang: null },
        messages: [userMsg("舊問題重送", firstUserId), { id: "a-1", role: "assistant", content: "竄改過的回答" }, userMsg("那財帛宮呢？")],
      }),
    );
    await expectContract(r.events);
    expect(types(r.events)).not.toContain("STATE_SNAPSHOT"); // state 合法就不送快照
    const sent = gw.requests.at(-1)!.body.messages;
    expect(sent.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
    expect(sent[1]!.content).toEqual([{ type: "text", text: firstAnswer }]);
    expect(JSON.stringify(sent)).not.toContain("竄改過的回答");
    expect(JSON.stringify(sent)).not.toContain("舊問題重送");
    expect((await messagesOf(threadId, users.carol.id)).length).toBe(4);
  });
});

describe("指盤工具與 STATE_DELTA", () => {
  it("read_chart 讀到十二宮；focus_palace、highlight_sanfang 改狀態並送 STATE_DELTA；參數不合法回 is_error 且不改狀態", async () => {
    const threadId = randomUUID();
    gw.enqueue(
      {
        blocks: [
          { type: "tool_use", name: "read_chart", input: {} },
          { type: "tool_use", name: "focus_palace", input: { palace: "caibo" } },
          { type: "tool_use", name: "highlight_sanfang", input: { palace: "ming" } },
          { type: "tool_use", name: "focus_palace", input: { palace: "不存在的宮" } },
        ],
      },
      text("財帛宮已標出。"),
    );
    const start = { chartId: users.carol.chartId, timeLayer: { layer: "natal" }, focusPalace: null, sihuaPath: null, sanfang: null };
    const r = await run(users.carol.c, input(threadId, { state: start, messages: [userMsg("看財帛宮")] }));
    await expectContract(r.events);
    expect(ofType(r.events, "TOOL_CALL_START").map((e) => e.toolCallName)).toEqual(["read_chart", "focus_palace", "highlight_sanfang", "focus_palace"]);
    const deltas = ofType<{ delta: { op: string; path: string; value: unknown }[] }>(r.events, "STATE_DELTA");
    expect(deltas.map((d) => d.delta)).toEqual([[{ op: "replace", path: "/focusPalace", value: "caibo" }], [{ op: "replace", path: "/sanfang", value: "ming" }]]);
    const final = deltas.reduce((s, d) => applyPatch(s, d.delta), start as Record<string, unknown>);
    expect(final).toMatchObject({ focusPalace: "caibo", sanfang: "ming" });

    const results = ofType<{ toolCallId: string; content: string }>(r.events, "TOOL_CALL_RESULT");
    const chart = JSON.parse(results[0]!.content);
    expect(chart.十二宮).toHaveLength(12);
    expect(JSON.parse(results[2]!.content).三方四正.map((p: { palace: string }) => p.palace)).toEqual(["ming", "guanlu", "caibo", "qianyi"]);
    // 第二次呼叫閘道：工具結果原樣送回，不合法的那一個是 is_error
    const toolResults = gw.requests.at(-1)!.body.messages.at(-1)!.content as { type: string; is_error?: boolean }[];
    expect(toolResults.map((b) => [b.type, b.is_error])).toEqual([
      ["tool_result", false],
      ["tool_result", false],
      ["tool_result", false],
      ["tool_result", true],
    ]);
    expect(ofType(r.events, "RUN_FINISHED")[0].outcome).toEqual({ type: "success" });
  });

  it("set_time_layer 與 show_sihua_path：時間層與四化路徑都用 domain 的 id；超出範圍的大限序號被拒絕", async () => {
    const threadId = randomUUID();
    gw.enqueue(
      {
        blocks: [
          { type: "tool_use", name: "set_time_layer", input: { layer: "decadal", decadalIndex: 99 } },
          { type: "tool_use", name: "set_time_layer", input: { layer: "yearly", year: 2026 } },
          { type: "tool_use", name: "show_sihua_path", input: { fromPalace: "ming", sihua: ["ji", "lu"] } },
          { type: "tool_use", name: "read_year", input: { year: 2026 } },
        ],
      },
      text("好。"),
    );
    const r = await run(users.carol.c, input(threadId, { state: { chartId: users.carol.chartId }, messages: [userMsg("2026 年呢？")] }));
    await expectContract(r.events);
    expect(ofType(r.events, "STATE_DELTA").map((d) => d.delta)).toEqual([
      [{ op: "replace", path: "/timeLayer", value: { layer: "yearly", year: 2026 } }],
      [{ op: "replace", path: "/sihuaPath", value: { fromPalace: "ming", sihua: ["lu", "ji"] } }],
    ]);
    const results = ofType<{ content: string }>(r.events, "TOOL_CALL_RESULT");
    expect(results[0]!.content).toMatch(/decadalIndex 要是 0–\d+ 的整數/);
    expect(JSON.parse(results[2]!.content).四化.map((x: { sihua: string }) => x.sihua)).toEqual(["lu", "ji"]);
    expect(JSON.parse(results[3]!.content)).toMatchObject({ 流年: 2026, 虛歲: 37 });
  });
});

describe("斷語工具與小結卡（倪師層預設關閉）", () => {
  // 小圖譜的內容見 knowledge-fixture.ts。asOf 是 API 換算的台灣今天
  const todayTaipei = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const threadId = randomUUID();
  let card: Record<string, unknown>;

  it("lookup_readings：回傳帶類別的單元 id 與繁體文字、出處標註；關閉時沒有任何倪師單元，mixed 換成審過的版本；空主題回「查不到」", async () => {
    gw.enqueue(
      {
        blocks: [
          { type: "tool_use", name: "lookup_readings", input: { topic: "career" } },
          { type: "tool_use", name: "lookup_readings", input: { topic: "love" } },
          { type: "tool_use", name: "lookup_readings", input: { topic: "不存在的主題" } },
        ],
      },
      text("查好了。"),
    );
    const r = await run(users.carol.c, input(threadId, { state: { chartId: users.carol.chartId }, messages: [userMsg("我的事業如何？")] }));
    await expectContract(r.events);
    const results = ofType<{ content: string }>(r.events, "TOOL_CALL_RESULT");
    const career = JSON.parse(results[0]!.content);
    expect(career.單元.map((u: { id: string }) => u.id)).toEqual(["structure:10", "content:1", "content:4", "render:1"]);
    expect(career.單元.some((u: Record<string, unknown>) => "倪師內容" in u)).toBe(false);
    expect(career.單元.find((u: { id: string }) => u.id === "content:4").文字).toBe(FIXTURE_TEXT.c4);
    expect(results[0]!.content).not.toContain(FIXTURE_TEXT.c2);
    expect(results[0]!.content).not.toContain(FIXTURE_TEXT.c4Original);
    expect(career.出處).toEqual([{ source: 1, 標註: FIXTURE_ATTRIBUTION }]);
    expect(career.依據日期).toBe(todayTaipei);
    expect(results[1]!.content).toMatch(/^查不到：這張盤在「感情婚姻」主題沒有任何斷語單元/u);
    const toolResults = gw.requests.at(-1)!.body.messages.at(-1)!.content as { is_error?: boolean }[];
    expect(toolResults.map((b) => b.is_error)).toEqual([false, false, true]);
  });

  it("show_summary：單元 id 必須是這張盤這個主題查得到的；不合格回 is_error、沒有 activity；合格才送 ACTIVITY_SNAPSHOT（A2UI v1.0，只有 id）並落庫", async () => {
    gw.enqueue(
      {
        blocks: [
          // 倪師層關閉時被移除的 pure 單元
          { type: "tool_use", name: "show_summary", input: { topic: "career", palaces: ["guanlu"], quotes: ["content:1", "content:2"], followUps: [] } },
          // 別的主題的單元
          { type: "tool_use", name: "show_summary", input: { topic: "career", palaces: ["guanlu"], quotes: ["content:5"], followUps: [] } },
          // 不存在、格式不對、重複、追問不是問句
          { type: "tool_use", name: "show_summary", input: { topic: "career", palaces: ["guanlu"], quotes: ["content:999"], followUps: [] } },
          { type: "tool_use", name: "show_summary", input: { topic: "career", palaces: ["guanlu"], quotes: ["1"], followUps: [] } },
          { type: "tool_use", name: "show_summary", input: { topic: "career", palaces: ["guanlu"], quotes: ["content:1", "content:1"], followUps: [] } },
          { type: "tool_use", name: "show_summary", input: { topic: "career", palaces: ["guanlu"], quotes: ["content:1"], followUps: ["這不是問句"] } },
          // 合格：同號的內容與渲染單元各算一個
          { id: CARD_TOOL_USE_ID, type: "tool_use", name: "show_summary", input: { topic: "career", palaces: ["guanlu", "caibo"], quotes: ["content:1", "render:1", "content:4"], followUps: ["財帛宮怎麼看？"] } },
        ],
      },
      text("先看官祿宮。"),
    );
    const start = { chartId: users.carol.chartId, timeLayer: { layer: "natal" }, focusPalace: null, sihuaPath: null, sanfang: null };
    const r = await run(users.carol.c, input(threadId, { state: start, messages: [userMsg("出處呢？")] }));
    await expectContract(r.events);
    const results = ofType<{ content: string }>(r.events, "TOOL_CALL_RESULT");
    expect(results[0]!.content).toContain("content:2");
    expect(results[1]!.content).toContain("content:5");
    expect(results[2]!.content).toContain("content:999");
    expect(results[3]!.content).toMatch(/^參數不合法/u);
    expect(results[4]!.content).toMatch(/不可重複/u);
    expect(results[5]!.content).toMatch(/^參數不合法/u);
    const toolResults = gw.requests.at(-1)!.body.messages.at(-1)!.content as { is_error?: boolean }[];
    expect(toolResults.map((b) => b.is_error)).toEqual([true, true, true, true, true, true, false]);
    // 共享狀態不再有出處卡：沒有 STATE_DELTA
    expect(ofType(r.events, "STATE_DELTA")).toEqual([]);
    const acts = ofType<{ messageId: string; activityType: string; content: { a2ui_operations: unknown } }>(r.events, "ACTIVITY_SNAPSHOT");
    expect(acts).toHaveLength(1);
    const act = acts[0]!;
    expect(act.activityType).toBe(A2UI_SURFACE_ACTIVITY_TYPE);
    expect(act.messageId).toBe(activityMessageId(CARD_TOOL_USE_ID));
    const ops = summaryCardOperationsSchema.parse(act.content.a2ui_operations);
    expect(ops[0].createSurface.catalogId).toBe(SUMMARY_CARD_CATALOG_ID);
    expect(ops[1].updateComponents.components.map((c) => c.component)).toEqual(["SummaryCard", "PalaceTag", "PalaceTag", "Quote", "Quote", "Quote", "FollowUp"]);
    expect(ops[1].updateComponents.components.flatMap((c) => (c.component === "Quote" ? [[c.unitKey, c.asOf]] : []))).toEqual([
      ["content:1", todayTaipei],
      ["render:1", todayTaipei],
      ["content:4", todayTaipei],
    ]);
    // 卡片上沒有任何單元的原文，只有 id
    expect(JSON.stringify(act.content)).not.toContain(FIXTURE_TEXT.c1);
    // 順序：ACTIVITY_SNAPSHOT 在該工具的 TOOL_CALL_RESULT 之前
    const order = types(r.events);
    expect(order.indexOf("ACTIVITY_SNAPSHOT")).toBeLessThan(order.lastIndexOf("TOOL_CALL_RESULT"));
    // 落庫：只有成功的那一次留下一列，內容原樣
    const rows = await env.db.query(
      `SELECT a.tool_use_id, a.activity_type, a.content FROM conversation_activities a JOIN conversations c ON c.id = a.conversation_id WHERE c.agui_thread_id = $1 AND c.user_id = $2`,
      [threadId, users.carol.id],
    );
    expect(rows.rows).toEqual([{ tool_use_id: CARD_TOOL_USE_ID, activity_type: A2UI_SURFACE_ACTIVITY_TYPE, content: act.content }]);
    // 送給 Claude 的紀錄不含 activity 的內容
    expect(JSON.stringify(gw.requests.at(-1)!.body.messages)).not.toContain("a2ui_operations");
    card = act.content as Record<string, unknown>;
  });

  it("重新整理：對話 API 回傳 activity；asOf 是落庫時那一天，跨日不會被換成今天", async () => {
    const conv = (await users.carol.c.call("GET", "/conversations")).body.conversations.find((c: { threadId: string | null }) => c.threadId === threadId);
    const first = await users.carol.c.call("GET", `/conversations/${conv.id}`);
    expect(first.body.conversation.activities).toEqual([{ toolUseId: CARD_TOOL_USE_ID, messageId: activityMessageId(CARD_TOOL_USE_ID), activityType: A2UI_SURFACE_ACTIVITY_TYPE, content: card }]);
    // 模擬「卡片是較早的一天出的」：把落庫內容的 asOf 改成較早的日期，之後讀回來必須還是那一天，不是今天
    const OLD = "2026-01-01";
    await env.db.query(`UPDATE conversation_activities SET content = replace(content::text, $1::text, $2::text)::jsonb WHERE conversation_id = $3`, [todayTaipei, OLD, conv.id]);
    const later = await users.carol.c.call("GET", `/conversations/${conv.id}`);
    const comps = summaryCardOperationsSchema.parse(later.body.conversation.activities[0].content.a2ui_operations)[1].updateComponents.components;
    expect(comps.flatMap((c) => ("asOf" in c ? [c.asOf] : []))).toEqual([OLD, OLD, OLD, OLD]);
    await env.db.query(`UPDATE conversation_activities SET content = replace(content::text, $2::text, $1::text)::jsonb WHERE conversation_id = $3`, [todayTaipei, OLD, conv.id]);
  });

  it("下一輪的 state 沒有 sourceCard 也不被校正；出處端點用卡片裡的 asOf 與單元鍵取得內容", async () => {
    gw.enqueue(text("好。"));
    const state = { chartId: users.carol.chartId, timeLayer: { layer: "natal" }, focusPalace: null, sihuaPath: null, sanfang: null };
    const r = await run(users.carol.c, input(threadId, { state, messages: [userMsg("謝謝")] }));
    await expectContract(r.events);
    expect(types(r.events)).not.toContain("STATE_SNAPSHOT");
    const keys = ["content:1", "render:1", "content:4"];
    const res = await users.carol.c.call("GET", `/charts/${users.carol.chartId}/sources?topic=career&asOf=${todayTaipei}&units=${keys.join(",")}`);
    expect(res.status).toBe(200);
    expect(res.body.cards.map((x: { key: string; status: string; text: string }) => [x.key, x.status, x.text])).toEqual([
      ["content:1", "ok", FIXTURE_TEXT.c1],
      ["render:1", "ok", FIXTURE_TEXT.r1],
      ["content:4", "ok", FIXTURE_TEXT.c4],
    ]);
  });

  it("刪對話與刪帳號：activity 隨之消失（SQL 斷言查不到）；別人的對話 404、未登入 401", async () => {
    // 單獨的帳號與對話，不動前面測試用的 carol
    const c = new Client(env.baseUrl);
    const reg = await c.call("POST", "/auth/register", { username: "gina", password: "gina-password-123" });
    expect(reg.status).toBe(201);
    const uid: string = reg.body.user.id;
    const chart = await c.call("POST", "/charts", { name: "gina 的盤", profile: "taiwan", birth: BIRTH });
    expect((await admin.call("POST", `/admin/users/${uid}/ai-approval`, { grantUsd: "1" })).status).toBe(200);
    const makeCard = async (tid: string): Promise<void> => {
      gw.enqueue({ blocks: [{ type: "tool_use", name: "show_summary", input: { topic: "career", palaces: ["guanlu"], quotes: ["content:1"], followUps: [] } }] }, text("好。"));
      const r = await run(c, input(tid, { state: { chartId: chart.body.chart.id }, messages: [userMsg("事業？")] }));
      expect(ofType(r.events, "ACTIVITY_SNAPSHOT")).toHaveLength(1);
    };
    const count = async (): Promise<number> => Number((await env.db.query(`SELECT count(*)::int AS n FROM conversation_activities WHERE user_id = $1`, [uid])).rows[0].n);
    const t1 = randomUUID();
    const t2 = randomUUID();
    await makeCard(t1);
    await makeCard(t2);
    expect(await count()).toBe(2);
    const convs = (await c.call("GET", "/conversations")).body.conversations as { id: string; threadId: string }[];
    const conv1 = convs.find((x) => x.threadId === t1)!;
    expect((await users.carol.c.call("GET", `/conversations/${conv1.id}`)).status).toBe(404);
    expect((await new Client(env.baseUrl).call("GET", `/conversations/${conv1.id}`)).status).toBe(401);
    expect((await c.call("DELETE", `/conversations/${conv1.id}`)).status).toBe(204);
    expect(await count()).toBe(1);
    expect((await c.call("DELETE", "/me", { password: "gina-password-123" })).status).toBe(204);
    expect(await count()).toBe(0);
    const orphans = await env.db.query(`SELECT count(*)::int AS n FROM conversation_activities a WHERE NOT EXISTS (SELECT 1 FROM conversations c WHERE c.id = a.conversation_id)`);
    expect(orphans.rows[0].n).toBe(0);
  });
});

describe("前端送來的 state 被校正", () => {
  it("竄改的欄位退回預設、chartId 換回後端綁定的盤、多出的欄位拿掉；送 STATE_SNAPSHOT，log 只記欄位名稱", async () => {
    const threadId = randomUUID();
    gw.enqueue(text("好。"));
    const tampered = {
      chartId: users.carol.chartId,
      timeLayer: { layer: "decadal", decadalIndex: 99 },
      focusPalace: "bogus-palace",
      sihuaPath: { fromPalace: "ming", sihua: ["ji", "lu", "ji"] },
      sanfang: "fuqi",
      // 舊版前端還會送的 sourceCard：共享狀態已經沒有這個欄位，當成多出的欄位拿掉
      sourceCard: { topic: "career", asOf: "2026-01-01", units: ["content:999"] },
      secretInjected: "x",
    };
    const r = await run(users.carol.c, input(threadId, { state: tampered, messages: [userMsg("你好")] }));
    await expectContract(r.events);
    const snap = ofType(r.events, "STATE_SNAPSHOT")[0].snapshot;
    expect(snap).toEqual({ chartId: users.carol.chartId, timeLayer: { layer: "natal" }, focusPalace: null, sihuaPath: { fromPalace: "ming", sihua: ["lu", "ji"] }, sanfang: "fuqi" });
    // 既有對話換盤：送別人的盤 id 會被換回對話綁定的那張
    gw.enqueue(text("好。"));
    const r2 = await run(users.carol.c, input(threadId, { state: { ...snap, chartId: users.frank.chartId }, messages: [userMsg("再一次")] }));
    expect(ofType(r2.events, "STATE_SNAPSHOT")[0].snapshot.chartId).toBe(users.carol.chartId);
    expect(JSON.stringify(gw.requests.at(-1)!.body.messages.at(-1))).not.toContain(users.frank.chartId);

    const line = await waitForLog((l) => l.msg === "前端送來的 state 被校正" && String(l.correctedFields).includes("secretInjected"));
    expect(line.correctedFields).toBe("sourceCard,secretInjected,timeLayer,focusPalace,sihuaPath.sihua");
    expect(JSON.stringify(line)).not.toContain("bogus-palace");
  });
});

describe("反問", () => {
  const threadId = randomUUID();
  let interruptId: string;

  it("ask_user：不送 TOOL_CALL_* 事件，以 RUN_FINISHED interrupt 結束；待答反問存進資料庫", async () => {
    gw.enqueue({ blocks: [{ type: "text", text: "我先確認一下。" }, { type: "tool_use", name: "ask_user", input: { question: "2015 年有換工作嗎？", options: ["有", "沒有"] } }] });
    const r = await run(users.carol.c, input(threadId, { state: { chartId: users.carol.chartId }, messages: [userMsg("看我的事業")] }));
    await expectContract(r.events);
    expect(types(r.events).filter((t) => t.startsWith("TOOL_CALL"))).toEqual([]);
    const fin = ofType(r.events, "RUN_FINISHED")[0];
    expect(fin.outcome.type).toBe("interrupt");
    expect(fin.outcome.interrupts).toHaveLength(1);
    expect(fin.outcome.interrupts[0]).toMatchObject({ reason: "ask_user", message: "2015 年有換工作嗎？" });
    interruptId = fin.outcome.interrupts[0].id;
    expect((await conversationRow(threadId, users.carol.id)).pending_interrupts).toHaveLength(1);
  });

  it("對話載入 API（重新整理頁面後）：列表與單筆都帶 threadId；單筆帶待答反問，只有 AG-UI Interrupt、不外送 toolUseId", async () => {
    const list = await users.carol.c.call("GET", `/conversations?chartId=${users.carol.chartId}`);
    const conv = list.body.conversations.find((c: { threadId: string | null }) => c.threadId === threadId);
    expect(conv).toBeDefined();
    const one = await users.carol.c.call("GET", `/conversations/${conv.id}`);
    expect(one.status).toBe(200);
    expect(one.body.conversation.threadId).toBe(threadId);
    expect(one.body.conversation.pendingInterrupts).toEqual([
      { id: interruptId, reason: "ask_user", message: "2015 年有換工作嗎？", responseSchema: { type: "object", properties: { answer: { type: "string", enum: ["有", "沒有"] } }, required: ["answer"] } },
    ]);
    expect(JSON.stringify(one.body)).not.toContain("toolUseId");
  });

  it("繞過 client、沒帶 resume 直接打端點（還夾了新訊息）：原樣再送一次中斷，不呼叫閘道，對話紀錄不動", async () => {
    const before = gw.requests.length;
    const rowBefore = await conversationRow(threadId, users.carol.id);
    const msgsBefore = await messagesOf(threadId, users.carol.id);
    const r = await run(users.carol.c, input(threadId, { state: { chartId: users.carol.chartId }, messages: [userMsg("不理你的問題")] }));
    await expectContract(r.events);
    expect(types(r.events)).toEqual(["RUN_STARTED", "RUN_FINISHED"]);
    const fin = ofType(r.events, "RUN_FINISHED")[0];
    expect(fin.outcome).toMatchObject({ type: "interrupt", interrupts: [{ id: interruptId }] });
    expect(gw.requests.length).toBe(before);
    expect(await messagesOf(threadId, users.carol.id)).toEqual(msgsBefore);
    const rowAfter = await conversationRow(threadId, users.carol.id);
    expect(rowAfter.seen_user_message_ids).toEqual(rowBefore.seen_user_message_ids);
    expect(rowAfter.updated_at).toEqual(rowBefore.updated_at);
  });

  it("續跑：resume 轉成那個 tool_use 的 tool_result，成功結束並清掉待答反問", async () => {
    gw.enqueue(text("了解，2015 年換過工作。"));
    const r = await run(users.carol.c, input(threadId, { state: { chartId: users.carol.chartId }, resume: [{ interruptId, status: "resolved", payload: { answer: "有" } }] }));
    await expectContract(r.events);
    expect(ofType(r.events, "RUN_FINISHED")[0].outcome).toEqual({ type: "success" });
    const msgs = gw.requests.at(-1)!.body.messages;
    const toolUse = (msgs.at(-2)!.content as { type: string; id?: string }[]).find((b) => b.type === "tool_use")!;
    const answer = (msgs.at(-1)!.content as { type: string; tool_use_id?: string; content?: string }[]).find((b) => b.type === "tool_result")!;
    expect(answer.tool_use_id).toBe(toolUse.id);
    expect(JSON.parse(answer.content!)).toEqual({ answer: "有" });
    expect((await conversationRow(threadId, users.carol.id)).pending_interrupts).toEqual([]);
    const conv = (await users.carol.c.call("GET", "/conversations")).body.conversations.find((c: { threadId: string | null }) => c.threadId === threadId);
    expect((await users.carol.c.call("GET", `/conversations/${conv.id}`)).body.conversation.pendingInterrupts).toEqual([]);
  });
});

describe("取消與斷線", () => {
  it("官方 client abortRun()：client 端看到 RUN_ERROR code abort；後端中止閘道請求（undici 層 AbortError），半截回答不寫進紀錄", async () => {
    const threadId = randomUUID();
    gw.enqueue({ blocks: [{ type: "text", text: "這是一段很長的回答，會在中途被取消。" }], hangAfterText: true });
    const before = gw.requests.length;
    const agent = new HttpAgent({ url: `${env.baseUrl}/agent/run`, headers: { cookie: users.carol.c.cookie! }, threadId, initialState: { chartId: users.carol.chartId } });
    agent.messages.push(userMsg("講長一點") as never);
    let errorCode: string | undefined;
    let runId: string | undefined;
    let sawText = false;
    await agent
      .runAgent(
        {},
        {
          onRunStartedEvent: ({ event }) => {
            runId = event.runId;
          },
          onTextMessageContentEvent: () => {
            sawText = true;
            agent.abortRun();
          },
          onRunErrorEvent: ({ event }) => {
            errorCode = event.code;
          },
        },
      )
      .catch(() => undefined);
    expect(sawText).toBe(true);
    expect(errorCode).toBe("abort"); // 取消在 client 端長得像錯誤：畫面要用 code 判斷，不可顯示成錯誤
    expect(gw.requests.length).toBe(before + 1);
    const req = gw.requests.at(-1)!;
    await req.closed;
    expect(req.closedEarly).toBe(true);
    await waitForLog((l) => l.msg === "閘道請求已取消" && l.errorName === "AbortError");
    const end = await waitForLog((l) => l.msg === "AI 一輪結束" && l.runId === runId);
    expect(end.outcome).toBe("aborted");
    expect(end.writesAfterClose).toBe(0);
    const msgs = await messagesOf(threadId, users.carol.id);
    expect(msgs.map((m) => m.role)).toEqual(["user"]);
    expect(JSON.stringify(msgs)).not.toContain("這是一段很長");
  });

  it("前端直接斷線：斷線後一個事件都不送；同一個 thread 進行中再打一輪回 409；中途斷掉的呼叫記成「花費未知」的 warn", async () => {
    const threadId = randomUUID();
    gw.enqueue({ blocks: [{ type: "text", text: "另一段會被中斷的回答。" }], hangAfterText: true });
    const r = await run(users.carol.c, input(threadId, { state: { chartId: users.carol.chartId }, messages: [userMsg("說說看")] }), {
      abortWhen: (events) => events.some((e) => e.type === "TEXT_MESSAGE_CONTENT"),
    });
    const req = gw.requests.at(-1)!;
    await req.closed;
    expect(req.closedEarly).toBe(true);
    const runId = (r.events[0] as { runId?: string }).runId;
    const end = await waitForLog((l) => l.msg === "AI 一輪結束" && l.runId === runId);
    expect(end.outcome).toBe("aborted");
    expect(end.eventsWritten).toBe(r.events.length); // 伺服器寫出的事件數＝前端斷線前收到的數量
    expect(end.writesAfterClose).toBe(0);
    expect((await messagesOf(threadId, users.carol.id)).map((m) => m.role)).toEqual(["user"]);
    const warn = await waitForLog((l) => l.msg === "LLM 呼叫的花費記不進額度帳本" && l.callId === req.callId);
    expect(warn).toMatchObject({ level: "warn", reason: "unknown-cost", costReason: "incomplete-call", callOutcome: "aborted" });
  });

  it("同一個 thread 已有一輪在跑：第二個請求 409 run_in_progress，不呼叫閘道", async () => {
    const threadId = randomUUID();
    gw.enqueue({ blocks: [{ type: "text", text: "第三段會被中斷的回答。" }], hangAfterText: true });
    let started = false;
    const disconnect = new AbortController();
    const first = run(users.carol.c, input(threadId, { state: { chartId: users.carol.chartId }, messages: [userMsg("一")] }), {
      signal: disconnect.signal,
      abortWhen: (events) => {
        started = events.some((e) => e.type === "TEXT_MESSAGE_CONTENT");
        return false;
      },
    });
    while (!started) await new Promise((r) => setTimeout(r, 20));
    const before = gw.requests.length;
    const second = await run(users.carol.c, input(threadId, { state: { chartId: users.carol.chartId }, messages: [userMsg("二")] }));
    expect(second.status).toBe(409);
    expect(second.json.error.code).toBe("run_in_progress");
    expect(gw.requests.length).toBe(before);
    // 收尾：前端斷線結束第一輪，鎖要釋放
    const firstRunId = (await (async () => {
      disconnect.abort();
      return (await first).events[0] as { runId?: string };
    })()).runId;
    await waitForLog((l) => l.msg === "AI 一輪結束" && l.runId === firstRunId);
    gw.enqueue(text("好。"));
    const third = await run(users.carol.c, input(threadId, { state: { chartId: users.carol.chartId }, messages: [userMsg("三")] }));
    expect(third.status).toBe(200);
  });
});

describe("額度扣用", () => {
  it("額度在一輪中途用完：這一輪照樣跑完（不中途打斷），下一輪才以 403 ai_quota_exhausted 擋下、閘道 0 次", async () => {
    // erin 只有 0.001 美元；每次呼叫 0.0025 美元，第一次呼叫後餘額就是負的
    const threadId = randomUUID();
    gw.enqueue({ blocks: [{ type: "tool_use", name: "focus_palace", input: { palace: "ming" } }] }, text("命宮如上。"));
    const r = await run(users.erin.c, input(threadId, { state: { chartId: users.erin.chartId }, messages: [userMsg("看命宮")] }));
    await expectContract(r.events);
    expect(ofType(r.events, "RUN_FINISHED")[0].outcome).toEqual({ type: "success" });
    const bal = await env.db.query(`SELECT SUM(amount_usd)::text AS b FROM ai_quota_ledger WHERE user_id = $1`, [users.erin.id]);
    expect(bal.rows[0].b).toBe("-0.0040000000");

    const before = gw.requests.length;
    const again = await run(users.erin.c, input(threadId, { state: { chartId: users.erin.chartId }, messages: [userMsg("再問一次")] }));
    expect(again.status).toBe(403);
    expect(again.json.error.code).toBe("ai_quota_exhausted");
    expect(gw.requests.length).toBe(before);
  });

  it("閘道沒給 call id：記不進帳本，寫 warn（reason missing-call-id），這一輪照常成功", async () => {
    gw.enqueue({ ...text("好。"), noCallId: true });
    const r = await run(users.frank.c, input(randomUUID(), { state: { chartId: users.frank.chartId }, messages: [userMsg("你好")] }));
    expect(ofType(r.events, "RUN_FINISHED")[0].outcome).toEqual({ type: "success" });
    const warn = await waitForLog((l) => l.msg === "LLM 呼叫的花費記不進額度帳本" && l.reason === "missing-call-id" && l.userId === users.frank.id);
    expect(warn.level).toBe("warn");
    const ledger = await env.db.query(`SELECT COUNT(*)::int AS n FROM ai_quota_ledger WHERE user_id = $1 AND kind = 'usage'`, [users.frank.id]);
    expect(ledger.rows[0].n).toBe(0);
  });
});

describe("RUN_ERROR", () => {
  it("message 是固定文案、code 是分類：max_tokens 與閘道 5xx 各一；閘道的原始訊息不進事件也不進 log", async () => {
    gw.enqueue({ blocks: [{ type: "text", text: "說到一半" }], stopReason: "max_tokens" });
    const a = await run(users.frank.c, input(randomUUID(), { state: { chartId: users.frank.chartId }, messages: [userMsg("你好")] }));
    await expectContract(a.events);
    expect(ofType(a.events, "RUN_ERROR")[0]).toMatchObject({ message: RUN_ERROR_MESSAGE, code: "stop_max_tokens" });

    // 劇本用完：替身閘道回 500，訊息是「替身閘道沒有劇本了」
    expect(gw.pending()).toBe(0);
    const b = await run(users.frank.c, input(randomUUID(), { state: { chartId: users.frank.chartId }, messages: [userMsg("你好")] }));
    await expectContract(b.events);
    expect(ofType(b.events, "RUN_ERROR")[0]).toMatchObject({ message: RUN_ERROR_MESSAGE, code: "llm_unavailable" });
    expect(JSON.stringify(b.events)).not.toContain("替身閘道沒有劇本了");
    expect(env.logs()).not.toContain("替身閘道沒有劇本了");
  });
});

describe("系統提示與其他", () => {
  it("系統提示含健康聲明「僅供參考、非醫療建議」，也要求斷語只能來自查詢工具、查不到就說查不到、引用要放進小結卡", () => {
    expect(HEALTH_DISCLAIMER).toBe("僅供參考、非醫療建議");
    const p = buildSystemPrompt({ todayTaipei: "2026-11-24", lunarYearToday: 2026 });
    expect(p).toContain(HEALTH_DISCLAIMER);
    expect(p).toContain("斷語只能來自 lookup_readings");
    expect(p).toContain("show_summary");
    expect(p).not.toContain("show_source");
    expect(p).toContain("查不到依據");
    expect(p).toContain("2026-11-24");
  });

  it("指盤是要求不是建議（P7-W8）：先指盤再寫解讀，四個指盤工具都點名", () => {
    const p = buildSystemPrompt({ todayTaipei: "2026-11-24", lunarYearToday: 2026 });
    expect(p).toContain("## 指盤（必做）");
    expect(p).toContain("先指盤、再寫解讀文字");
    for (const tool of ["focus_palace", "show_sihua_path", "highlight_sanfang", "set_time_layer"]) expect(p).toMatch(new RegExp(`一定先用 ${tool}`));
  });

  it("zod 的預設錯誤訊息是繁體中文", async () => {
    const r = await users.carol.c.call("POST", "/charts", { name: 123, profile: "taiwan", birth: BIRTH });
    expect(r.status).toBe(400);
    const msg = r.body.error.fields.find((f: { path: string }) => f.path === "name").message;
    expect(msg).toMatch(/[一-鿿]/u);
    expect(msg).not.toMatch(/Invalid|expected/u);
  });

  it("log 掃描：對話內容與閘道金鑰沒有出現在任何一行 log", () => {
    const logs = env.logs();
    expect(logs).not.toContain(SECRET_TEXT);
    expect(logs).not.toContain("sk-fake-test-key");
    for (const key of ["\"birth\"", "\"cityId\"", "taipei"]) expect(logs).not.toContain(key);
    expect(logLines().length).toBeGreaterThan(20);
    // 這份測試的情境都是預期內的：不該有任何 error 等級的 log（有就表示某條路徑意外丟了例外）
    expect(logLines().filter((l) => l.level === "error").map((l) => `${l.module} ${l.msg}`)).toEqual([]);
  });
});
