// P6-P3 探針：小結卡工具 show_summary 對真閘道、真圖譜的行為（預設跳過：要花錢，五輪約 US$0.2–0.4）。
//   CARD_SMOKE=1 pnpm vitest run apps/api/test/card-tool.smoke.test.ts
// 閘道與圖譜設定由程式自己讀 repo 根目錄的 .env（不要在 shell 用 `. ./.env`，見 AGENTS.md「LLM」）。
//
// 它量的是設計決定需要的數字，不是功能驗收：
//   - 閘道收不收這份 strict 定義（收不收看第一輪有沒有 400）
//   - 模型在沒有被點名要求時，講完一個主題會不會呼叫 show_summary（呼叫率）
//   - 交出來的參數有沒有被後端退回（is_error 次數）
//   - 出卡之後模型有沒有接著寫解讀（textAfterCard）、一輪花幾次 LLM 呼叫
// 第一輪（2026-11-24）的教訓：提示詞要求「先寫解讀、最後出卡」時，模型出了卡就不寫解讀；所以改成「先出卡、再解讀」。
// 不起 API：直接跑 agent 迴圈，工具是正式的 chartTools、lookup_readings 與候選的 show_summary（show_source 拿掉）。
import { randomUUID } from "node:crypto";
import type { Event } from "@ag-ui/core";
import { createGatewayClient, readAgentConfig, runAgent, type AgentConfig, type BackendTool, type LlmCallRecord } from "@ziwei/agent";
import { checkEventSequence, checkEventShapes } from "@ziwei/agent/contract";
import { describe, expect, it } from "vitest";
import { SUMMARY_CARD_TOOL, summaryCardTool } from "../src/agent/card-tool.ts";
import { chartTools } from "../src/agent/chart-tools.ts";
import { buildChartContext } from "../src/agent/chart-view.ts";
import { knowledgeTools } from "../src/agent/knowledge-tools.ts";
import { RUN_LIMITS } from "../src/agent/runtime.ts";
import { buildSystemPrompt } from "../src/agent/system-prompt.ts";
import { uiStateAdapter, type UiState } from "../src/agent/ui-state.ts";
import { loadRootEnv } from "../src/config.ts";
import { loadKnowledgeRuntime, type ReadyKnowledge } from "../src/knowledge/runtime.ts";

const enabled = process.env.CARD_SMOKE === "1";

const QUESTIONS = ["我的事業運勢怎麼樣？", "感情方面要注意什麼？", "我的財運如何？", "我是什麼樣的個性？", "和父母長輩的關係怎麼看？"];
const AS_OF = { year: 2026, month: 11, day: 24 };
const TODAY = { todayTaipei: "2026-11-24", lunarYearToday: 2026 };

/** 正式的系統提示，只把出處卡那一條換成小結卡（P6-W6 會改正式的提示詞） */
function probeSystemPrompt(): string {
  const lines = buildSystemPrompt(TODAY).split("\n");
  const i = lines.findIndex((l) => l.includes("用 show_source 把你引用的"));
  if (i < 0) throw new Error("系統提示裡找不到出處卡那一條，探針的替換失效");
  lines[i] =
    `- 解讀一個主題時，查完斷語後先呼叫一次 ${SUMMARY_CARD_TOOL}：palaces 放你要講的宮位、quotes 放你最倚重的幾個單元 id、followUps 放建議接著問的問題。它會在畫面上顯示引文的原文、來源與授權，並在命盤上標出那幾宮。呼叫之後，再用自己的話把解讀寫出來（引文的原文卡片上已經有了，不必照抄）。`;
  return lines.join("\n").replaceAll("show_source", SUMMARY_CARD_TOOL);
}

interface RoundReport {
  question: string;
  outcome: string;
  llmCalls: number;
  seconds: number;
  usd: number | null;
  /** 每次 LLM 呼叫的區塊序列，例如 ["tool:read_chart,tool:lookup_readings", "text(312),tool:show_summary", "text(18)"] */
  shape: string[];
  cardCalls: number;
  cardErrors: number;
  cardArgs: unknown[];
  /** 最後一次卡片呼叫之後，模型又寫了幾個字 */
  textAfterCard: number;
  contract: string;
}

describe.skipIf(!enabled)("P6-P3：show_summary 對真閘道", () => {
  it("五個問題各跑一輪，印出呼叫率、退回次數、多出的呼叫與花費", async () => {
    loadRootEnv();
    const cfg: AgentConfig = readAgentConfig(process.env);
    const quiet = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {}, child: () => quiet } as never;
    const k = loadKnowledgeRuntime(process.env.KNOWLEDGE_GRAPH_PATH ?? null, false, quiet);
    if (k.kind !== "ready") throw new Error(`圖譜沒有載入（${k.reason}）；探針要用真的圖譜檔`);
    const knowledge: ReadyKnowledge = k;
    const built = buildChartContext("probe", { year: { calendar: "gregorian", year: 1990 }, date: { calendar: "solar", month: 5, day: 17 }, time: { kind: "taiwan-clock", hour: 8, minute: 20, cityId: "taipei" }, gender: "male" }, "taiwan");
    if (built.kind !== "ok") throw new Error("探針用的命盤排不出來");
    const ctx = built.ctx;

    const lookup = knowledgeTools(ctx, knowledge, AS_OF).find((t) => t.definition.name === "lookup_readings");
    if (!lookup) throw new Error("找不到 lookup_readings");
    const lookupForProbe: BackendTool<UiState> = { ...lookup, definition: { ...lookup.definition, description: (lookup.definition.description ?? "").replaceAll("show_source 打開出處卡", `${SUMMARY_CARD_TOOL} 放進小結卡`).replaceAll("show_source", SUMMARY_CARD_TOOL) } };
    const tools = [...chartTools(ctx), lookupForProbe, summaryCardTool(ctx, knowledge, AS_OF)];
    const client = createGatewayClient(cfg.gateway);
    const reports: RoundReport[] = [];

    for (const question of QUESTIONS) {
      const events: Event[] = [];
      const records: LlmCallRecord[] = [];
      const started = performance.now();
      const r = await runAgent(
        { threadId: randomUUID(), runId: randomUUID(), state: { chartId: "probe" }, messages: [{ id: randomUUID(), role: "user", content: question }], tools: [], context: [], forwardedProps: {} },
        { transcript: [], seenUserMessageIds: new Set(), pendingInterrupts: [], heldResults: [] },
        {
          client,
          options: { model: cfg.model, prices: cfg.prices, system: probeSystemPrompt(), ...RUN_LIMITS },
          tools,
          state: uiStateAdapter(ctx, () => true, () => {}),
          emit: (e) => void events.push(e),
          recordUsage: async (rec) => void records.push(rec),
          logger: { warn: () => {}, error: () => {} },
          signal: new AbortController().signal,
        },
      );
      const seconds = (performance.now() - started) / 1000;
      const assistants = r.appendMessages.filter((m) => m.role === "assistant");
      const shape = assistants.map((m) =>
        (typeof m.content === "string" ? [{ type: "text", text: m.content }] : m.content)
          .filter((b) => b.type === "text" || b.type === "tool_use")
          .map((b) => (b.type === "text" ? `text(${b.text.length})` : `tool:${(b as { name: string }).name}`))
          .join(","),
      );
      const cardUses = assistants.flatMap((m) => (typeof m.content === "string" ? [] : m.content.filter((b) => b.type === "tool_use" && b.name === SUMMARY_CARD_TOOL))) as { id: string; input: unknown }[];
      const results = r.appendMessages.filter((m) => m.role === "user" && typeof m.content !== "string").flatMap((m) => m.content as { type: string; tool_use_id?: string; is_error?: boolean }[]);
      const cardErrors = cardUses.filter((u) => results.some((x) => x.type === "tool_result" && x.tool_use_id === u.id && x.is_error)).length;
      const lastCardMsg = assistants.findLastIndex((m) => typeof m.content !== "string" && m.content.some((b) => b.type === "tool_use" && b.name === SUMMARY_CARD_TOOL));
      const textAfterCard = lastCardMsg < 0 ? 0 : assistants.slice(lastCardMsg + 1).reduce((n, m) => n + (typeof m.content === "string" ? m.content.length : m.content.reduce((k2, b) => k2 + (b.type === "text" ? b.text.length : 0), 0)), 0);
      const known = records.every((x) => x.cost.kind === "known");
      const shapeProblems = checkEventShapes(events);
      const seqProblem = await checkEventSequence(events);
      reports.push({
        question,
        outcome: r.outcome + (r.errorCode ? `:${r.errorCode}` : ""),
        llmCalls: records.length,
        seconds: Math.round(seconds * 10) / 10,
        usd: known ? records.reduce((n, x) => n + Number((x.cost as { usd: string }).usd), 0) : null,
        shape,
        cardCalls: cardUses.length,
        cardErrors,
        cardArgs: cardUses.map((u) => u.input),
        textAfterCard,
        contract: shapeProblems.length === 0 && seqProblem === null ? "ok" : `形狀 ${shapeProblems.length}、順序 ${seqProblem ?? "ok"}`,
      });
    }

    const called = reports.filter((x) => x.cardCalls > 0).length;
    const total = reports.reduce((n, x) => n + (x.usd ?? 0), 0);
    process.stdout.write(`\nP6-P3 結果（模型 ${cfg.model}）\n${reports.map((x) => JSON.stringify(x)).join("\n")}\n呼叫率 ${called}/${reports.length}；退回 ${reports.reduce((n, x) => n + x.cardErrors, 0)} 次；合計 US$${total.toFixed(4)}${reports.some((x) => x.usd === null) ? "（有花費未知的呼叫）" : ""}\n`);
    // 只斷言「探針本身跑完了」：每一輪都有結果、契約兩道都過。呼叫率是量測值，不是門檻。
    expect(reports).toHaveLength(QUESTIONS.length);
    for (const x of reports) expect(x.contract, x.question).toBe("ok");
  }, 900_000);
});
