-- AG-UI 端點（P3-3）：對話對應到 AG-UI 的 thread，並保存迴圈跨輪需要的狀態。
--
-- 對話紀錄以後端為準（AGENTS.md「AG-UI」）：前端送來的 messages 只取新的 user 訊息（以 id 去重），
-- 所以後端要記得「哪些 user 訊息 id 已經收過」；反問沒被回答前要原樣保存中斷與同一則訊息裡已答完的工具結果。
-- 這三欄都屬於對話本身（一對一），所以加在 conversations 上，不另開表。

ALTER TABLE conversations
  ADD COLUMN agui_thread_id text CHECK (agui_thread_id IS NULL OR char_length(agui_thread_id) BETWEEN 1 AND 200),
  ADD COLUMN seen_user_message_ids jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(seen_user_message_ids) = 'array'),
  ADD COLUMN pending_interrupts jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(pending_interrupts) = 'array'),
  ADD COLUMN held_results jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(held_results) = 'array');

-- thread id 由前端產生；唯一性落在「同一個使用者」之內，別人的 thread id 跟你的不會互撞，也就查不出別人有沒有這個 id
CREATE UNIQUE INDEX conversations_user_thread_unique ON conversations (user_id, agui_thread_id) WHERE agui_thread_id IS NOT NULL;

COMMENT ON COLUMN conversations.agui_thread_id IS 'AG-UI RunAgentInput.threadId（前端產生）。NULL＝不是經由 AG-UI 端點建立的對話';
COMMENT ON COLUMN conversations.seen_user_message_ids IS '已採用的 AG-UI user 訊息 id（字串陣列）。前端每一輪會把整段歷史送回來，靠這份去重';
COMMENT ON COLUMN conversations.pending_interrupts IS '還沒被回答的反問（@ziwei/agent 的 PendingInterrupt 陣列）。沒被回答前每一輪都原樣再送一次';
COMMENT ON COLUMN conversations.held_results IS '與待答反問同一則 assistant 訊息裡、後端已答完的 tool_result（Claude 格式）；反問答完時一起送回';
