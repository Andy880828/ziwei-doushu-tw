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

const SUMMARY = `c.id, c.chart_id AS "chartId", c.title, c.created_at AS "createdAt", c.updated_at AS "updatedAt",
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

export async function getConversation(db: Queryable, userId: string, id: string): Promise<(ConversationSummary & { messages: StoredMessage[] }) | null> {
  const { rows } = await db.query<ConversationSummary>(`SELECT ${SUMMARY} FROM conversations c WHERE c.user_id = $1 AND c.id = $2`, [userId, id]);
  const conv = rows[0];
  if (!conv) return null;
  const msgs = await db.query<{ message: StoredMessage }>(`SELECT message FROM conversation_messages WHERE conversation_id = $1 AND user_id = $2 ORDER BY seq`, [id, userId]);
  return { ...conv, messages: msgs.rows.map((r) => r.message) };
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
