// 真的打 LiteLLM 閘道的 smoke 測試，預設跳過。開啟方式（repo 根目錄的 .env 要有 LLM_GATEWAY_URL／LLM_GATEWAY_KEY）：
//   AGENT_SMOKE=1 LLM_MODEL_MAIN=<別名> [LLM_PRICE_TABLE='<json>'] pnpm vitest run packages/agent/test/gateway.smoke.test.ts
// 有給 LLM_PRICE_TABLE 時，另外比對「非串流標頭的花費」與「同一次呼叫用 usage 自己算的花費」，驗證計價公式與閘道一致。
// 一次全跑約花 US$0.02。
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { checkEventSequence, checkEventShapes } from "../src/contract.ts";
import { resolveCallCost } from "../src/cost.ts";
import { CALL_ID_HEADER, createGatewayClient, readAgentConfig, type AgentConfig } from "../src/gateway.ts";
import { runAgent } from "../src/loop.ts";
import { EMPTY_THREAD, TEST_OPTIONS, harness, runInput } from "./support.ts";

const enabled = process.env.AGENT_SMOKE === "1";
let cfg: AgentConfig | null = null;
if (enabled) {
  const envFile = fileURLToPath(new URL("../../../.env", import.meta.url));
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  cfg = readAgentConfig(process.env);
}
const total: string[] = [];

describe.skipIf(!enabled)("smoke：真的閘道", () => {
  const c = (): AgentConfig => cfg!;
  const liveHarness = (over: Parameters<typeof harness>[1] = {}): ReturnType<typeof harness> => {
    const h = harness(fetch, over);
    h.deps.client = createGatewayClient(c().gateway);
    h.deps.options = { ...TEST_OPTIONS, model: c().model, prices: c().prices };
    return h;
  };

  it("工具呼叫與 STATE_DELTA 的完整一輪：契約兩道都過、每次呼叫有 call id 與花費紀錄", async () => {
    const h = liveHarness();
    const r = await runAgent(runInput({ userText: "把畫面切到大限，再查財帛宮有哪些星，一句話說明。兩個工具都要呼叫。" }), EMPTY_THREAD, h.deps);
    expect(r.outcome, JSON.stringify(h.logger.lines)).toBe("success");
    expect(checkEventShapes(h.events)).toEqual([]);
    expect(await checkEventSequence(h.events)).toBeNull();
    expect(h.events.some((e) => e.type === "STATE_DELTA")).toBe(true);
    expect(h.records.length).toBeGreaterThanOrEqual(2);
    for (const rec of h.records) {
      expect(rec.litellmCallId).toMatch(/\S/u);
      if (Object.keys(c().prices).includes(c().model)) expect(rec.cost).toMatchObject({ kind: "known", source: "computed-from-usage" });
      else expect(rec.cost).toEqual({ kind: "unknown", reason: "no-price-for-model" });
      total.push(`stream ${rec.litellmCallId} ${JSON.stringify(rec.cost)}`);
    }
  }, 120_000);

  it("非串流：花費取 x-litellm-response-cost；有單價表時與自己算的一致", async () => {
    const client = createGatewayClient(c().gateway);
    const { data, response } = await client.messages.create({ model: c().model, max_tokens: 50, messages: [{ role: "user", content: "只回答兩個字：收到" }] }).withResponse();
    expect(response.headers.get(CALL_ID_HEADER)).toMatch(/\S/u);
    const fromHeader = resolveCallCost({ headers: response.headers, usage: data.usage, model: c().model, prices: c().prices });
    expect(fromHeader).toMatchObject({ kind: "known", source: "gateway-header" });
    total.push(`create ${response.headers.get(CALL_ID_HEADER)} ${JSON.stringify(fromHeader)}`);
    if (Object.keys(c().prices).includes(c().model)) {
      const computed = resolveCallCost({ headers: null, usage: data.usage, model: c().model, prices: c().prices });
      expect(computed.kind).toBe("known");
      const a = Number((fromHeader as { usd: string }).usd);
      const b = Number((computed as { usd: string }).usd);
      expect(Math.abs(a - b)).toBeLessThan(1e-9);
      total.push(`create computed ${JSON.stringify(computed)}`);
    }
  }, 60_000);

  it("串流中途取消：不再送事件、半截訊息不附加", async () => {
    const h = liveHarness();
    let atAbort = -1;
    h.deps.emit = (e) => {
      h.events.push(e);
      if (atAbort < 0 && (e.type === "TEXT_MESSAGE_CONTENT" || e.type === "REASONING_MESSAGE_CONTENT")) {
        atAbort = h.events.length;
        h.controller.abort();
      }
    };
    const r = await runAgent(runInput({ userText: "用三百字介紹紫微斗數的十二宮，不要呼叫工具。" }), EMPTY_THREAD, h.deps);
    expect(r.outcome).toBe("aborted");
    expect(h.events).toHaveLength(atAbort);
    expect(r.appendMessages.map((m) => m.role)).toEqual(["user"]);
    expect(h.records[0]).toMatchObject({ outcome: "aborted", cost: { kind: "unknown", reason: "incomplete-call" } });
    total.push(`aborted ${h.records[0]?.litellmCallId} ${JSON.stringify(h.records[0]?.cost)}`);
  }, 60_000);

  it("錯的金鑰 → 401 分類為 configuration，閘道訊息不外洩", async () => {
    const h = liveHarness();
    h.deps.client = createGatewayClient({ ...c().gateway, apiKey: "sk-smoke-does-not-exist" });
    const r = await runAgent(runInput({ userText: "q" }), EMPTY_THREAD, h.deps);
    expect(r).toMatchObject({ outcome: "error", errorCode: "llm_configuration" });
    expect(h.logger.lines[0]).toMatchObject({ fields: { status: 401, type: "token_not_found_in_db" } });
    const all = JSON.stringify({ events: h.events, r, logs: h.logger.lines });
    for (const leak of ["Key Hash", "sk-...", "xist", "Authentication Error"]) expect(all).not.toContain(leak);
    console.log(`[smoke] 花費紀錄：\n  ${total.join("\n  ")}`);
  }, 60_000);
});
