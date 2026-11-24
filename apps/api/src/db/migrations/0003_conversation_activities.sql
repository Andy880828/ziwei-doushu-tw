-- 對話的 activity（P6-W6）：小結卡這類「只給畫面」的結構化內容（AG-UI 的 ACTIVITY_SNAPSHOT，內容是 A2UI v1.0 的操作）。
--
-- 它不進對話紀錄（送給 Claude 的是文字與 tool_result），所以另存一列；重整頁面後由對話 API 一併回傳，前端靠 tool_use id 放回對應位置。
-- content 在寫入前已由 @ziwei/contracts 的 summaryCardOperationsSchema 驗過，並且帶著當時的 asOf：
-- 跨日重整後，前端用同一個 asOf 取出處，查到的才是當時那份讀本。
-- 屬於對話本身，隨對話與帳號一起刪除（複合外鍵 cascade，同 conversation_messages）。

CREATE TABLE conversation_activities (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  conversation_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  tool_use_id text NOT NULL CHECK (char_length(tool_use_id) BETWEEN 1 AND 200),
  activity_type text NOT NULL CHECK (char_length(activity_type) BETWEEN 1 AND 100),
  content jsonb NOT NULL CHECK (jsonb_typeof(content) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT conversation_activities_conversation_fk FOREIGN KEY (conversation_id, user_id)
    REFERENCES conversations (id, user_id) ON DELETE CASCADE,
  -- 同一次工具呼叫只有一塊 activity；重送同一輪不會重複
  CONSTRAINT conversation_activities_tool_use_unique UNIQUE (conversation_id, tool_use_id)
);
COMMENT ON TABLE conversation_activities IS '對話的 activity（小結卡等只給畫面的內容）。不進送給 Claude 的紀錄；依 id 排序即送出順序';
COMMENT ON COLUMN conversation_activities.tool_use_id IS '產生它的那次工具呼叫的 tool_use id；前端用它對回對話裡的位置，AG-UI 的 messageId 是 act_<tool_use_id>';
COMMENT ON COLUMN conversation_activities.content IS 'ACTIVITY_SNAPSHOT 的 content，原樣（A2UI v1.0 操作，含 asOf）';
