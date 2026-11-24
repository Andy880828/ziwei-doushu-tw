// 對話的儲存層。訊息是 Claude 原生格式（MessageParam：{role, content}，content 含 thinking 區塊），原樣以 jsonb 保存。
// 寫入（createConversation、appendMessages）給 P3-3 的 AG-UI 端點用；這一包的 HTTP API 只開放列出、讀取、刪除。
import type { Queryable } from "../db/pool.ts";
import type { MessageRole } from "../accounts/values.ts";

/** Claude 原生格式的一則訊息。content 不在這裡解讀，原樣存取。 */
export interface StoredMessage {
  role: MessageRole;
  content: unknown;
}

export interface ConversationSummary {
  id: string;
  chartId: string;
  /** AG-UI 的 threadId（前端續聊時要用同一個）；不是經由 AG-UI 端點建立的對話是 null */
  threadId: string | null;
  title: string | null;
  messageCount: number;
  createdAt: Date;
  updatedAt: Date;
}

export type CreateConversationResult = { kind: "created"; id: string } | { kind: "chart-not-found" };

/** 在自己的命盤底下開一個對話；命盤不存在或不是這個使用者的，回 chart-not-found。 */
export async function createConversation(db: Queryable, userId: string, chartId: string, title: string | null): Promise<CreateConversationResult> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO conversations (user_id, chart_id, title)
     SELECT $1, c.id, $3 FROM charts c WHERE c.id = $2 AND c.user_id = $1
     RETURNING id`,
    [userId, chartId, title],
  );
  return rows[0] ? { kind: "created", id: rows[0].id } : { kind: "chart-not-found" };
}

/**
 * 依序附加訊息，seq 接在現有最後一則之後。回傳寫入的第一個 seq；對話不存在或不是這個使用者的回 null。
 * 呼叫端要自己放在交易裡並鎖住對話（SELECT … FOR UPDATE），避免兩個請求同時附加；這裡用 seq 唯一約束兜底。
 */
export async function appendMessages(db: Queryable, userId: string, conversationId: string, messages: readonly StoredMessage[]): Promise<number | null> {
  const owner = await db.query<{ next: number }>(
    `SELECT COALESCE((SELECT MAX(seq) + 1 FROM conversation_messages WHERE conversation_id = c.id), 0) AS next
       FROM conversations c WHERE c.id = $2 AND c.user_id = $1`,
    [userId, conversationId],
  );
  const start = owner.rows[0]?.next;
  if (start === undefined) return null;
  if (messages.length === 0) return start;
  await db.query(
    `INSERT INTO conversation_messages (conversation_id, user_id, seq, message)
     SELECT $2, $1, $3 + (m.ord - 1), m.msg FROM jsonb_array_elements($4::jsonb) WITH ORDINALITY AS m(msg, ord)`,
    [userId, conversationId, start, JSON.stringify(messages)],
  );
  await db.query(`UPDATE conversations SET updated_at = now() WHERE id = $1`, [conversationId]);
  return start;
}

// ── AG-UI thread（P3-3）──
// 一個 AG-UI thread＝一個對話。thread id 由前端產生，唯一性在同一個使用者之內（見 migration 0002）。

/** 迴圈跨輪需要的對話狀態。pendingInterrupts／heldResults 的內容是 @ziwei/agent 的型別，這一層不解讀，原樣存取。 */
export interface ThreadRecord {
  conversationId: string;
  chartId: string;
  transcript: StoredMessage[];
  seenUserMessageIds: string[];
  pendingInterrupts: unknown[];
  heldResults: unknown[];
}

async function loadThread(db: Queryable, userId: string, where: { threadId: string } | { conversationId: string }): Promise<ThreadRecord | null> {
  const byThread = "threadId" in where;
  const { rows } = await db.query<{ id: string; chartId: string; seen: string[]; pending: unknown[]; held: unknown[] }>(
    `SELECT c.id, c.chart_id AS "chartId", c.seen_user_message_ids AS seen, c.pending_interrupts AS pending, c.held_results AS held
       FROM conversations c WHERE c.user_id = $1 AND ${byThread ? "c.agui_thread_id" : "c.id"} = $2`,
    [userId, byThread ? where.threadId : where.conversationId],
  );
  const c = rows[0];
  if (!c) return null;
  const msgs = await db.query<{ message: StoredMessage }>(`SELECT message FROM conversation_messages WHERE conversation_id = $1 AND user_id = $2 ORDER BY seq`, [c.id, userId]);
  return { conversationId: c.id, chartId: c.chartId, transcript: msgs.rows.map((r) => r.message), seenUserMessageIds: c.seen, pendingInterrupts: c.pending, heldResults: c.held };
}

/** 找這個使用者的 thread；沒有（包括「是別人的」）回 null。 */
export function findThread(db: Queryable, userId: string, threadId: string): Promise<ThreadRecord | null> {
  return loadThread(db, userId, { threadId });
}

export type OpenThreadResult = { kind: "opened"; thread: ThreadRecord } | { kind: "chart-not-found" };

/**
 * 在自己的命盤底下開一個 thread。命盤不存在或不是這個使用者的回 chart-not-found。
 * 同一個 thread id 已經存在（兩個請求同時開）時不重建，直接回傳已存在的那一個。
 */
export async function openThread(db: Queryable, userId: string, chartId: string, threadId: string): Promise<OpenThreadResult> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO conversations (user_id, chart_id, agui_thread_id)
     SELECT $1, c.id, $3 FROM charts c WHERE c.id = $2 AND c.user_id = $1
     ON CONFLICT (user_id, agui_thread_id) WHERE agui_thread_id IS NOT NULL DO NOTHING
     RETURNING id`,
    [userId, chartId, threadId],
  );
  const thread = await findThread(db, userId, threadId);
  if (thread) return { kind: "opened", thread };
  if (!rows[0]) return { kind: "chart-not-found" };
  throw new Error(`thread 剛建立就查不到：conversation ${rows[0].id}`);
}

/**
 * 一輪結束後寫回：依序附加訊息、合併已採用的 user 訊息 id、取代待答反問與暫存結果。
 * 在交易內先鎖住對話（FOR UPDATE），同一個對話同時只有一個寫入者。對話已被刪除（使用者在這一輪進行中刪了它）回 false。
 */
export async function saveThreadRun(
  tx: Queryable,
  userId: string,
  conversationId: string,
  run: {
    append: readonly StoredMessage[];
    newUserMessageIds: readonly string[];
    pendingInterrupts: readonly unknown[];
    heldResults: readonly unknown[];
    /** 這一輪送出的 activity；與訊息同一個交易寫入，重整後才還原得出來 */
    activities: readonly StoredActivity[];
  },
): Promise<boolean> {
  const locked = await tx.query<{ seen: string[] }>(`SELECT seen_user_message_ids AS seen FROM conversations WHERE id = $1 AND user_id = $2 FOR UPDATE`, [conversationId, userId]);
  const row = locked.rows[0];
  if (!row) return false;
  if ((await appendMessages(tx, userId, conversationId, run.append)) === null) return false;
  const seen = [...new Set([...row.seen, ...run.newUserMessageIds])];
  await tx.query(
    `UPDATE conversations SET seen_user_message_ids = $3::jsonb, pending_interrupts = $4::jsonb, held_results = $5::jsonb, updated_at = now()
      WHERE id = $1 AND user_id = $2`,
    [conversationId, userId, JSON.stringify(seen), JSON.stringify(run.pendingInterrupts), JSON.stringify(run.heldResults)],
  );
  if (run.activities.length > 0) {
    await tx.query(
      `INSERT INTO conversation_activities (conversation_id, user_id, tool_use_id, activity_type, content)
       SELECT $2, $1, a.tool_use_id, a.activity_type, a.content
         FROM jsonb_to_recordset($3::jsonb) AS a(tool_use_id text, activity_type text, content jsonb)`,
      [userId, conversationId, JSON.stringify(run.activities.map((a) => ({ tool_use_id: a.toolUseId, activity_type: a.activityType, content: a.content })))],
    );
  }
  return true;
}

/** 對話裡的一塊 activity（AG-UI ACTIVITY_SNAPSHOT 的內容） */
export interface StoredActivity {
  toolUseId: string;
  activityType: string;
  content: Record<string, unknown>;
}

/** 依送出順序讀回一個對話的 activity */
export async function listActivities(db: Queryable, userId: string, conversationId: string): Promise<StoredActivity[]> {
  const { rows } = await db.query<StoredActivity>(
    `SELECT tool_use_id AS "toolUseId", activity_type AS "activityType", content FROM conversation_activities
      WHERE conversation_id = $1 AND user_id = $2 ORDER BY id`,
    [conversationId, userId],
  );
  return rows;
}

const SUMMARY = `c.id,c.chart_id AS "chartId", c.agui_thread_id AS "threadId", c.title, c.created_at AS "createdAt", c.updated_at AS "updatedAt",
  (SELECT COUNT(*)::int FROM conversation_messages m WHERE m.conversation_id = c.id) AS "messageCount"`;

export async function listConversations(db: Queryable, userId: string, chartId?: string): Promise<ConversationSummary[]> {
  const { rows } = await db.query<ConversationSummary>(
    chartId === undefined
      ? `SELECT ${SUMMARY} FROM conversations c WHERE c.user_id = $1 ORDER BY c.updated_at DESC, c.id`
      : `SELECT ${SUMMARY} FROM conversations c WHERE c.user_id = $1 AND c.chart_id = $2 ORDER BY c.updated_at DESC, c.id`,
    chartId === undefined ? [userId] : [userId, chartId],
  );
  return rows;
}

/** 讀一個對話：摘要、原樣的訊息，以及還沒被回答的反問（@ziwei/agent 的 PendingInterrupt，這一層不解讀）。 */
export async function getConversation(
  db: Queryable,
  userId: string,
  id: string,
): Promise<(ConversationSummary & { messages: StoredMessage[]; pendingInterrupts: unknown[]; activities: StoredActivity[] }) | null> {
  const { rows } = await db.query<ConversationSummary & { pendingInterrupts: unknown[] }>(
    `SELECT ${SUMMARY}, c.pending_interrupts AS "pendingInterrupts" FROM conversations c WHERE c.user_id = $1 AND c.id = $2`,
    [userId, id],
  );
  const conv = rows[0];
  if (!conv) return null;
  const msgs = await db.query<{ message: StoredMessage }>(`SELECT message FROM conversation_messages WHERE conversation_id = $1 AND user_id = $2 ORDER BY seq`, [id, userId]);
  return { ...conv, messages: msgs.rows.map((r) => r.message), activities: await listActivities(db, userId, id) };
}

export async function deleteConversation(db: Queryable, userId: string, id: string): Promise<boolean> {
  const r = await db.query(`DELETE FROM conversations WHERE user_id = $1 AND id = $2`, [userId, id]);
  return r.rowCount === 1;
}

/** 清空對話（命盤保留）。給 chartId 只清那張命盤的對話。回傳刪了幾個對話。 */
export async function deleteAllConversations(db: Queryable, userId: string, chartId?: string): Promise<number> {
  const r =
    chartId === undefined
      ? await db.query(`DELETE FROM conversations WHERE user_id = $1`, [userId])
      : await db.query(`DELETE FROM conversations WHERE user_id = $1 AND chart_id = $2`, [userId, chartId]);
  return r.rowCount ?? 0;
}
