// 對話的讀取與刪除 API。寫入由 P3-3 的 AG-UI 端點經 conversations.repo.ts 進行，這裡不開放。
// 別人的對話回 404，理由同 charts.controller.ts。
import { Controller, Delete, Get, HttpCode, Inject, Param, Query } from "@nestjs/common";
import { activityMessageId } from "@ziwei/agent";
import { z } from "zod";
import type { UserRow } from "../accounts/users.repo.ts";
import type { Db } from "../db/pool.ts";
import { CurrentUser } from "../http/auth.guard.ts";
import { notFound, parseInput } from "../http/errors.ts";
import { DB, LOGGER } from "../http/tokens.ts";
import type { Logger } from "../logging/logger.ts";
import { deleteAllConversations, deleteConversation, getConversation, listConversations, type ConversationSummary } from "./conversations.repo.ts";

const idParam = z.uuid({ message: "不是合法的 id" });
const filterSchema = z.strictObject({ chartId: z.uuid({ message: "不是合法的 id" }).optional() });

function view(c: ConversationSummary): { id: string; chartId: string; threadId: string | null; title: string | null; messageCount: number; createdAt: string; updatedAt: string } {
  return { id: c.id, chartId: c.chartId, threadId: c.threadId, title: c.title, messageCount: c.messageCount, createdAt: c.createdAt.toISOString(), updatedAt: c.updatedAt.toISOString() };
}

/**
 * 待答反問 → 給前端的 AG-UI Interrupt。資料庫存的是 @ziwei/agent 的 PendingInterrupt（{toolUseId, interrupt}）；
 * toolUseId 是後端對回 Claude 工具呼叫用的，不外送。重新整理頁面後，前端靠這份把問題與選項畫回來，續跑時用 interrupt.id 回答。
 */
function publicInterrupts(pending: readonly unknown[]): unknown[] {
  return pending.flatMap((p) => {
    const i = (p as { interrupt?: unknown } | null)?.interrupt;
    return typeof i === "object" && i !== null ? [i] : [];
  });
}

interface ActivityView {
  toolUseId: string;
  messageId: string;
  activityType: string;
  content: Record<string, unknown>;
}

@Controller("conversations")
export class ConversationsController {
  private readonly log: Logger;
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(LOGGER) logger: Logger,
  ) {
    this.log = logger.child("conversations");
  }

  /** 列出對話；?chartId= 只列那張命盤的。 */
  @Get()
  async list(@CurrentUser() user: UserRow, @Query() query: unknown): Promise<{ conversations: ReturnType<typeof view>[] }> {
    const { chartId } = parseInput(filterSchema, query);
    return { conversations: (await listConversations(this.db, user.id, chartId)).map(view) };
  }

  @Get(":id")
  async get(@CurrentUser() user: UserRow, @Param("id") rawId: string): Promise<{ conversation: ReturnType<typeof view> & { messages: unknown[]; pendingInterrupts: unknown[]; activities: ActivityView[] } }> {
    const conv = await getConversation(this.db, user.id, parseInput(idParam, rawId, "id"));
    if (!conv) throw notFound("這個對話");
    return { conversation: { ...view(conv), messages: conv.messages, pendingInterrupts: publicInterrupts(conv.pendingInterrupts),
        // 依送出順序；前端用 toolUseId 對回對話裡的 tool_use 位置，messageId 與即時串流的 ACTIVITY_SNAPSHOT 相同
        activities: conv.activities.map((a) => ({ toolUseId: a.toolUseId, messageId: activityMessageId(a.toolUseId), activityType: a.activityType, content: a.content })),
      },
    };
  }

  @Delete(":id")
  @HttpCode(204)
  async remove(@CurrentUser() user: UserRow, @Param("id") rawId: string): Promise<void> {
    const id = parseInput(idParam, rawId, "id");
    if (!(await deleteConversation(this.db, user.id, id))) throw notFound("這個對話");
    this.log.info("刪除對話", { userId: user.id, conversationId: id });
  }

  /** 清空對話（命盤保留）；?chartId= 只清那張命盤的。 */
  @Delete()
  async clear(@CurrentUser() user: UserRow, @Query() query: unknown): Promise<{ deleted: number }> {
    const { chartId } = parseInput(filterSchema, query);
    const deleted = await deleteAllConversations(this.db, user.id, chartId);
    this.log.info("清空對話", { userId: user.id, deleted, byChart: chartId !== undefined });
    return { deleted };
  }
}
