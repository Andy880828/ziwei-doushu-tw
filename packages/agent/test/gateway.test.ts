// 閘道設定與客戶端：maxRetries 0、模型別名從設定取、錯誤分類只看狀態與分類碼。
import Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import { classifyGatewayError, createGatewayClient, readAgentConfig } from "../src/gateway.ts";

const BASE_ENV = { LLM_GATEWAY_URL: "http://gw.invalid/", LLM_GATEWAY_KEY: "sk-x", LLM_MODEL_MAIN: "alias-main" };

describe("readAgentConfig", () => {
  it("必填欄位與預設值；根網址去掉結尾斜線", () => {
    expect(readAgentConfig(BASE_ENV)).toEqual({ gateway: { baseURL: "http://gw.invalid", apiKey: "sk-x", timeoutMs: 120_000 }, model: "alias-main", prices: {} });
  });
  it("缺任何一個必填就報錯，不猜預設模型", () => {
    for (const k of Object.keys(BASE_ENV)) expect(() => readAgentConfig({ ...BASE_ENV, [k]: "" }), k).toThrow(new RegExp(k, "u"));
  });
  it("網址帶 /v1、逾時不是正整數都擋下", () => {
    expect(() => readAgentConfig({ ...BASE_ENV, LLM_GATEWAY_URL: "http://gw.invalid/v1" })).toThrow(/v1/u);
    expect(() => readAgentConfig({ ...BASE_ENV, LLM_TIMEOUT_MS: "abc" })).toThrow(/LLM_TIMEOUT_MS/u);
  });
  it("單價表從 LLM_PRICE_TABLE 讀", () => {
    expect(readAgentConfig({ ...BASE_ENV, LLM_PRICE_TABLE: '{"alias-main":{"inputPerMTok":"3"}}' }).prices).toEqual({ "alias-main": { inputPerMTok: "3" } });
  });
});

describe("createGatewayClient", () => {
  it("maxRetries 為 0：429 只送一次請求", async () => {
    let n = 0;
    const client = createGatewayClient({ baseURL: "http://gw.invalid", apiKey: "sk-x", timeoutMs: 5000 }, {
      fetch: (async () => {
        n++;
        return new Response(JSON.stringify({ error: { type: "rate_limit_error", message: "slow down" } }), { status: 429, headers: { "content-type": "application/json", "retry-after": "0" } });
      }) as typeof fetch,
    });
    expect(client.maxRetries).toBe(0);
    const err = await client.messages.create({ model: "alias-main", max_tokens: 1, messages: [{ role: "user", content: "x" }] }).catch((e: unknown) => e);
    expect(n).toBe(1);
    expect(classifyGatewayError(err)).toMatchObject({ category: "rate-limited", status: 429, type: "rate_limit_error" });
  });
});

describe("classifyGatewayError", () => {
  it("連線錯誤與逾時 → unavailable；非 SDK 錯誤 → unknown", () => {
    expect(classifyGatewayError(new Anthropic.APIConnectionTimeoutError())).toMatchObject({ category: "unavailable", status: null, errorClass: "APIConnectionTimeoutError" });
    expect(classifyGatewayError(new TypeError("x"))).toMatchObject({ category: "unknown", errorClass: "TypeError" });
  });
  it("回傳值不含任何 message 欄位", () => {
    const e = Anthropic.APIError.generate(401, { error: { message: "Key Hash (Token) = abc", type: "token_not_found_in_db", code: "401" } }, "Key Hash", new Headers());
    const info = classifyGatewayError(e);
    expect(info).toEqual({ category: "configuration", status: 401, type: "token_not_found_in_db", code: "401", errorClass: "AuthenticationError", callId: null });
    expect(JSON.stringify(info)).not.toContain("Key Hash");
  });
});
