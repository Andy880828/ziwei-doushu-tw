// 真的打 LiteLLM 閘道的 smoke（預設跳過：要花錢）。執行：
//   AGENT_SMOKE=1 LLM_MODEL_MAIN=<別名> LLM_PRICE_TABLE='<JSON>' pnpm vitest run apps/api/test/agent.smoke.test.ts
// 閘道網址與金鑰從 repo 根目錄的 .env 讀（LLM_GATEWAY_URL、LLM_GATEWAY_KEY）。
// 兩個情境：一輪真的解讀（工具＋指盤）；以及串流中途取消，確認閘道請求在 undici 層以 AbortError 結束（閘道是 HTTP/2，
// socket 不會關，AGENTS.md「AG-UI」）。花費會印在輸出裡。
import { randomUUID } from "node:crypto";
import type { BaseEvent } from "@ag-ui/core";
import { checkEventSequence, checkEventShapes } from "@ziwei/agent/contract";
import { summaryCardOperationsSchema } from "@ziwei/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadRootEnv } from "../src/config.ts";
import { resolveGraphPath } from "../src/knowledge/runtime.ts";
import { Client, runCli, startApi, type TestEnv } from "./harness.ts";

const enabled = process.env.AGENT_SMOKE === "1";
let env: TestEnv;
let carol: Client;
let carolId: string;
let chartId: string;

async function runSse(c: Client, body: unknown, abortAfterText = false): Promise<BaseEvent[]> {
  const ctl = new AbortController();
  const res = await fetch(`${env.baseUrl}/agent/run`, { method: "POST", headers: { "content-type": "application/json", cookie: c.cookie! }, body: JSON.stringify(body), signal: ctl.signal });
  expect(res.headers.get("content-type")).toMatch(/text\/event-stream/);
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
        const data = buf.slice(0, i).split("\n").find((l) => l.startsWith("data: "));
        buf = buf.slice(i + 2);
        if (data) events.push(JSON.parse(data.slice(6)) as BaseEvent);
      }
      if (abortAfterText && events.some((e) => e.type === "TEXT_MESSAGE_CONTENT")) {
        ctl.abort();
        break;
      }
    }
  } catch (err) {
    if (!(err instanceof Error && err.name === "AbortError")) throw err;
  }
  return events;
}

const logLines = (): any[] => env.logs().split("\n").filter((l) => l.startsWith("{")).map((l) => JSON.parse(l));

describe.skipIf(!enabled)("真閘道 smoke", () => {
  beforeAll(async () => {
    loadRootEnv();
    for (const k of ["LLM_GATEWAY_URL", "LLM_GATEWAY_KEY", "LLM_MODEL_MAIN", "LLM_PRICE_TABLE"]) if (!process.env[k]) throw new Error(`smoke 需要 ${k}`);
    env = await startApi({
      LLM_GATEWAY_URL: process.env.LLM_GATEWAY_URL,
      LLM_GATEWAY_KEY: process.env.LLM_GATEWAY_KEY,
      LLM_MODEL_MAIN: process.env.LLM_MODEL_MAIN,
      LLM_PRICE_TABLE: process.env.LLM_PRICE_TABLE,
      // 真的圖譜檔（.env 的 KNOWLEDGE_GRAPH_PATH）；沒設就用測試的小圖譜
      ...(process.env.KNOWLEDGE_GRAPH_PATH ? { KNOWLEDGE_GRAPH_PATH: resolveGraphPath(process.env.KNOWLEDGE_GRAPH_PATH) } : {}),
    });
    expect((await runCli(env.dbConfig, ["create-admin", "smoke-admin"], "smoke-admin-password-1\n")).code).toBe(0);
    const admin = new Client(env.baseUrl);
    await admin.call("POST", "/auth/login", { username: "smoke-admin", password: "smoke-admin-password-1" });
    carol = new Client(env.baseUrl);
    carolId = (await carol.call("POST", "/auth/register", { username: "smoke-carol", password: "smoke-carol-password" })).body.user.id;
    await admin.call("POST", `/admin/users/${carolId}/ai-approval`, { grantUsd: "1" });
    const chart = await carol.call("POST", "/charts", {
      name: "smoke",
      profile: "taiwan",
      birth: { year: { calendar: "gregorian", year: 1990 }, date: { calendar: "solar", month: 5, day: 17 }, time: { kind: "taiwan-clock", hour: 8, minute: 20, cityId: "taipei" }, gender: "male" },
    });
    chartId = chart.body.chart.id;
  }, 60_000);
  afterAll(async () => {
    await env?.stop();
  }, 30_000);

  it("一輪真的解讀：讀盤、指盤送 STATE_DELTA、成功結束；兩道契約檢查都過；花費記進帳本", async () => {
    const events = await runSse(carol, {
      threadId: randomUUID(),
      runId: randomUUID(),
      state: { chartId },
      messages: [{ id: randomUUID(), role: "user", content: "我的命宮有哪些主星？請在畫面上聚焦命宮，並用一句話回答。" }],
      tools: [],
      context: [],
      forwardedProps: {},
    });
    expect(checkEventShapes(events)).toEqual([]);
    expect(await checkEventSequence(events)).toBeNull();
    const toolNames = events.filter((e) => e.type === "TOOL_CALL_START").map((e) => (e as { toolCallName?: string }).toolCallName);
    const text = events.filter((e) => e.type === "TEXT_MESSAGE_CONTENT").map((e) => (e as { delta?: string }).delta).join("");
    const fin = events.at(-1) as { type: string; outcome?: unknown };
    const ledger = await env.db.query(`SELECT amount_usd::text AS a FROM ai_quota_ledger WHERE user_id = $1 AND kind = 'usage'`, [carolId]);
    process.stdout.write(`smoke 工具：${toolNames.join(",")}\nsmoke 回答：${text}\nsmoke 帳本：${ledger.rows.map((r) => r.a).join(",")}\n`);
    expect(fin.type).toBe("RUN_FINISHED");
    expect(fin.outcome).toEqual({ type: "success" });
    expect(toolNames).toContain("focus_palace");
    expect(events.some((e) => e.type === "STATE_DELTA")).toBe(true);
    expect(ledger.rows.length).toBeGreaterThan(0);
  }, 180_000);

  it("斷語：AI 呼叫 lookup_readings 查單元、以 show_summary 出小結卡（ACTIVITY_SNAPSHOT 只有 id，落庫），出處端點取得到同一組單元，卡之後有解讀文字", async () => {
    const before = await env.db.query(`SELECT count(*)::int AS n FROM ai_quota_ledger WHERE user_id = $1 AND kind = 'usage'`, [carolId]);
    const events = await runSse(carol, {
      threadId: randomUUID(),
      runId: randomUUID(),
      state: { chartId },
      messages: [{ id: randomUUID(), role: "user", content: "我的事業運勢怎麼樣？請根據斷語回答。" }],
      tools: [],
      context: [],
      forwardedProps: {},
    });
    expect(checkEventShapes(events)).toEqual([]);
    expect(await checkEventSequence(events)).toBeNull();
    const starts = events.filter((e) => e.type === "TOOL_CALL_START") as unknown as { toolCallId: string; toolCallName: string }[];
    const args = (name: string): unknown[] =>
      starts
        .filter((s) => s.toolCallName === name)
        .map((s) => JSON.parse(events.filter((e) => e.type === "TOOL_CALL_ARGS" && (e as unknown as { toolCallId: string }).toolCallId === s.toolCallId).map((e) => (e as unknown as { delta: string }).delta).join("") || "{}"));
    const text = events.filter((e) => e.type === "TEXT_MESSAGE_CONTENT").map((e) => (e as { delta?: string }).delta).join("");
    const acts = events.filter((e) => e.type === "ACTIVITY_SNAPSHOT") as unknown as { activityType: string; content: { a2ui_operations: unknown } }[];
    const ledger = await env.db.query(`SELECT amount_usd::text AS a FROM ai_quota_ledger WHERE user_id = $1 AND kind = 'usage' ORDER BY created_at OFFSET $2`, [carolId, before.rows[0].n]);
    const unknownCost = logLines().filter((l) => String(l.msg).includes("未知")).length;
    process.stdout.write(`smoke 斷語 工具：${starts.map((s) => s.toolCallName).join(",")}
smoke 斷語 lookup 參數：${JSON.stringify(args("lookup_readings"))}
smoke 斷語 show_summary 參數：${JSON.stringify(args("show_summary"))}
smoke 斷語 回答：${text}
smoke 斷語 帳本：${ledger.rows.map((r) => r.a).join(",")}（花費未知的 log ${unknownCost} 行）
`);
    expect((events.at(-1) as { type: string }).type).toBe("RUN_FINISHED");
    expect(starts.map((s) => s.toolCallName)).toContain("lookup_readings");
    expect(acts.length).toBeGreaterThan(0);
    const comps = summaryCardOperationsSchema.parse(acts.at(-1)!.content.a2ui_operations)[1].updateComponents.components;
    const quotes = comps.flatMap((c) => (c.component === "Quote" ? [c] : []));
    expect(quotes.length).toBeGreaterThan(0);
    const { topic, asOf } = quotes[0]!;
    const r = await carol.call("GET", `/charts/${chartId}/sources?topic=${topic}&asOf=${asOf}&units=${quotes.map((q) => q.unitKey).join(",")}`);
    expect(r.status).toBe(200);
    expect(r.body.cards.every((c: { status: string }) => c.status === "ok")).toBe(true);
    process.stdout.write(`smoke 斷語 出處：${JSON.stringify(r.body.cards.map((c: { key: string; text: string }) => [c.key, c.text.slice(0, 40)]))}
`);
    // 出卡之後有解讀文字（P6-P3：先出卡、再解讀）
    const lastCard = events.findLastIndex((e) => e.type === "ACTIVITY_SNAPSHOT");
    const afterCard = events.slice(lastCard).filter((e) => e.type === "TEXT_MESSAGE_CONTENT").map((e) => (e as { delta?: string }).delta).join("");
    process.stdout.write(`smoke 斷語 出卡後解讀字數：${afterCard.length}
`);
    expect(afterCard.length).toBeGreaterThan(0);
    const stored = await env.db.query(`SELECT count(*)::int AS n FROM conversation_activities WHERE user_id = $1`, [carolId]);
    expect(stored.rows[0].n).toBeGreaterThan(0);
    expect(text.length).toBeGreaterThan(0);
  }, 240_000);

  it("串流中途取消：閘道請求在 undici 層以 AbortError 結束，半截回答不寫進紀錄", async () => {
    const threadId = randomUUID();
    const events = await runSse(
      carol,
      {
        threadId,
        runId: randomUUID(),
        state: { chartId },
        messages: [{ id: randomUUID(), role: "user", content: "不用呼叫任何工具，直接用三百字介紹紫微斗數的歷史。" }],
        tools: [],
        context: [],
        forwardedProps: {},
      },
      true,
    );
    expect(events.some((e) => e.type === "TEXT_MESSAGE_CONTENT")).toBe(true);
    const deadline = Date.now() + 10_000;
    while (!logLines().some((l) => l.msg === "AI 一輪結束" && l.outcome === "aborted") && Date.now() < deadline) await new Promise((r) => setTimeout(r, 100));
    const transport = logLines().filter((l) => l.module === "gateway-transport");
    process.stdout.write(`smoke 傳輸層：${JSON.stringify(transport.map((l) => l.errorName))}\n`);
    expect(transport.map((l) => l.errorName)).toContain("AbortError");
    expect(logLines().find((l) => l.msg === "AI 一輪結束" && l.outcome === "aborted")).toMatchObject({ writesAfterClose: 0 });
    const msgs = await env.db.query(
      `SELECT m.message->>'role' AS role FROM conversation_messages m JOIN conversations c ON c.id = m.conversation_id WHERE c.agui_thread_id = $1 ORDER BY m.seq`,
      [threadId],
    );
    expect(msgs.rows.map((r) => r.role)).toEqual(["user"]);
  }, 180_000);
});
