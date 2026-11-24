// 命盤總覽的白話端點（P7-W7a）。都要登入；別人的盤與不存在的盤一律 404（見 charts.controller.ts）。
//
//   GET    /charts/:id/overview      200 骨架＋已存的白話（讀取時重驗引文、判斷 stale）組成的 A2UI 操作，加上每段的中繼資料與 autoGenerate。
//                                    503 knowledge_unavailable（沒有圖譜就驗不了引文；骨架仍可由排盤端點取得）。
//   POST   /charts/:id/overview/run  SSE、AG-UI 事件。body {}＝自動生成（該盤已有任何一列，含 failed，就 409 overview_exists）；
//                                    body {sections: [...]}＝只重生這幾段。每段完成就落庫，並送整份 ACTIVITY_SNAPSHOT（messageId 固定）。
//                                    這一輪不送 STATE_DELTA（總覽不是共享狀態）。
//   DELETE /charts/:id/overview      204，刪掉這張盤的全部段落（之後再打開會重新自動生成）。
//
// POST 開串流之前依序擋下（都回一般的 JSON 錯誤，不開串流，一個 LLM 請求都不送）：
//   401（全域守衛）→ 400 輸入 → 503 ai_unavailable → 503 knowledge_unavailable → aiEligibility（403／503，quota/ledger.ts）
//   → 404 命盤 → 409 run_in_progress → 409 overview_exists → 409 chart_unchartable。
// 額度只在開串流前查一次；一輪之中最多超扣 6 段 × max_tokens 的輸出價（同 agent 端點「先擋下一輪，不在一輪中途打斷」）。
// 每次 LLM 呼叫拿到回應就記帳（ledgerRecorder）；記帳失敗就停止排程、以 RUN_ERROR usage_record_failed 結束。
//
// 斷線：res.on("close") 且 !res.writableEnded → 中止進行中的呼叫；已完成並落庫的段留著，中止的段不寫入。
import { randomUUID } from "node:crypto";
import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Res } from "@nestjs/common";
import { EventType, aggregateTokenUsage, type Event, type TokenUsage } from "@ag-ui/core";
import { RUN_ERROR_MESSAGE } from "@ziwei/agent";
import { A2UI_SURFACE_ACTIVITY_TYPE, OVERVIEW_GENERATED_SECTIONS, type OverviewOperations } from "@ziwei/contracts";
import type { Response } from "express";
import { z } from "zod";
import type { UserRow } from "../accounts/users.repo.ts";
import { buildChartContext, type ChartContext } from "../agent/chart-view.ts";
import type { AgentRuntimeResult } from "../agent/runtime.ts";
import type { ComputeChart } from "../charts/chart-dto.ts";
import { getChart, type ChartRecord } from "../charts/charts.repo.ts";
import type { Db } from "../db/pool.ts";
import { CurrentUser } from "../http/auth.guard.ts";
import { ApiError, notFound, parseInput } from "../http/errors.ts";
import { AGENT_RUNTIME, CHART_COMPUTE, DB, KNOWLEDGE, LOGGER } from "../http/tokens.ts";
import { ymdString } from "../knowledge/readings.ts";
import { KNOWLEDGE_UNAVAILABLE, type KnowledgeRuntime, type ReadyKnowledge } from "../knowledge/runtime.ts";
import type { Logger } from "../logging/logger.ts";
import { aiEligibility, eligibilityRejection, ledgerRecorder } from "../quota/ledger.ts";
import { deleteOverviewRows, listOverviewRows, upsertOverviewRow } from "./overview.repo.ts";
import {
  assembleOverview,
  generateSections,
  overviewNow,
  readingCache,
  rowBasis,
  type AssembledOverview,
  type GeneratedSectionId,
  type OverviewNow,
  type OverviewSectionMeta,
  type ReadingOf,
} from "./overview.ts";

const idParam = z.uuid({ message: "不是合法的 id" });
const runBodySchema = z.strictObject({
  sections: z
    .array(z.enum(OVERVIEW_GENERATED_SECTIONS as [GeneratedSectionId, ...GeneratedSectionId[]]))
    .min(1, { message: "至少指定一段" })
    .refine((a) => new Set(a).size === a.length, { message: "段落不可重複" })
    .optional(),
});

/** ACTIVITY_SNAPSHOT 的 messageId：同一張盤固定一個，每次送整份、replace */
export const overviewMessageId = (chartId: string): string => `overview_${chartId}`;

export interface OverviewResponse {
  chartId: string;
  asOf: string;
  operations: OverviewOperations;
  sections: OverviewSectionMeta[];
  /** 前端第一次打開時要不要自動送 POST run：這張盤沒有任何一列，且這個帳號現在可以呼叫 AI */
  autoGenerate: boolean;
}

interface Prepared {
  chart: ChartRecord;
  ctx: ChartContext;
  now: OverviewNow;
  knowledge: ReadyKnowledge;
  readingOf: ReadingOf;
}

@Controller("charts")
export class OverviewController {
  private readonly log: Logger;
  /** 正在生成的盤（userId:chartId）。只在單一程序內有效（同 agent.controller.ts 的 running；重評觸發條件相同）。寫入另有 UNIQUE 兜底 */
  private readonly running = new Set<string>();

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(LOGGER) logger: Logger,
    @Inject(AGENT_RUNTIME) private readonly runtime: AgentRuntimeResult,
    @Inject(KNOWLEDGE) private readonly knowledge: KnowledgeRuntime,
    @Inject(CHART_COMPUTE) private readonly compute: ComputeChart,
  ) {
    this.log = logger.child("overview");
  }

  private requireKnowledge(): ReadyKnowledge {
    if (this.knowledge.kind !== "ready") throw new ApiError(503, KNOWLEDGE_UNAVAILABLE.code, KNOWLEDGE_UNAVAILABLE.message);
    return this.knowledge;
  }

  private async prepare(user: UserRow, chartId: string, knowledge: ReadyKnowledge): Promise<Prepared> {
    const chart = await getChart(this.db, user.id, chartId);
    if (!chart) throw notFound("這張命盤");
    const built = buildChartContext(chart.id, chart.birth, chart.profile);
    if (built.kind !== "ok") {
      this.log.error("保存的命盤排不出來", new Error(`chartFromBirth 回傳 ${built.reason}`), { userId: user.id, chartId: chart.id });
      throw new ApiError(409, "chart_unchartable", "這張命盤目前排不出來，請重新編輯出生資料");
    }
    const now = overviewNow(knowledge.niLayer);
    return { chart, ctx: built.ctx, now, knowledge, readingOf: readingCache(knowledge, built.ctx, now.asOf) };
  }

  private async assemble(user: UserRow, p: Prepared): Promise<AssembledOverview> {
    const computed = this.compute({ birth: p.chart.birth, profile: p.chart.profile, asOf: p.now.asOf });
    if (computed.kind !== "chart") throw new Error(`保存的命盤重算結果是 ${computed.kind}`);
    const rows = await listOverviewRows(this.db, user.id, p.chart.id);
    return assembleOverview({ chart: computed.chart, timeLayers: computed.timeLayers, rows, readingOf: p.readingOf, now: p.now, log: this.log, fields: { userId: user.id, chartId: p.chart.id } });
  }

  @Get(":id/overview")
  async get(@CurrentUser() user: UserRow, @Param("id") rawId: string): Promise<OverviewResponse> {
    const id = parseInput(idParam, rawId, "id");
    const knowledge = this.requireKnowledge();
    const p = await this.prepare(user, id, knowledge);
    const a = await this.assemble(user, p);
    const hasRows = a.sections.some((s) => s.generatedAt !== undefined);
    const autoGenerate = !hasRows && this.runtime.kind === "ready" && eligibilityRejection(await aiEligibility(this.db, user.id)) === null;
    return { chartId: p.chart.id, asOf: ymdString(p.now.asOf), operations: a.operations, sections: a.sections, autoGenerate };
  }

  @Delete(":id/overview")
  @HttpCode(204)
  async remove(@CurrentUser() user: UserRow, @Param("id") rawId: string): Promise<void> {
    const id = parseInput(idParam, rawId, "id");
    if (!(await getChart(this.db, user.id, id))) throw notFound("這張命盤");
    if (this.running.has(`${user.id}:${id}`)) throw new ApiError(409, "run_in_progress", "這張盤的總覽正在生成，請等它結束");
    const deleted = await deleteOverviewRows(this.db, user.id, id);
    this.log.info("刪除總覽", { userId: user.id, chartId: id, deleted });
  }

  @Post(":id/overview/run")
  async run(@CurrentUser() user: UserRow, @Param("id") rawId: string, @Body() body: unknown, @Res() res: Response): Promise<void> {
    const id = parseInput(idParam, rawId, "id");
    const input = parseInput(runBodySchema, body ?? {});
    if (this.runtime.kind !== "ready") throw new ApiError(503, "ai_unavailable", "AI 解讀目前沒有啟用，請稍後再試或聯絡管理員");
    const runtime = this.runtime.runtime;
    const knowledge = this.requireKnowledge();

    const eligibility = await aiEligibility(this.db, user.id);
    const rejection = eligibilityRejection(eligibility);
    if (rejection) {
      if (eligibility.kind === "error") this.log.error("額度查詢失敗，拒絕總覽生成", eligibility.error, { userId: user.id });
      else this.log.info("拒絕總覽生成", { userId: user.id, eligibility: eligibility.kind });
      throw new ApiError(rejection.status, rejection.code, rejection.message);
    }

    if (!(await getChart(this.db, user.id, id))) throw notFound("這張命盤");
    const lockKey = `${user.id}:${id}`;
    if (this.running.has(lockKey)) throw new ApiError(409, "run_in_progress", "這張盤的總覽正在生成，請等它結束");
    this.running.add(lockKey);
    try {
      const existing = await listOverviewRows(this.db, user.id, id);
      // 自動生成每張盤只有一次：已有任何一列（含 failed）就不再自動生成，要重生得指定段落
      if (input.sections === undefined && existing.length > 0) throw new ApiError(409, "overview_exists", "這張盤的總覽已經生成過；要重生請指定段落");
      const p = await this.prepare(user, id, knowledge);
      await this.stream(user, p, input.sections ?? [...OVERVIEW_GENERATED_SECTIONS], runtime, res);
    } finally {
      this.running.delete(lockKey);
    }
  }

  private async stream(user: UserRow, p: Prepared, sections: readonly GeneratedSectionId[], runtime: Extract<AgentRuntimeResult, { kind: "ready" }>["runtime"], res: Response): Promise<void> {
    const runId = randomUUID();
    const threadId = `overview:${p.chart.id}`;
    const fields = { userId: user.id, chartId: p.chart.id, runId };
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no", Connection: "keep-alive" });
    res.flushHeaders();
    const abort = new AbortController();
    let writes = 0;
    res.on("close", () => {
      if (res.writableEnded) return;
      this.log.info("前端斷線，中止總覽生成", { ...fields, eventsWritten: writes });
      abort.abort();
    });
    const write = (e: Event): void => {
      if (abort.signal.aborted || res.writableEnded) return;
      writes++;
      res.write(`data: ${JSON.stringify(e)}\n\n`);
    };

    write({ type: EventType.RUN_STARTED, threadId, runId, protocolVersion: "1.0" } as Event);
    const basis = rowBasis(p.now, p.knowledge);
    const result = await generateSections(sections, {
      runtime,
      knowledge: p.knowledge,
      ctx: p.ctx,
      readingOf: p.readingOf,
      signal: abort.signal,
      recordUsage: ledgerRecorder(this.db, user.id, this.log.child("quota"), fields),
      log: this.log,
      fields,
      onSection: async (section, outcome) => {
        const w = outcome.kind === "ready" ? { status: "ready" as const, params: outcome.params as unknown as Record<string, unknown>, ...basis } : { status: "failed" as const, errorCode: outcome.errorCode, ...basis };
        const written = await upsertOverviewRow(this.db, user.id, p.chart.id, section, w);
        if (!written) this.log.info("總覽：重生失敗，保留這段原本的白話", { ...fields, section, errorCode: outcome.kind === "failed" ? outcome.errorCode : null });
        const a = await this.assemble(user, p);
        write({ type: EventType.ACTIVITY_SNAPSHOT, messageId: overviewMessageId(p.chart.id), activityType: A2UI_SURFACE_ACTIVITY_TYPE, content: { a2ui_operations: a.operations, sections: a.sections }, replace: true } as Event);
      },
    });
    const usage: TokenUsage[] = result.calls.flatMap((c) => (c.usage ? [c.usage] : []));
    const usageField = usage.length > 0 ? { usage: aggregateTokenUsage(usage) } : {};
    let code: string | null = null;
    if (result.usageFailed) code = "usage_record_failed";
    else if (result.persistFailed) code = "persist_failed";
    else if (result.ready === 0 && result.gatewayErrors.length > 0) code = `llm_${result.gatewayErrors[0]}`;
    if (!result.aborted) {
      if (code !== null) write({ type: EventType.RUN_ERROR, message: RUN_ERROR_MESSAGE, code, ...usageField } as Event);
      else write({ type: EventType.RUN_FINISHED, threadId, runId, outcome: { type: "success" }, ...usageField } as Event);
    }
    this.log.info("總覽生成結束", { ...fields, requested: sections.length, ready: result.ready, llmCalls: result.calls.length, aborted: result.aborted, errorCode: code, eventsWritten: writes });
    if (!res.writableEnded) res.end();
  }
}
