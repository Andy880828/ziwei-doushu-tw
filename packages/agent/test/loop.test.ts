// agent 迴圈：用錄好的 Claude 串流（test/fixtures，由 record-fixtures.ts 真的打閘道錄下）重播，不打真的閘道。
// 每個情境送出的事件都要過兩道契約檢查：官方 JSON Schema（形狀）與 verifyEvents（順序）。
import { AbstractAgent } from "@ag-ui/client";
import type { BaseEvent, Event } from "@ag-ui/core";
import { from, type Observable } from "rxjs";
import { describe, expect, it } from "vitest";
import { checkEventSequence, checkEventShapes } from "../src/contract.ts";
import { runAgent, RUN_ERROR_MESSAGE, type ThreadSnapshot } from "../src/loop.ts";
import type { AgentRunResult } from "../src/loop.ts";
import { activityMessageId, type BackendTool } from "../src/tools.ts";
import { EMPTY_THREAD, harness, loadFixture, lookupPalace, replayFetch, runInput, setTimeLayer, type TestState } from "./support.ts";

/** 從錄好的 SSE 取最後一個 message_delta 的 usage（閘道回報的累計值）。 */
function lastMessageDeltaUsage(sse: string): { input_tokens: number; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null } {
  const deltas = sse
    .split("\n")
    .filter((l) => l.startsWith("data: "))
    .map((l) => JSON.parse(l.slice(6)) as { type: string; usage?: { input_tokens: number } })
    .filter((e) => e.type === "message_delta");
  const u = deltas.at(-1)?.usage;
  if (!u) throw new Error("夾具裡沒有 message_delta.usage");
  return u;
}

async function expectContract(events: readonly Event[]): Promise<void> {
  expect(checkEventShapes(events)).toEqual([]);
  expect(await checkEventSequence(events)).toBeNull();
}
const types = (events: readonly Event[]): string[] => events.map((e) => e.type);
const count = (events: readonly Event[], t: string): number => events.filter((e) => e.type === t).length;
const next = (thread: ThreadSnapshot, r: AgentRunResult<TestState>): ThreadSnapshot => ({
  transcript: [...thread.transcript, ...r.appendMessages],
  seenUserMessageIds: new Set([...thread.seenUserMessageIds, ...r.newUserMessageIds]),
  pendingInterrupts: r.pendingInterrupts,
  heldResults: r.heldResults,
});
const blockTypes = (content: unknown): string[] => (typeof content === "string" ? ["text"] : (content as { type: string }[]).map((b) => b.type));

describe("純文字（含 thinking）", () => {
  it("一次呼叫、文字與 reasoning 事件、成功結束，並記一筆從 usage 算出的花費", async () => {
    const fx = loadFixture("text");
    const rp = replayFetch(fx.responses);
    const h = harness(rp.fetch, { now: () => 1_700_000_000_000 });
    const r = await runAgent(runInput({ userText: "問題" }), EMPTY_THREAD, h.deps);

    expect(r.outcome).toBe("success");
    await expectContract(h.events);
    expect(types(h.events)[0]).toBe("RUN_STARTED");
    expect(types(h.events).at(-1)).toBe("RUN_FINISHED");
    expect(count(h.events, "TEXT_MESSAGE_CONTENT")).toBeGreaterThan(0);
    expect(count(h.events, "REASONING_START")).toBe(1);
    expect(h.events.every((e) => e.timestamp === 1_700_000_000_000)).toBe(true);
    // 附加：使用者訊息（含 ui_state）＋ assistant（thinking 原樣）
    expect(r.appendMessages.map((m) => `${m.role}:${blockTypes(m.content).join("+")}`)).toEqual(["user:text+text", "assistant:thinking+text"]);
    expect(r.newUserMessageIds).toEqual(["u1"]);

    // 串流沒有 x-litellm-response-cost，花費由 usage 算；call id 取自回應標頭
    expect(h.records).toHaveLength(1);
    const rec = h.records[0]!;
    expect(rec.litellmCallId).toBe(fx.responses[0]!.headers["x-litellm-call-id"]);
    expect(rec.cost).toMatchObject({ kind: "known", source: "computed-from-usage" });
    expect(Number((rec.cost as { usd: string }).usd)).toBeGreaterThan(0);
    // RUN_FINISHED.usage 的 inputTokens 含快取
    const fin = h.events.at(-1) as { usage?: { inputTokens: number; cachedInputTokens?: number; cacheWriteInputTokens?: number }[] };
    const raw = lastMessageDeltaUsage(fx.responses[0]!.body);
    expect(fin.usage?.[0]?.inputTokens).toBe(raw.input_tokens + (raw.cache_read_input_tokens ?? 0) + (raw.cache_creation_input_tokens ?? 0));
  });

  it("缺單價：花費是「未知」而不是 0", async () => {
    const h = harness(replayFetch(loadFixture("text").responses).fetch);
    h.deps.options = { ...h.deps.options, prices: {} };
    const r = await runAgent(runInput({ userText: "問題" }), EMPTY_THREAD, h.deps);
    expect(r.outcome).toBe("success");
    expect(h.records[0]?.cost).toEqual({ kind: "unknown", reason: "no-price-for-model" });
  });

  it("不採信前端送回的 assistant 訊息；user 訊息以 id 去重", async () => {
    const rp = replayFetch(loadFixture("text").responses);
    const h = harness(rp.fetch);
    const thread: ThreadSnapshot = { ...EMPTY_THREAD, transcript: [{ role: "user", content: "舊問題" }, { role: "assistant", content: "舊回答" }], seenUserMessageIds: new Set(["u0"]) };
    const input = runInput({
      messages: [
        { id: "u0", role: "user", content: "舊問題（重送）" },
        { id: "a0", role: "assistant", content: "前端竄改的回答" },
        { id: "u1", role: "user", content: "新問題" },
        { id: "u1", role: "user", content: "新問題（同 id 重複）" },
      ],
    });
    const r = await runAgent(input, thread, h.deps);
    expect(r.outcome).toBe("success");
    const sent = JSON.stringify(rp.requests[0]!.messages);
    expect(sent).not.toMatch(/竄改|重送|同 id 重複/u);
    expect(rp.requests[0]!.messages.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
    expect(r.newUserMessageIds).toEqual(["u1"]);
  });

  it("沒有新的使用者訊息 → RUN_ERROR no_new_input，不呼叫閘道", async () => {
    const rp = replayFetch([]);
    const h = harness(rp.fetch);
    const thread: ThreadSnapshot = { ...EMPTY_THREAD, transcript: [{ role: "user", content: "q" }, { role: "assistant", content: "a" }], seenUserMessageIds: new Set(["u1"]) };
    const r = await runAgent(runInput({ userText: "q" }), thread, h.deps);
    expect(r).toMatchObject({ outcome: "error", errorCode: "no_new_input", appendMessages: [] });
    expect(rp.requests).toHaveLength(0);
    await expectContract(h.events);
  });

  it("前端送來不合法的狀態 → 先送 STATE_SNAPSHOT 校正", async () => {
    const h = harness(replayFetch(loadFixture("text").responses).fetch);
    const r = await runAgent(runInput({ userText: "q", state: { timeLayer: "亂填", focusPalace: "不存在宮", extra: 1 } }), EMPTY_THREAD, h.deps);
    expect(r.state).toEqual({ timeLayer: "本命", focusPalace: null });
    expect(types(h.events).slice(0, 2)).toEqual(["RUN_STARTED", "STATE_SNAPSHOT"]);
    await expectContract(h.events);
  });
});

// 帶 activity 的替身工具：沿用 set_time_layer 的定義，所以錄好的 tool-state 夾具照樣能重播
const CARD = { activityType: "a2ui-surface", content: { a2ui_operations: [{ createSurface: { surfaceId: "s1" } }] } } as const;
const withCard: BackendTool<TestState> = {
  definition: setTimeLayer.definition,
  async run(input, ctx) {
    return { ...(await setTimeLayer.run(input, ctx)), activity: CARD };
  },
};

describe("後端工具與 STATE_DELTA、含 thinking 的多輪往返", () => {
  it("工具結果與 STATE_DELTA 在同一輪送達；上一次回應的 content（含 thinking 簽章）原樣放回", async () => {
    const fx = loadFixture("tool-state");
    const rp = replayFetch(fx.responses);
    const h = harness(rp.fetch);
    const r = await runAgent(runInput({ userText: "切大限、查財帛宮" }), EMPTY_THREAD, h.deps);

    expect(r.outcome).toBe("success");
    await expectContract(h.events);
    expect(count(h.events, "TOOL_CALL_START")).toBe(2);
    expect(count(h.events, "TOOL_CALL_RESULT")).toBe(2);
    const delta = h.events.find((e) => e.type === "STATE_DELTA") as { delta: unknown } | undefined;
    expect(delta?.delta).toEqual([{ op: "replace", path: "/timeLayer", value: "大限" }]);
    expect(r.state.timeLayer).toBe("大限");

    // 第二次請求帶回第一次的 assistant content，thinking 區塊與簽章一字不差
    expect(rp.requests).toHaveLength(2);
    const firstAssistant = r.appendMessages[1]!;
    expect(firstAssistant.role).toBe("assistant");
    const resent = rp.requests[1]!.messages[1]!;
    expect(resent).toEqual(JSON.parse(JSON.stringify(firstAssistant)));
    const thinking = (resent.content as { type: string; signature?: string; thinking?: string }[]).find((b) => b.type === "thinking");
    expect(thinking?.signature?.length).toBeGreaterThan(10);
    // 工具結果接在後面
    expect(blockTypes(rp.requests[1]!.messages[2]!.content)).toEqual(["tool_result", "tool_result"]);
    expect(r.appendMessages.map((m) => m.role)).toEqual(["user", "assistant", "user", "assistant"]);
    expect(h.records).toHaveLength(2);
    expect(new Set(h.records.map((x) => x.litellmCallId)).size).toBe(2);
    const fin = h.events.at(-1) as { usage?: unknown[] };
    expect(fin.usage).toHaveLength(1); // 同一個模型的兩次呼叫合併成一筆
  });

  it("工具帶 activity：ACTIVITY_SNAPSHOT 排在 STATE_DELTA 之後、該工具的結果之前；不進給 Claude 的紀錄，另外回給呼叫端保存", async () => {
    const fx = loadFixture("tool-state");
    const rp = replayFetch(fx.responses);
    const h = harness(rp.fetch, { tools: [lookupPalace, withCard] });
    const r = await runAgent(runInput({ userText: "切大限、查財帛宮" }), EMPTY_THREAD, h.deps);

    expect(r.outcome).toBe("success");
    await expectContract(h.events);
    expect(count(h.events, "ACTIVITY_SNAPSHOT")).toBe(1);
    const act = h.events.find((e) => e.type === "ACTIVITY_SNAPSHOT") as { messageId: string; activityType: string; content: unknown; replace?: boolean };
    const toolUse = (r.appendMessages[1]!.content as { type: string; id?: string; name?: string }[]).find((b) => b.type === "tool_use" && b.name === "set_time_layer");
    expect(act).toMatchObject({ messageId: activityMessageId(toolUse!.id!), activityType: "a2ui-surface", replace: true });
    const at = (t: string, pred: (e: Event) => boolean = () => true): number => h.events.findIndex((e) => e.type === t && pred(e));
    const resultIdx = at("TOOL_CALL_RESULT", (e) => (e as { toolCallId?: string }).toolCallId === toolUse!.id);
    expect(at("STATE_DELTA")).toBeLessThan(at("ACTIVITY_SNAPSHOT"));
    expect(at("ACTIVITY_SNAPSHOT")).toBeLessThan(resultIdx);
    // 給 Claude 的紀錄裡沒有 activity 的內容；呼叫端另外拿到一份
    expect(JSON.stringify(rp.requests[1]!.messages)).not.toContain("a2ui_operations");
    expect(r.activities).toEqual([{ toolUseId: toolUse!.id, messageId: act.messageId, activityType: "a2ui-surface", content: act.content }]);
  });

  it("工具回報失敗時不送 activity", async () => {
    const fx = loadFixture("tool-state");
    const failing: BackendTool<TestState> = { definition: setTimeLayer.definition, run: () => ({ content: "不支援的時間層", isError: true, activity: CARD }) };
    const h = harness(replayFetch(fx.responses).fetch, { tools: [lookupPalace, failing] });
    const r = await runAgent(runInput({ userText: "切大限、查財帛宮" }), EMPTY_THREAD, h.deps);
    expect(count(h.events, "ACTIVITY_SNAPSHOT")).toBe(0);
    expect(r.activities).toEqual([]);
  });

  it("取消：activity 已經送出，但所屬的 assistant 訊息沒進紀錄 → 不回給呼叫端保存", async () => {
    const fx = loadFixture("tool-state");
    const h = harness(replayFetch(fx.responses).fetch);
    // 同一則訊息有兩個工具呼叫：哪個排後面，就讓它在執行時斷線
    const order = [...fx.responses[0]!.body.matchAll(/"name":"(set_time_layer|lookup_palace)"/gu)].map((m) => m[1]);
    expect(order).toHaveLength(2);
    const abort = (): { content: string } => (h.controller.abort(), { content: "x" });
    const cardFirst = order[0] === "set_time_layer";
    const tools: BackendTool<TestState>[] = cardFirst
      ? [{ definition: setTimeLayer.definition, run: () => ({ content: "好", activity: CARD }) }, { definition: lookupPalace.definition, run: abort }]
      : [{ definition: lookupPalace.definition, run: () => ({ content: "好", activity: CARD }) }, { definition: setTimeLayer.definition, run: abort }];
    const r = await runAgent(runInput({ userText: "切大限、查財帛宮" }), EMPTY_THREAD, { ...h.deps, tools });
    expect(r.outcome).toBe("aborted");
    expect(count(h.events, "ACTIVITY_SNAPSHOT")).toBe(1); // 斷線前確實送出過
    expect(r.activities).toEqual([]);
    expect(r.appendMessages.map((m) => m.role)).toEqual(["user"]);
  });

  it("官方 client 收到 ACTIVITY_SNAPSHOT：onActivitySnapshotEvent 觸發，訊息清單多一則 role 為 activity 的訊息", async () => {
    const fx = loadFixture("tool-state");
    const h = harness(replayFetch(fx.responses).fetch, { tools: [lookupPalace, withCard] });
    await runAgent(runInput({ userText: "切大限、查財帛宮" }), EMPTY_THREAD, h.deps);

    class Replay extends AbstractAgent {
      run(): Observable<BaseEvent> {
        return from(h.events as BaseEvent[]);
      }
    }
    const agent = new Replay({ threadId: "thread-1" });
    const seen: string[] = [];
    await agent.runAgent({ runId: "run-1" }, { onActivitySnapshotEvent: ({ event }) => void seen.push(event.activityType) });
    expect(seen).toEqual(["a2ui-surface"]);
    const activityMessages = agent.messages.filter((m) => m.role === "activity");
    expect(activityMessages).toHaveLength(1);
    expect(activityMessages[0]).toMatchObject({ id: (h.events.find((e) => e.type === "ACTIVITY_SNAPSHOT") as { messageId: string }).messageId, activityType: "a2ui-surface", content: CARD.content });
  });

  it("工具丟出例外 → RUN_ERROR tool_failed，log 帶錯誤物件，例外訊息不交給模型", async () => {
    const rp = replayFetch(loadFixture("tool-state").responses);
    const boom = { ...setTimeLayer, run: (): never => { throw new Error("工具內部壞了"); } };
    const h = harness(rp.fetch, { tools: [lookupPalace, boom] });
    const r = await runAgent(runInput({ userText: "q" }), EMPTY_THREAD, h.deps);
    expect(r).toMatchObject({ outcome: "error", errorCode: "tool_failed" });
    expect(rp.requests).toHaveLength(1);
    expect(r.appendMessages.map((m) => m.role)).toEqual(["user"]); // tool_use 沒有結果，不附加
    expect(h.logger.lines.find((l) => l.level === "error")?.err).toBeInstanceOf(Error);
    await expectContract(h.events);
  });

  it("用量紀錄寫入失敗 → RUN_ERROR usage_record_failed", async () => {
    const h = harness(replayFetch(loadFixture("text").responses).fetch, { recordUsage: async () => { throw new Error("db down"); } });
    const r = await runAgent(runInput({ userText: "q" }), EMPTY_THREAD, h.deps);
    expect(r).toMatchObject({ outcome: "error", errorCode: "usage_record_failed" });
    await expectContract(h.events);
  });

  it("LLM 呼叫次數用完 → RUN_ERROR llm_call_limit，紀錄停在合法的位置", async () => {
    const rp = replayFetch(loadFixture("tool-state").responses);
    const h = harness(rp.fetch);
    h.deps.options = { ...h.deps.options, maxLlmCalls: 1 };
    const r = await runAgent(runInput({ userText: "q" }), EMPTY_THREAD, h.deps);
    expect(r).toMatchObject({ outcome: "error", errorCode: "llm_call_limit" });
    expect(r.appendMessages.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
    await expectContract(h.events);
  });
});

describe("反問 ask_user：中斷與續跑", () => {
  const fx = loadFixture("ask-user");

  it("第一輪以 interrupt 結束，不送 ask_user 的 TOOL_CALL_*；沒回答就原樣再問；回答後續跑到收尾", async () => {
    // 第一輪
    const h1 = harness(replayFetch(fx.responses.slice(0, 1)).fetch);
    const r1 = await runAgent(runInput({ userText: "看感情運" }), EMPTY_THREAD, h1.deps);
    expect(r1.outcome).toBe("interrupt");
    await expectContract(h1.events);
    expect(h1.events.filter((e) => e.type.startsWith("TOOL_CALL"))).toEqual([]);
    const fin1 = h1.events.at(-1) as { outcome: { type: string; interrupts: { id: string; reason: string; message: string }[] } };
    expect(fin1.outcome.type).toBe("interrupt");
    const intr = fin1.outcome.interrupts[0]!;
    expect(intr.reason).toBe("ask_user");
    expect(intr.message.length).toBeGreaterThan(0);
    expect(r1.pendingInterrupts.map((p) => p.interrupt.id)).toEqual([intr.id]);
    const t1 = next(EMPTY_THREAD, r1);

    // 沒帶 resume：原樣再送一次中斷，紀錄不動、新訊息不採用、不呼叫閘道
    const rpNone = replayFetch([]);
    const h2 = harness(rpNone.fetch);
    const r2 = await runAgent(runInput({ runId: "run-x", userId: "u2", userText: "我不回答，直接問別的" }), t1, h2.deps);
    expect(r2).toMatchObject({ outcome: "interrupt", appendMessages: [], newUserMessageIds: [] });
    expect(r2.pendingInterrupts).toEqual(r1.pendingInterrupts);
    expect(types(h2.events)).toEqual(["RUN_STARTED", "RUN_FINISHED"]);
    expect((h2.events[1] as { outcome: unknown }).outcome).toEqual(fin1.outcome);
    expect(rpNone.requests).toHaveLength(0);
    await expectContract(h2.events);

    // 帶 resume：答案接回原本的 tool_use
    const rp3 = replayFetch(fx.responses.slice(1));
    const h3 = harness(rp3.fetch);
    const r3 = await runAgent(runInput({ runId: "run-2", userText: "看感情運", resume: [{ interruptId: intr.id, status: "resolved", payload: { answer: "單身" } }] }), t1, h3.deps);
    expect(r3.outcome).toBe("success");
    await expectContract(h3.events);
    expect(r3.pendingInterrupts).toEqual([]);
    const firstReq = rp3.requests[0]!.messages;
    const answer = firstReq[firstReq.length - 1]!.content as { type: string; tool_use_id?: string; content?: string }[];
    expect(answer[0]).toMatchObject({ type: "tool_result", tool_use_id: r1.pendingInterrupts[0]!.toolUseId, content: JSON.stringify({ answer: "單身" }) });
    expect(r3.newUserMessageIds).toEqual([]); // u1 已採用過
  });
});

describe("取消", () => {
  it("串流中途斷線：signal 傳到 fetch、之後不送任何事件、半截的 assistant 不附加、記一筆未知花費", async () => {
    const fx = loadFixture("text");
    // 前 12 個 SSE frame 送出後串流停住（不結束），等 signal 才以 AbortError 結束；
    // 前端在收到第 4 個 AG-UI 事件時斷線
    const rp = replayFetch(fx.responses, { abortAfterEvents: { response: 0, events: 12 } });
    const h = harness(rp.fetch);
    let eventsAtAbort = -1;
    h.deps.emit = (e) => {
      h.events.push(e);
      if (h.events.length === 4) {
        eventsAtAbort = h.events.length;
        h.controller.abort();
      }
    };
    const r = await runAgent(runInput({ userText: "q" }), EMPTY_THREAD, h.deps);

    expect(r.outcome).toBe("aborted");
    expect(rp.signals[0]?.aborted).toBe(true);
    expect(eventsAtAbort).toBeGreaterThan(1);
    expect(h.events).toHaveLength(eventsAtAbort);
    expect(h.events.some((e) => e.type === "RUN_FINISHED" || e.type === "RUN_ERROR")).toBe(false);
    expect(r.appendMessages.map((m) => m.role)).toEqual(["user"]);
    expect(h.records).toHaveLength(1);
    expect(h.records[0]).toMatchObject({ outcome: "aborted", usage: null, cost: { kind: "unknown", reason: "incomplete-call" } });
    expect(h.records[0]!.litellmCallId).toBe(fx.responses[0]!.headers["x-litellm-call-id"]);
    expect(h.logger.lines).toEqual([]);
  });
});

describe("閘道錯誤：只取狀態、error.type、error.code，原始訊息不外洩", () => {
  const LEAKS = ["sk-...LEAK", "deadbeefcafe", "Key Hash", "SECRET-ECHO", "is not available for this API key"];
  const cases = [
    {
      name: "401 金鑰無效",
      status: 401,
      body: { error: { message: "Authentication Error, Invalid proxy server token passed. Received API Key = sk-...LEAK, Key Hash (Token) =deadbeefcafe. Unable to find token in cache", type: "token_not_found_in_db", param: "None", code: "401" } },
      code: "llm_configuration",
      type: "token_not_found_in_db",
    },
    {
      name: "403 模型不在允許清單",
      status: 403,
      body: { error: { message: "The requested model 'x' is not available for this API key, or the model name is invalid. SECRET-ECHO", type: "key_model_access_denied", param: "model", code: "403" } },
      code: "llm_configuration",
      type: "key_model_access_denied",
    },
    {
      name: "400 請求不合法",
      status: 400,
      body: { type: "error", error: { type: "invalid_request_error", message: "litellm.BadRequestError: AnthropicException - messages: SECRET-ECHO" } },
      code: "llm_bad-request",
      type: "invalid_request_error",
    },
    {
      name: "500 閘道錯誤（不重試）",
      status: 500,
      body: { error: { message: "upstream exploded SECRET-ECHO", type: "internal_server_error", code: "500" } },
      code: "llm_unavailable",
      type: "internal_server_error",
    },
  ];
  for (const c of cases) {
    it(c.name, async () => {
      const rp = replayFetch([{ status: c.status, headers: { "content-type": "application/json", "x-litellm-call-id": "call-err" }, body: JSON.stringify(c.body) }]);
      const h = harness(rp.fetch);
      const r = await runAgent(runInput({ userText: "q" }), EMPTY_THREAD, h.deps);

      expect(r).toMatchObject({ outcome: "error", errorCode: c.code });
      expect(rp.requests).toHaveLength(1); // maxRetries 0
      expect(types(h.events)).toEqual(["RUN_STARTED", "RUN_ERROR"]);
      expect(h.events[1]).toMatchObject({ message: RUN_ERROR_MESSAGE, code: c.code });
      await expectContract(h.events);
      expect(h.logger.lines).toHaveLength(1);
      expect(h.logger.lines[0]).toMatchObject({ level: "warn", fields: { status: c.status, type: c.type, callId: "call-err" } });
      expect(h.logger.lines[0]!.err).toBeUndefined();
      expect(h.records).toEqual([]); // 沒有回應本體可計費
      const everything = JSON.stringify({ events: h.events, result: r, logs: h.logger.lines });
      for (const leak of LEAKS) expect(everything).not.toContain(leak);
    });
  }
});
