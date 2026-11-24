// 命盤總覽的白話（P7-W7a）：讀取時組版、判斷 stale，以及每段一次獨立呼叫的生成。端點在 overview.controller.ts。
//
// 組版（assembleOverview）：骨架事實（skeleton.ts）＋已存的參數 → toOverviewOperations。已存的參數一律再驗一次
// （overviewSectionInputSchema，加上「引文仍在現在這份讀本裡」），不信任資料庫裡的形狀。
//
// stale（讀取時比出來，不存）：生成當時的條件與現在不同就標 stale，內容照樣給（按了才重生）。原因可同時成立：
//   decadal_changed     生成那年與今年不在同一個大限。讀本依 asOf 查，其中只有「當前大限」那幾行跟時間有關，
//                       所以大限一換才過期，不是每跨一年都過期（已定案的「跨年標過期」只針對今年運勢段，而 year 段不生成白話）
//   ni_layer_off        生成時倪師層開、現在關（P1：約三成引文是倪師單元，關掉後全失效）
//   quotes_unavailable  引文已不在現在這份讀本裡（圖譜重編、大限改變、倪師層關閉）
// 生成（generateSections）：每段一次獨立呼叫（P1 定案：一次產六段只省 35%、要等 15–24 秒且白話變短）。
// 平行 6；遇到 429 之後整個池退回 3，429 的那一段直接 failed，不重試同一呼叫（重試會讓同一段計費多次）。
// year 段不在 OVERVIEW_GENERATED_SECTIONS，這裡沒有任何路徑會替它呼叫 LLM（P7-P2 定案）。
import { callSingle, type GatewayErrorCategory, type LlmCallRecord } from "@ziwei/agent";
import {
  OVERVIEW_GENERATED_SECTIONS,
  overviewSectionInputSchema,
  overviewSectionTopic,
  toOverviewOperations,
  type ChartDto,
  type OverviewOperations,
  type OverviewSectionId,
  type OverviewSectionInput,
  type OverviewSectionSpec,
  type OverviewSectionState,
  type TimeLayersDto,
} from "@ziwei/contracts";
import { type Ymd } from "@ziwei/engine";
import { taipeiToday } from "../charts/chart-dto.ts";
import type { Reading } from "@ziwei/knowledge";
import { natalView, type ChartContext } from "../agent/chart-view.ts";
import type { AgentRuntime } from "../agent/runtime.ts";
import { readingFor, unknownKeys, ymdString } from "../knowledge/readings.ts";
import type { ReadyKnowledge } from "../knowledge/runtime.ts";
import type { Logger } from "../logging/logger.ts";
import type { OverviewRowBasis, OverviewRowRecord } from "./overview.repo.ts";
import { OVERVIEW_MAX_TOKENS, OVERVIEW_OUTPUT_SCHEMA, OVERVIEW_PROMPT_VERSION, OVERVIEW_SYSTEM_PROMPT, overviewUserMessage, readingLines } from "./prompt.ts";
import { overviewSkeletonSpecs } from "./skeleton.ts";

export type GeneratedSectionId = (typeof OVERVIEW_GENERATED_SECTIONS)[number];
export const isGeneratedSection = (s: string): s is GeneratedSectionId => (OVERVIEW_GENERATED_SECTIONS as readonly string[]).includes(s);

/** P1 定案的平行度：6 段同時（整盤 5.4–8.4 秒）；遇 429 退回 3 */
export const OVERVIEW_PARALLEL = { normal: 6, afterRateLimit: 3 } as const;

export const STALE_REASONS = ["decadal_changed", "ni_layer_off", "quotes_unavailable"] as const;
export type StaleReason = (typeof STALE_REASONS)[number];

/** 「現在」：後端換算好的台灣日期與它的農曆年，加上全站的倪師層 */
export interface OverviewNow {
  asOf: Ymd;
  lunarYear: number;
  niLayer: boolean;
}

/** 今天（台灣時間）。只在端點進入時讀一次時鐘，之後一路當參數傳；換算在 chart-dto.ts 的 taipeiToday。 */
export function overviewNow(niLayer: boolean, clock: () => Date = () => new Date()): OverviewNow {
  const t = taipeiToday(clock());
  return { asOf: t.asOf, lunarYear: t.lunarYear, niLayer };
}

/** 段落的中繼資料（給前端顯示 stale 原因、失敗分類）；A2UI 本身只帶狀態 */
export interface OverviewSectionMeta {
  section: OverviewSectionId;
  state: OverviewSectionState;
  staleReasons?: StaleReason[];
  errorCode?: string;
  generatedAt?: string;
}

export interface AssembledOverview {
  operations: OverviewOperations;
  sections: OverviewSectionMeta[];
}

/** 讀本快取：同一次請求裡每個主題只查一次 */
export type ReadingOf = (section: GeneratedSectionId) => Reading;
export function readingCache(k: ReadyKnowledge, ctx: ChartContext, asOf: Ymd): ReadingOf {
  const memo = new Map<GeneratedSectionId, Reading>();
  return (section) => {
    let r = memo.get(section);
    if (!r) {
      r = readingFor(k, ctx.chart, asOf, overviewSectionTopic(section)!);
      memo.set(section, r);
    }
    return r;
  };
}

export function assembleOverview(o: {
  chart: ChartDto;
  timeLayers: TimeLayersDto;
  rows: readonly OverviewRowRecord[];
  readingOf: ReadingOf;
  now: OverviewNow;
  log: Logger;
  fields: Record<string, string>;
}): AssembledOverview {
  const base = overviewSkeletonSpecs(o.chart, o.timeLayers);
  const byId = new Map(o.rows.map((r) => [r.sectionId, r] as const));
  const metas: OverviewSectionMeta[] = [];
  const sections = base.sections.map((spec): OverviewSectionSpec => {
    const row = byId.get(spec.section);
    if (!row || !isGeneratedSection(spec.section)) {
      metas.push({ section: spec.section, state: spec.state });
      return spec;
    }
    const generatedAt = row.updatedAt.toISOString();
    if (row.status === "failed") {
      metas.push({ section: spec.section, state: "failed", errorCode: row.errorCode ?? "unknown", generatedAt });
      return { ...spec, state: "failed" };
    }
    const parsed = overviewSectionInputSchema.safeParse(row.params);
    if (!parsed.success) {
      // 資料庫裡的參數不合現在的契約（契約改了或被手改）：不顯示，當成失敗
      o.log.error("已存的總覽參數不合契約", new Error(parsed.error.issues.map((i) => `${i.path.join(".")} ${i.code}`).join("；")), { ...o.fields, section: spec.section });
      metas.push({ section: spec.section, state: "failed", errorCode: "stored_invalid", generatedAt });
      return { ...spec, state: "failed" };
    }
    const reasons: StaleReason[] = [];
    if (decadalOfYear(o.timeLayers, row.lunarYear) !== decadalOfYear(o.timeLayers, o.now.lunarYear)) reasons.push("decadal_changed");
    if (row.niLayer && !o.now.niLayer) reasons.push("ni_layer_off");
    if (unknownKeys(o.readingOf(spec.section), parsed.data.quotes).length > 0) reasons.push("quotes_unavailable");
    const state: OverviewSectionState = reasons.length > 0 ? "stale" : "ready";
    metas.push({ section: spec.section, state, ...(reasons.length > 0 ? { staleReasons: reasons } : {}), generatedAt });
    return { ...spec, state, content: parsed.data };
  });
  return { operations: toOverviewOperations({ asOf: ymdString(o.now.asOf), sections }), sections: metas };
}

/** 某個農曆年落在第幾個大限（童限或超出範圍為 null）；查 W1 的 timeLayers.years，不另算 */
function decadalOfYear(t: TimeLayersDto, lunarYear: number): number | null {
  if (t.kind !== "resolved") return null;
  return t.years.find((y) => y.year === lunarYear)?.decadalIndex ?? null;
}

// ── 生成 ──

/** 一段的生成結果。aborted 不寫入（斷線或記帳失敗後中止的段） */
export type SectionOutcome =
  | { kind: "ready"; params: OverviewSectionInput }
  | { kind: "failed"; errorCode: string; gateway?: GatewayErrorCategory }
  | { kind: "aborted" };

export interface GenerateDeps {
  runtime: AgentRuntime;
  knowledge: ReadyKnowledge;
  ctx: ChartContext;
  readingOf: ReadingOf;
  signal: AbortSignal;
  recordUsage: (rec: LlmCallRecord) => Promise<void>;
  /** 每段結束（含失敗）就呼叫一次，依完成順序、一次一個（前一個 resolve 之後才呼叫下一個）。丟出例外＝停止排程 */
  onSection: (section: GeneratedSectionId, outcome: Exclude<SectionOutcome, { kind: "aborted" }>) => Promise<void>;
  log: Logger;
  fields: Record<string, string>;
}

export interface GenerateResult {
  /** 前端斷線 */
  aborted: boolean;
  /** 記帳失敗：停止排程，後面的段不再呼叫 */
  usageFailed: boolean;
  /** onSection 丟錯（落庫失敗）：停止排程 */
  persistFailed: boolean;
  calls: LlmCallRecord[];
  ready: number;
  gatewayErrors: GatewayErrorCategory[];
}

export function rowBasis(now: OverviewNow, k: ReadyKnowledge): OverviewRowBasis {
  return { asOf: ymdString(now.asOf), lunarYear: now.lunarYear, niLayer: now.niLayer, graphDigest: k.graph.header.bodySha256, promptVersion: OVERVIEW_PROMPT_VERSION };
}

async function generateOne(section: GeneratedSectionId, deps: GenerateDeps, signal: AbortSignal, calls: LlmCallRecord[], chartJson: string): Promise<SectionOutcome> {
  const reading = deps.readingOf(section);
  const lines = readingLines(reading);
  // 讀本是空的：沒有依據就沒有白話，不送 LLM（AGENTS.md「LLM」：查不到就說查不到）
  if (lines.length === 0) return { kind: "failed", errorCode: "no_reading" };
  const r = await callSingle(
    { model: deps.runtime.model, prices: deps.runtime.prices, system: OVERVIEW_SYSTEM_PROMPT, user: overviewUserMessage(section, chartJson, lines), maxTokens: OVERVIEW_MAX_TOKENS, jsonSchema: OVERVIEW_OUTPUT_SCHEMA },
    {
      client: deps.runtime.client,
      signal,
      recordUsage: async (rec) => {
        calls.push(rec);
        await deps.recordUsage(rec);
      },
    },
  );
  const f = { ...deps.fields, section };
  if (r.kind === "aborted") return { kind: "aborted" };
  if (r.kind === "failed") {
    // 只記分類後的欄位，不記閘道原始訊息（會帶金鑰片段）
    deps.log.warn("總覽：LLM 呼叫失敗", { ...f, category: r.error.category, status: r.error.status, type: r.error.type, code: r.error.code, errorClass: r.error.errorClass, callId: r.error.callId, durationMs: r.durationMs });
    return { kind: "failed", errorCode: `llm_${r.error.category}`, gateway: r.error.category };
  }
  const callId = r.record.litellmCallId;
  if (r.stopReason !== "end_turn") {
    deps.log.warn("總覽：LLM 回應以非預期的原因停止", { ...f, stopReason: r.stopReason, callId });
    return { kind: "failed", errorCode: `stop_${r.stopReason ?? "unknown"}` };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(r.text);
  } catch {
    deps.log.warn("總覽：模型輸出不是 JSON", { ...f, callId, chars: r.text.length });
    return { kind: "failed", errorCode: "invalid_output" };
  }
  const parsed = overviewSectionInputSchema.safeParse(raw);
  if (!parsed.success) {
    // 只記路徑與分類碼，不記模型寫的文字
    deps.log.warn("總覽：模型輸出不合契約", { ...f, callId, issues: parsed.error.issues.map((i) => `${i.path.join(".")}:${i.code}`).join(",") });
    return { kind: "failed", errorCode: "invalid_output" };
  }
  const missing = unknownKeys(reading, parsed.data.quotes);
  if (missing.length > 0) {
    deps.log.warn("總覽：引文不在這段的讀本裡", { ...f, callId, missing: missing.length, quotes: parsed.data.quotes.length });
    return { kind: "failed", errorCode: "quote_not_in_reading" };
  }
  deps.log.info("總覽：一段生成完成", { ...f, callId, durationMs: r.durationMs, outputTokens: r.record.usage?.outputTokens ?? null });
  return { kind: "ready", params: parsed.data };
}

export async function generateSections(sections: readonly GeneratedSectionId[], deps: GenerateDeps): Promise<GenerateResult> {
  const inner = new AbortController();
  const onOuter = (): void => inner.abort();
  if (deps.signal.aborted) inner.abort();
  else deps.signal.addEventListener("abort", onOuter, { once: true });
  const chartJson = JSON.stringify(natalView(deps.ctx));
  const result: GenerateResult = { aborted: false, usageFailed: false, persistFailed: false, calls: [], ready: 0, gatewayErrors: [] };
  const queue = [...sections];
  let limit: number = OVERVIEW_PARALLEL.normal;
  let active = 0;
  let stopped = false;
  // 落庫與送事件依完成順序、一次一個：每段的 ACTIVITY_SNAPSHOT 都是「到這一段為止」的整份
  let chain: Promise<void> = Promise.resolve();

  await new Promise<void>((resolve) => {
    const finishIfIdle = (): void => {
      if (active === 0 && (stopped || queue.length === 0)) resolve();
    };
    const pump = (): void => {
      while (!stopped && active < limit && queue.length > 0) {
        const section = queue.shift()!;
        active++;
        void (async () => {
          let outcome: SectionOutcome;
          try {
            outcome = await generateOne(section, deps, inner.signal, result.calls, chartJson);
          } catch (err) {
            if (inner.signal.aborted && !result.usageFailed) outcome = { kind: "aborted" };
            else if (!stopped && !inner.signal.aborted) {
              // generateOne 只在 recordUsage 或程式錯誤時丟出；兩者都不可再繼續花錢
              deps.log.error("總覽：一段生成時發生錯誤，停止排程", err, { ...deps.fields, section });
              result.usageFailed = true;
              stopped = true;
              inner.abort();
              outcome = { kind: "aborted" };
            } else outcome = { kind: "aborted" };
          }
          if (outcome.kind === "failed" && outcome.gateway === "rate-limited" && limit !== OVERVIEW_PARALLEL.afterRateLimit) {
            limit = OVERVIEW_PARALLEL.afterRateLimit;
            deps.log.warn("總覽：閘道回 429，平行度退回", { ...deps.fields, parallel: limit });
          }
          if (outcome.kind === "failed" && outcome.gateway) result.gatewayErrors.push(outcome.gateway);
          if (outcome.kind !== "aborted" && !stopped) {
            const done = outcome;
            chain = chain.then(async () => {
              if (stopped) return;
              try {
                await deps.onSection(section, done);
                if (done.kind === "ready") result.ready++;
              } catch (err) {
                deps.log.error("總覽：一段落庫失敗，停止排程", err, { ...deps.fields, section });
                result.persistFailed = true;
                stopped = true;
                inner.abort();
              }
            });
            await chain;
          }
          active--;
          if (deps.signal.aborted) {
            result.aborted = true;
            stopped = true;
          }
          pump();
          finishIfIdle();
        })();
      }
      finishIfIdle();
    };
    pump();
  });
  deps.signal.removeEventListener("abort", onOuter);
  if (deps.signal.aborted) result.aborted = true;
  return result;
}
