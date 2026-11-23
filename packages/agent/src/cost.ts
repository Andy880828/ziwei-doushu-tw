// 每次 LLM 呼叫的花費，以及它對應到額度帳本（apps/api/src/quota/ledger.ts 的 appendUsage）的那一筆。
//
// 花費的來源只有兩個，同一個決定點 resolveCallCost：
//   1. 非串流：回應標頭 x-litellm-response-cost（LiteLLM 算好的美元金額）。
//   2. 串流：沒有這個標頭（2026-11-22 實測），用 usage 依單價表自己算。
// 缺單價、缺用量、標頭解析不了 → 結構化的「未知花費」，絕不當成 0：0 元代表「量到是 0」，
// 而未知代表「這次呼叫有花錢但我們不知道多少」，帳本要能分辨（呼叫端該去補單價，而不是當作免費）。
//
// 金額一律是十進位字串，以 BigInt 定點運算（10 位小數，對齊帳本 numeric 與 USD_PATTERN），
// 不經過浮點數；無法整除時無條件進位，寧可多扣一點也不少扣。
import type Anthropic from "@anthropic-ai/sdk";
import type { TokenUsage } from "@ag-ui/core";
/** LiteLLM 的花費標頭（美元）。只有非串流回應會帶。 */
export const COST_HEADER = "x-litellm-response-cost";

/** 帳本的金額精度：10 位小數。 */
const SCALE_DIGITS = 10;
const SCALE = 10n ** BigInt(SCALE_DIGITS);
const PER_MTOK = 1_000_000n;

/** 一個模型別名的單價，單位是「美元／百萬 tokens」，十進位字串（例："3"、"0.3"、"3.75"）。 */
export interface ModelPrice {
  inputPerMTok?: string;
  outputPerMTok?: string;
  cacheReadPerMTok?: string;
  /** 5 分鐘快取的寫入單價 */
  cacheWrite5mPerMTok?: string;
  /** 1 小時快取的寫入單價 */
  cacheWrite1hPerMTok?: string;
}
export type PriceTable = Readonly<Record<string, ModelPrice>>;

const PRICE_FIELDS = ["inputPerMTok", "outputPerMTok", "cacheReadPerMTok", "cacheWrite5mPerMTok", "cacheWrite1hPerMTok"] as const;
type PriceField = (typeof PRICE_FIELDS)[number];

/**
 * 解析單價表 JSON：{"<模型別名>": {"inputPerMTok": "3", "outputPerMTok": "15", ...}}。
 * 欄位都可省略（省略＝不知道）；未知的欄位名與不合法的數字直接報錯，避免打錯字變成「靜默未知」。
 */
export function parsePriceTable(json: string): PriceTable {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch (err) {
    throw new Error(`LLM_PRICE_TABLE 不是合法的 JSON：${err instanceof Error ? err.message : String(err)}`);
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("LLM_PRICE_TABLE 必須是以模型別名為鍵的物件");
  const out: Record<string, ModelPrice> = {};
  for (const [model, entry] of Object.entries(raw as Record<string, unknown>)) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw new Error(`LLM_PRICE_TABLE.${model} 必須是物件`);
    const price: ModelPrice = {};
    for (const [field, value] of Object.entries(entry as Record<string, unknown>)) {
      if (!(PRICE_FIELDS as readonly string[]).includes(field)) throw new Error(`LLM_PRICE_TABLE.${model} 有不認得的欄位「${field}」；只接受 ${PRICE_FIELDS.join("、")}`);
      if (typeof value !== "string" || parseDecimal(value) === null) throw new Error(`LLM_PRICE_TABLE.${model}.${field} 必須是非負的十進位字串，目前是 ${JSON.stringify(value)}`);
      price[field as PriceField] = value;
    }
    out[model] = price;
  }
  return out;
}

/** 這次呼叫的花費。known.usd 是非負的十進位字串（最多 10 位小數）。 */
export type CallCost =
  | { kind: "known"; usd: string; source: "gateway-header" | "computed-from-usage" }
  | {
      kind: "unknown";
      reason:
        | "no-price-for-model" // 單價表沒有這個模型別名
        | "missing-price-fields" // 有用到的 token 類別缺單價（missing 列出缺哪些）
        | "cache-write-ttl-unreported" // 有快取寫入，但 usage 沒說是 5 分鐘還是 1 小時，無法選單價
        | "unparseable-cost-header" // 有 x-litellm-response-cost 但不是數字
        | "incomplete-call"; // 串流中途斷了，沒有最終用量（仍可能被計費）
      missing?: PriceField[];
    };

export interface ResolveCostInput {
  /** 回應標頭；呼叫沒有拿到回應時是 null。 */
  headers: Headers | null;
  /** 最終用量；串流沒跑完時是 null。 */
  usage: Anthropic.Usage | null;
  /** 請求時用的模型別名（單價表的鍵）。用別名而不是回應裡的 model，因為帳單跟著別名走。 */
  model: string;
  prices: PriceTable;
}

/** 花費的唯一決定點：有標頭用標頭，沒有就用 usage 算。 */
export function resolveCallCost({ headers, usage, model, prices }: ResolveCostInput): CallCost {
  const header = headers?.get(COST_HEADER) ?? null;
  if (header !== null) {
    const scaled = parseDecimal(header);
    return scaled === null ? { kind: "unknown", reason: "unparseable-cost-header" } : { kind: "known", usd: formatScaled(scaled), source: "gateway-header" };
  }
  if (!usage) return { kind: "unknown", reason: "incomplete-call" };
  const price = Object.hasOwn(prices, model) ? prices[model] : undefined;
  if (!price) return { kind: "unknown", reason: "no-price-for-model" };

  const writeTotal = usage.cache_creation_input_tokens ?? 0;
  const w5m = usage.cache_creation?.ephemeral_5m_input_tokens ?? null;
  const w1h = usage.cache_creation?.ephemeral_1h_input_tokens ?? null;
  if (writeTotal > 0 && (w5m === null || w1h === null)) return { kind: "unknown", reason: "cache-write-ttl-unreported" };

  const parts: [PriceField, number][] = [
    ["inputPerMTok", usage.input_tokens],
    ["outputPerMTok", usage.output_tokens], // 含 thinking tokens
    ["cacheReadPerMTok", usage.cache_read_input_tokens ?? 0],
    ["cacheWrite5mPerMTok", w5m ?? 0],
    ["cacheWrite1hPerMTok", w1h ?? 0],
  ];
  const missing: PriceField[] = [];
  let sum = 0n; // 單位：10^-10 美元 × 百萬
  for (const [field, tokens] of parts) {
    if (tokens === 0) continue; // 沒用到的類別，缺單價也不影響
    const p = price[field];
    const scaled = p === undefined ? null : parseDecimal(p);
    if (scaled === null) missing.push(field);
    else sum += BigInt(tokens) * scaled;
  }
  if (missing.length > 0) return { kind: "unknown", reason: "missing-price-fields", missing };
  return { kind: "known", usd: formatScaled(ceilDiv(sum, PER_MTOK)), source: "computed-from-usage" };
}

/** 一次 LLM 呼叫的用量紀錄。agent 迴圈每次呼叫閘道（不論成功、取消或失敗）只要拿到回應就產生一筆。 */
export interface LlmCallRecord {
  /** x-litellm-call-id；沒有回應或閘道沒給時是 null。 */
  litellmCallId: string | null;
  requestedModel: string;
  /** 回應裡的 model；串流沒跑完時是 null。 */
  responseModel: string | null;
  outcome: "complete" | "aborted" | "failed";
  stopReason: string | null;
  /** AG-UI 形式的用量；沒有最終用量時是 null（不是 0）。 */
  usage: TokenUsage | null;
  cost: CallCost;
}

/**
 * 用量紀錄 → 帳本的一筆。形狀對齊 apps/api 的 appendUsage(db, userId, costUsd, litellmCallId)：userId 由呼叫端補上。
 * 帳本不收 0（CHECK 要求扣用為負），也不收未知金額與沒有 call id 的紀錄；這兩種要留 log 讓管理員看見，
 * 不可以默默略過。
 */
export type LedgerUsage =
  | { kind: "append"; costUsd: string; litellmCallId: string }
  | { kind: "zero-cost"; litellmCallId: string | null }
  | { kind: "unrecordable"; reason: "unknown-cost" | "missing-call-id" };

export function toLedgerUsage(record: LlmCallRecord): LedgerUsage {
  if (record.cost.kind === "unknown") return { kind: "unrecordable", reason: "unknown-cost" };
  if (parseDecimal(record.cost.usd) === 0n) return { kind: "zero-cost", litellmCallId: record.litellmCallId };
  if (!record.litellmCallId) return { kind: "unrecordable", reason: "missing-call-id" };
  return { kind: "append", costUsd: record.cost.usd, litellmCallId: record.litellmCallId };
}

// ── 定點十進位 ──

/**
 * 非負十進位字串（可含科學記號，LiteLLM 會回 "3.8e-06"）→ 10^-10 為單位的 BigInt，超出精度的部分無條件進位。
 * 不合法、負數、NaN 回 null。
 */
export function parseDecimal(s: string): bigint | null {
  const m = /^(\d+)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/u.exec(s.trim());
  if (!m) return null;
  const intPart = m[1] ?? "0";
  const frac = m[2] ?? "";
  const exp = Number(m[3] ?? "0");
  if (!Number.isSafeInteger(exp) || Math.abs(exp) > 1000) return null;
  // 值 = digits × 10^(exp - frac.length)；換到 10^-SCALE_DIGITS 為單位
  const digits = BigInt(intPart + frac);
  const shift = exp - frac.length + SCALE_DIGITS;
  if (shift >= 0) return digits * 10n ** BigInt(shift);
  return ceilDiv(digits, 10n ** BigInt(-shift));
}

function ceilDiv(a: bigint, b: bigint): bigint {
  return (a + b - 1n) / b;
}

/** 10^-10 為單位的 BigInt → 去掉尾端 0 的十進位字串（"0.0000038"、"5"、"0"）。 */
export function formatScaled(v: bigint): string {
  const int = v / SCALE;
  const frac = (v % SCALE).toString().padStart(SCALE_DIGITS, "0").replace(/0+$/u, "");
  return frac ? `${int}.${frac}` : `${int}`;
}
