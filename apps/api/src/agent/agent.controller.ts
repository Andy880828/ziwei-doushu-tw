// AG-UI 端點：POST /agent/run，輸入是 RunAgentInput，輸出是 AG-UI 事件的 SSE。一輪（run）＝一次 HTTP 請求。
//
// 開串流之前依序擋下（都回一般的 JSON 錯誤，不開串流）：
//   未登入 401（全域守衛）→ 輸入不合法 400 → 閘道沒設定 503 ai_unavailable → 知識圖譜不可用 503 knowledge_unavailable → aiEligibility 不是 allowed（403／503，
//   見 quota/ledger.ts 的 eligibilityRejection）→ 同一個 thread 已有一輪在跑 409 → 命盤不是你的 404。
//   走到 aiEligibility 之前沒有任何 LLM 請求；被它擋下也一樣，一個都不送。
//
// 對話紀錄以後端為準（AGENTS.md「AG-UI」）：thread 的訊息、已採用的 user 訊息 id、待答反問都從資料庫讀；
// 前端送來的 messages 只取新的 user 訊息（迴圈負責去重），assistant 內容一律不採信。
//
// 結束事件（RUN_FINISHED／RUN_ERROR）先扣住，等這一輪的紀錄寫進資料庫才送出：寫入失敗時改送 RUN_ERROR persist_failed，
// 前端不會看到「成功」卻在重整後發現訊息不見。
//
// 取消與斷線：res.on("close") 且 !res.writableEnded ＝ 前端斷線，觸發 AbortSignal，SDK 中止對閘道的請求。
// 斷線後不送任何事件（迴圈與這裡的 write 都會擋）；半截的 assistant 訊息迴圈本來就不放進 appendMessages。
import { Body, Controller, Inject, Post, Res } from "@nestjs/common";
import type Anthropic from "@anthropic-ai/sdk";
import { EventType, type Event } from "@ag-ui/core";
import { RUN_ERROR_MESSAGE, runAgent, type AgentRunResult, type PendingInterrupt, type ThreadSnapshot } from "@ziwei/agent";
import { solarToLunar } from "@ziwei/engine";
import type { Response } from "express";
import type { UserRow } from "../accounts/users.repo.ts";
import { getChart } from "../charts/charts.repo.ts";
import { findThread, openThread, saveThreadRun, type ThreadRecord } from "../conversations/conversations.repo.ts";
import { withTransaction, type Db } from "../db/pool.ts";
import { CurrentUser } from "../http/auth.guard.ts";
import { ApiError, notFound } from "../http/errors.ts";
import { AGENT_RUNTIME, DB, KNOWLEDGE, LOGGER } from "../http/tokens.ts";
import { KNOWLEDGE_UNAVAILABLE, type KnowledgeRuntime, type ReadyKnowledge } from "../knowledge/runtime.ts";
import type { Logger } from "../logging/logger.ts";
import { aiEligibility, eligibilityRejection, ledgerRecorder } from "../quota/ledger.ts";
import { buildChartContext } from "./chart-view.ts";
import { chartTools } from "./chart-tools.ts";
import { summaryCardTool } from "./card-tool.ts";
import { countUnitKeysIn, knowledgeTools } from "./knowledge-tools.ts";
import { chartIdFromState, parseRunInput } from "./run-input.ts";
import { RUN_LIMITS, type AgentRuntimeResult } from "./runtime.ts";
import { buildSystemPrompt } from "./system-prompt.ts";
import { uiStateAdapter } from "./ui-state.ts";

const TAIPEI_DATE = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit" });

/** 「現在」只在這裡讀一次（後端換算成台灣日期），引擎、圖譜查詢與迴圈都不讀時鐘。 */
function todayInTaipei(): { todayTaipei: string; lunarYearToday: number; asOf: { year: number; month: number; day: number } } {
  const todayTaipei = TAIPEI_DATE.format(new Date());
  const [year, month, day] = todayTaipei.split("-").map(Number) as [number, number, number];
  return { todayTaipei, lunarYearToday: solarToLunar({ year, month, day }).year, asOf: { year, month, day } };
}

const isTerminal = (e: Event): boolean => e.type === EventType.RUN_FINISHED || e.type === EventType.RUN_ERROR;

@Controller("agent")
export class AgentController {
  private readonly log: Logger;
  /**
   * 正在跑的 thread（userId:threadId）。同一個 thread 同時只能有一輪：兩輪同時讀到同一份紀錄再各自附加會讓對話分岔。
   * 限制：只在單一程序內有效（同 http/rate-limit.ts）。重評觸發條件：API 跑超過一個程序時，改用資料庫的租約欄位。
   * 寫入時另有 FOR UPDATE 與 seq 唯一約束兜底。
   */
  private readonly running = new Set<string>();

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(LOGGER) logger: Logger,
    @Inject(AGENT_RUNTIME) private readonly runtime: AgentRuntimeResult,
    @Inject(KNOWLEDGE) private readonly knowledge: KnowledgeRuntime,
  ) {
    this.log = logger.child("agent");
  }

  @Post("run")
  async run(@CurrentUser() user: UserRow, @Body() body: unknown, @Res() res: Response): Promise<void> {
    const input = parseRunInput(body);
    if (this.runtime.kind !== "ready") throw new ApiError(503, "ai_unavailable", "AI 解讀目前沒有啟用，請稍後再試或聯絡管理員");
    const runtime = this.runtime.runtime;
    // 沒有圖譜就沒有可查證的斷語：整個 AI 解讀停用，不退回「只看命盤結構」（那會讓 AI 在沒有依據下解讀）
    if (this.knowledge.kind !== "ready") throw new ApiError(503, KNOWLEDGE_UNAVAILABLE.code, KNOWLEDGE_UNAVAILABLE.message);
    const knowledge = this.knowledge;

    const eligibility = await aiEligibility(this.db, user.id);
    const rejection = eligibilityRejection(eligibility);
    if (rejection) {
      if (eligibility.kind === "error") this.log.error("額度查詢失敗，拒絕 AI 請求", eligibility.error, { userId: user.id });
      else this.log.info("拒絕 AI 請求", { userId: user.id, eligibility: eligibility.kind });
      throw new ApiError(rejection.status, rejection.code, rejection.message);
    }

    const lockKey = `${user.id}:${input.threadId}`;
    if (this.running.has(lockKey)) throw new ApiError(409, "run_in_progress", "這個對話還有一輪回答沒有結束，請等它結束或先取消");
    this.running.add(lockKey);
    try {
      let thread: ThreadRecord | null = await findThread(this.db, user.id, input.threadId);
      if (!thread) {
        const opened = await openThread(this.db, user.id, chartIdFromState(input.state), input.threadId);
        if (opened.kind === "chart-not-found") throw notFound("這張命盤");
        thread = opened.thread;
      }
      const chart = await getChart(this.db, user.id, thread.chartId);
      if (!chart) throw notFound("這張命盤");
      const built = buildChartContext(chart.id, chart.birth, chart.profile);
      if (built.kind !== "ok") {
        this.log.error("保存的命盤排不出來", new Error(`chartFromBirth 回傳 ${built.reason}`), { userId: user.id, chartId: chart.id });
        throw new ApiError(409, "chart_unchartable", "這張命盤目前排不出來，請重新編輯出生資料");
      }
      await this.stream(user, input, thread, built.ctx, runtime, knowledge, res);
    } finally {
      this.running.delete(lockKey);
    }
  }

  private async stream(
    user: UserRow,
    input: ReturnType<typeof parseRunInput>,
    thread: ThreadRecord,
    ctx: Parameters<typeof chartTools>[0],
    runtime: Extract<AgentRuntimeResult, { kind: "ready" }>["runtime"],
    knowledge: ReadyKnowledge,
    res: Response,
  ): Promise<void> {
    const fields = { userId: user.id, conversationId: thread.conversationId, runId: input.runId };
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no", Connection: "keep-alive" });
    res.flushHeaders();

    const abort = new AbortController();
    let writes = 0;
    let writesAfterClose = 0;
    res.on("close", () => {
      if (res.writableEnded) return;
      this.log.info("前端斷線，中止這一輪", { ...fields, eventsWritten: writes });
      abort.abort();
    });
    const write = (e: Event): void => {
      if (abort.signal.aborted || res.writableEnded) {
        writesAfterClose++;
        return;
      }
      writes++;
      res.write(`data: ${JSON.stringify(e)}\n\n`);
    };
    let terminal: Event | null = null;
    const emit = (e: Event): void => {
      if (isTerminal(e)) terminal = e;
      else write(e);
    };

    const snapshot: ThreadSnapshot = {
      transcript: thread.transcript as Anthropic.MessageParam[],
      seenUserMessageIds: new Set(thread.seenUserMessageIds),
      pendingInterrupts: thread.pendingInterrupts as PendingInterrupt[],
      heldResults: thread.heldResults as Anthropic.ToolResultBlockParam[],
    };
    const agentLog = {
      warn: (msg: string, f?: Record<string, string | number | boolean | null | undefined>) => this.log.warn(msg, { ...fields, ...f }),
      error: (msg: string, err: unknown, f?: Record<string, string | number | boolean | null | undefined>) => this.log.error(msg, err, { ...fields, ...f }),
    };

    const today = todayInTaipei();
    let result: AgentRunResult<unknown> | null = null;
    try {
      result = (await runAgent(input, snapshot, {
        client: runtime.client,
        options: { model: runtime.model, prices: runtime.prices, system: buildSystemPrompt(today), ...RUN_LIMITS },
        tools: [...chartTools(ctx), ...knowledgeTools(ctx, knowledge, today.asOf), summaryCardTool(ctx, knowledge, today.asOf)],
        state: uiStateAdapter(ctx, (corrected) => this.log.info("前端送來的 state 被校正", { ...fields, correctedFields: corrected.join(",") })),
        emit,
        recordUsage: ledgerRecorder(this.db, user.id, this.log.child("quota"), fields),
        logger: agentLog,
        signal: abort.signal,
      })) as AgentRunResult<unknown>;
    } catch (err) {
      this.log.error("agent 迴圈丟出例外", err, fields);
      terminal = { type: EventType.RUN_ERROR, message: RUN_ERROR_MESSAGE, code: "internal_error" };
    }

    let persisted = true;
    // 沒有任何改變（例如沒被回答的反問原樣再送一次）就不寫：對話紀錄不動
    const changed =
      result !== null &&
      (result.appendMessages.length > 0 ||
        result.newUserMessageIds.length > 0 ||
        JSON.stringify(result.pendingInterrupts) !== JSON.stringify(thread.pendingInterrupts) ||
        JSON.stringify(result.heldResults) !== JSON.stringify(thread.heldResults));
    if (result && changed) {
      const r = result;
      try {
        persisted = await withTransaction(this.db, (tx) =>
          saveThreadRun(tx, user.id, thread.conversationId, {
            append: r.appendMessages as { role: "user" | "assistant"; content: unknown }[],
            newUserMessageIds: r.newUserMessageIds,
            pendingInterrupts: r.pendingInterrupts,
            heldResults: r.heldResults,
            activities: r.activities,
          }),
        );
        if (!persisted) this.log.warn("寫回時對話已不存在（這一輪進行中被刪除）", fields);
      } catch (err) {
        persisted = false;
        this.log.error("這一輪的對話紀錄寫入失敗", err, fields);
      }
    }
    if (!persisted && terminal) terminal = { type: EventType.RUN_ERROR, message: RUN_ERROR_MESSAGE, code: "persist_failed" };
    if (terminal) write(terminal);

    // 這一輪寫進對話紀錄的 assistant 文字裡出現幾個單元鍵（提示詞有沒有效的觀察值；取消或失敗而沒寫入的回答不算）
    const unitKeysInAnswer = persisted && result ? countUnitKeysIn(result.appendMessages as Anthropic.MessageParam[]) : null;
    if (unitKeysInAnswer) this.log.warn("回答文字裡出現單元鍵", { ...fields, unitKeysInAnswer });
    this.log.info("AI 一輪結束", {
      ...fields,
      unitKeysInAnswer,
      outcome: result?.outcome ?? "error",
      errorCode: result?.errorCode,
      llmCalls: result?.calls.length ?? 0,
      appended: result?.appendMessages.length ?? 0,
      eventsWritten: writes,
      writesAfterClose,
    });
    if (!res.writableEnded) res.end();
  }
}
