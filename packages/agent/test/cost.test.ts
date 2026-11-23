// 花費換算：標頭優先、串流從 usage 算、缺單價是「未知」而不是 0，以及對帳本的對應。
import type Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import { formatScaled, parseDecimal, parsePriceTable, resolveCallCost, toLedgerUsage, type LlmCallRecord, type PriceTable } from "../src/cost.ts";
import { toTokenUsage } from "../src/translate.ts";

const usage = (u: Partial<Anthropic.Usage>): Anthropic.Usage => ({ input_tokens: 0, output_tokens: 0, ...u }) as Anthropic.Usage;
const PRICES: PriceTable = { m: { inputPerMTok: "3", outputPerMTok: "15", cacheReadPerMTok: "0.3", cacheWrite5mPerMTok: "3.75", cacheWrite1hPerMTok: "6" } };

describe("十進位定點", () => {
  it("解析科學記號與一般小數，不經浮點", () => {
    expect(formatScaled(parseDecimal("3.8e-06")!)).toBe("0.0000038");
    expect(formatScaled(parseDecimal("0.0014822000000000001")!)).toBe("0.0014822001"); // 超過 10 位無條件進位
    expect(formatScaled(parseDecimal("5")!)).toBe("5");
    expect(formatScaled(parseDecimal("0")!)).toBe("0");
    expect(formatScaled(parseDecimal("1E2")!)).toBe("100");
  });
  it("不合法、負數、NaN 回 null", () => {
    for (const bad of ["", "-1", "NaN", "abc", "1.2.3", "0x10", "Infinity"]) expect(parseDecimal(bad), bad).toBeNull();
  });
});

describe("resolveCallCost", () => {
  it("非串流：取 x-litellm-response-cost 標頭", () => {
    const c = resolveCallCost({ headers: new Headers({ "x-litellm-response-cost": "3.8e-06" }), usage: usage({ input_tokens: 18, output_tokens: 4 }), model: "m", prices: {} });
    expect(c).toEqual({ kind: "known", usd: "0.0000038", source: "gateway-header" });
  });
  it("標頭存在但不是數字 → 未知，不退回自己算", () => {
    const c = resolveCallCost({ headers: new Headers({ "x-litellm-response-cost": "None" }), usage: usage({ input_tokens: 1 }), model: "m", prices: PRICES });
    expect(c).toEqual({ kind: "unknown", reason: "unparseable-cost-header" });
  });
  it("串流（沒有標頭）：用 usage 依單價表計算，含快取讀寫", () => {
    const c = resolveCallCost({
      headers: new Headers(),
      usage: usage({
        input_tokens: 1000,
        output_tokens: 500,
        cache_read_input_tokens: 2000,
        cache_creation_input_tokens: 100,
        cache_creation: { ephemeral_5m_input_tokens: 100, ephemeral_1h_input_tokens: 0 },
      }),
      model: "m",
      prices: PRICES,
    });
    // 1000×3 + 500×15 + 2000×0.3 + 100×3.75 = 11475（每百萬 tokens）→ 0.011475 美元
    expect(c).toEqual({ kind: "known", usd: "0.011475", source: "computed-from-usage" });
  });
  it("缺單價：未知，不是 0", () => {
    expect(resolveCallCost({ headers: null, usage: usage({ input_tokens: 10, output_tokens: 1 }), model: "other", prices: PRICES })).toEqual({ kind: "unknown", reason: "no-price-for-model" });
    expect(resolveCallCost({ headers: null, usage: usage({ input_tokens: 10, output_tokens: 1 }), model: "m", prices: { m: { inputPerMTok: "3" } } })).toEqual({
      kind: "unknown",
      reason: "missing-price-fields",
      missing: ["outputPerMTok"],
    });
  });
  it("沒用到的類別缺單價不影響；真的量到 0 才是 0", () => {
    expect(resolveCallCost({ headers: null, usage: usage({ input_tokens: 10 }), model: "m", prices: { m: { inputPerMTok: "3" } } })).toEqual({ kind: "known", usd: "0.00003", source: "computed-from-usage" });
    expect(resolveCallCost({ headers: null, usage: usage({}), model: "m", prices: { m: {} } })).toEqual({ kind: "known", usd: "0", source: "computed-from-usage" });
  });
  it("有快取寫入但沒說 TTL → 未知", () => {
    expect(resolveCallCost({ headers: null, usage: usage({ input_tokens: 1, cache_creation_input_tokens: 50 }), model: "m", prices: PRICES })).toEqual({ kind: "unknown", reason: "cache-write-ttl-unreported" });
  });
  it("沒有最終用量 → incomplete-call", () => {
    expect(resolveCallCost({ headers: new Headers(), usage: null, model: "m", prices: PRICES })).toEqual({ kind: "unknown", reason: "incomplete-call" });
  });
  it("單價表不認得的欄位直接報錯", () => {
    expect(() => parsePriceTable('{"m":{"inputPerMtok":"3"}}')).toThrow(/不認得的欄位/u);
    expect(() => parsePriceTable('{"m":{"inputPerMTok":3}}')).toThrow(/十進位字串/u);
    expect(parsePriceTable('{"m":{"inputPerMTok":"3"}}')).toEqual({ m: { inputPerMTok: "3" } });
  });
});

describe("toLedgerUsage：對齊 apps/api 的 appendUsage(db, userId, costUsd, litellmCallId)", () => {
  const rec = (over: Partial<LlmCallRecord>): LlmCallRecord => ({
    litellmCallId: "call-1",
    requestedModel: "m",
    responseModel: "m",
    outcome: "complete",
    stopReason: "end_turn",
    usage: null,
    cost: { kind: "known", usd: "0.01", source: "computed-from-usage" },
    ...over,
  });
  it("已知且為正 → append，金額合乎帳本的 USD_PATTERN", () => {
    const l = toLedgerUsage(rec({}));
    expect(l).toEqual({ kind: "append", costUsd: "0.01", litellmCallId: "call-1" });
    // apps/api/src/quota/ledger.ts 的 USD_PATTERN（只讀，不 import apps/api）
    expect(/^(?:0|[1-9]\d{0,5})(?:\.\d{1,10})?$/u.test((l as { costUsd: string }).costUsd)).toBe(true);
  });
  it("未知 → unrecordable，不湊成 0", () => {
    expect(toLedgerUsage(rec({ cost: { kind: "unknown", reason: "no-price-for-model" } }))).toEqual({ kind: "unrecordable", reason: "unknown-cost" });
  });
  it("0 元 → zero-cost（帳本的 CHECK 不收 0）；沒有 call id → unrecordable", () => {
    expect(toLedgerUsage(rec({ cost: { kind: "known", usd: "0", source: "computed-from-usage" } }))).toEqual({ kind: "zero-cost", litellmCallId: "call-1" });
    expect(toLedgerUsage(rec({ litellmCallId: null }))).toEqual({ kind: "unrecordable", reason: "missing-call-id" });
  });
});

describe("toTokenUsage：AG-UI 的 inputTokens 含快取，沒回報的欄位保持缺席", () => {
  it("快取讀寫加回 inputTokens", () => {
    const t = toTokenUsage("m", usage({ input_tokens: 10, output_tokens: 7, cache_read_input_tokens: 100, cache_creation_input_tokens: 5 }));
    expect(t).toEqual({ provider: "anthropic", model: "m", inputTokens: 115, outputTokens: 7, totalTokens: 122, cachedInputTokens: 100, cacheWriteInputTokens: 5 });
    expect("reasoningTokens" in t).toBe(false);
  });
  it("沒回報快取欄位時不補 0", () => {
    const t = toTokenUsage("m", usage({ input_tokens: 3, output_tokens: 2, cache_read_input_tokens: null, cache_creation_input_tokens: null }));
    expect("cachedInputTokens" in t).toBe(false);
    expect("cacheWriteInputTokens" in t).toBe(false);
    expect(t.inputTokens).toBe(3);
  });
});
