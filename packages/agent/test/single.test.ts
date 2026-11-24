// 單次呼叫（single.ts）：請求形狀（json_schema、不開 thinking、沒有工具）、用量記帳、錯誤只取分類欄位、取消。
// 用錄好的真實串流（fixtures/text.json）重播，不打真的閘道。
import { describe, expect, it } from "vitest";
import { createGatewayClient } from "../src/gateway.ts";
import type { LlmCallRecord } from "../src/cost.ts";
import { callSingle, type SingleCallRequest } from "../src/single.ts";
import { TEST_OPTIONS, loadFixture, replayFetch } from "./support.ts";

const REQ: SingleCallRequest = {
  model: TEST_OPTIONS.model,
  prices: TEST_OPTIONS.prices,
  system: "測試系統提示",
  user: "測試使用者訊息",
  maxTokens: 1500,
  jsonSchema: { type: "object", properties: { a: { type: "string" } }, required: ["a"], additionalProperties: false },
};
const clientOf = (f: typeof fetch) => createGatewayClient({ baseURL: "http://gateway.invalid", apiKey: "sk-test-not-a-real-key", timeoutMs: 10_000 }, { fetch: f });

describe("callSingle", () => {
  it("請求：一則使用者訊息、output_config.format 是 json_schema、不帶 thinking 與工具；回傳全部文字並記一筆已知花費", async () => {
    const fx = loadFixture("text");
    const rf = replayFetch(fx.responses);
    const records: LlmCallRecord[] = [];
    const r = await callSingle(REQ, { client: clientOf(rf.fetch), signal: new AbortController().signal, recordUsage: async (x) => void records.push(x) });
    expect(rf.requests).toHaveLength(1);
    const body = rf.requests[0]!;
    expect(body.messages).toEqual([{ role: "user", content: "測試使用者訊息" }]);
    expect(body.output_config).toEqual({ format: { type: "json_schema", schema: REQ.jsonSchema } });
    expect(body.max_tokens).toBe(1500);
    expect(body).not.toHaveProperty("thinking");
    expect(body).not.toHaveProperty("tools");
    expect(body.stream).toBe(true);
    expect(r.kind).toBe("complete");
    if (r.kind !== "complete") return;
    expect(r.text.length).toBeGreaterThan(0);
    expect(r.stopReason).toBe("end_turn");
    expect(records).toEqual([r.record]);
    expect(r.record).toMatchObject({ outcome: "complete", litellmCallId: fx.responses[0]!.headers["x-litellm-call-id"], cost: { kind: "known", source: "computed-from-usage" } });
  });

  it("429：只送一次（不重試）、分類 rate-limited、回傳值與分類不含閘道訊息；沒有回應本體就不記帳", async () => {
    let n = 0;
    const f = (async () => {
      n++;
      return new Response(JSON.stringify({ error: { type: "rate_limit_error", code: "429", message: "SECRET-GW-MESSAGE sk-abc" } }), { status: 429, headers: { "content-type": "application/json" } });
    }) as typeof fetch;
    const records: LlmCallRecord[] = [];
    const r = await callSingle(REQ, { client: clientOf(f), signal: new AbortController().signal, recordUsage: async (x) => void records.push(x) });
    expect(n).toBe(1);
    expect(r.kind).toBe("failed");
    if (r.kind !== "failed") return;
    expect(r.error).toMatchObject({ category: "rate-limited", status: 429, type: "rate_limit_error", code: "429" });
    expect(JSON.stringify(r)).not.toContain("SECRET-GW-MESSAGE");
    expect(records).toEqual([]);
  });

  it("串流中途取消：aborted，已連上閘道的那次記一筆未知花費（incomplete-call），不是 0", async () => {
    const fx = loadFixture("text");
    const ctl = new AbortController();
    const rf = replayFetch(fx.responses, { abortAfterEvents: { response: 0, events: 3 } });
    const records: LlmCallRecord[] = [];
    const p = callSingle(REQ, { client: clientOf(rf.fetch), signal: ctl.signal, recordUsage: async (x) => void records.push(x) });
    setTimeout(() => ctl.abort(), 20);
    const r = await p;
    expect(r.kind).toBe("aborted");
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ outcome: "aborted", cost: { kind: "unknown", reason: "incomplete-call" } });
  });

  it("記帳失敗：例外原樣往上丟（呼叫端不可在記不了帳時繼續）", async () => {
    const rf = replayFetch(loadFixture("text").responses);
    const boom = new Error("ledger down");
    await expect(callSingle(REQ, { client: clientOf(rf.fetch), signal: new AbortController().signal, recordUsage: async () => Promise.reject(boom) })).rejects.toBe(boom);
  });
});
