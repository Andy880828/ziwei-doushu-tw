-- 產品資料庫的初始 schema：帳號、session、AI 額度帳本、命盤輸入、對話紀錄。
--
-- 刪除帳號的唯一機制是外鍵的 ON DELETE CASCADE：每一張存放使用者資料的表都有 user_id，
-- 直接指向 users(id) 並設 ON DELETE CASCADE（不只靠經由命盤的間接連帶）。
-- 程式端刪帳號只下一句 DELETE FROM users。apps/api/test/api.test.ts 的 schema 稽核會逐表檢查這件事，
-- 新增表時沒照做會紅。

-- ─── 帳號 ───
CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  username text NOT NULL,
  username_key text NOT NULL,
  password_hash text NOT NULL,
  role text NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  ai_approved_at timestamptz,
  ai_approved_by uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT users_username_key_unique UNIQUE (username_key),
  CONSTRAINT users_approval_consistent CHECK (ai_approved_at IS NOT NULL OR ai_approved_by IS NULL)
);
COMMENT ON TABLE users IS '帳號。使用者名稱＋密碼，不收 email，沒有自助重設密碼（由管理員重設）。';
COMMENT ON COLUMN users.username IS '使用者輸入的原樣（顯示用）。規則見 apps/api/src/auth/usernames.ts';
COMMENT ON COLUMN users.username_key IS '比對用：username 轉小寫。大小寫不同視為同一個名稱，唯一性落在這一欄';
COMMENT ON COLUMN users.password_hash IS 'argon2id 的 PHC 字串（含參數與 salt）。不用 bcrypt：它會把超過 72 bytes 的部分無聲截斷';
COMMENT ON COLUMN users.ai_approved_at IS '管理員核可使用 AI 的時間；NULL＝未核可。未核可時不論帳本餘額多少都不能呼叫 AI';
COMMENT ON COLUMN users.ai_approved_by IS '核可的管理員；該管理員帳號被刪除時設為 NULL';

-- ─── session ───
CREATE TABLE sessions (
  token_hash bytea PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sessions_token_hash_len CHECK (octet_length(token_hash) = 32)
);
CREATE INDEX sessions_user_id_idx ON sessions (user_id);
COMMENT ON TABLE sessions IS 'httpOnly cookie 的 session。只存 token 的 SHA-256，不存 token 本身：資料庫外洩時拿不到可用的 cookie';

-- ─── AI 額度帳本 ───
CREATE TABLE ai_quota_ledger (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('grant', 'usage')),
  amount_usd numeric(16, 10) NOT NULL,
  granted_by uuid REFERENCES users (id) ON DELETE SET NULL,
  litellm_call_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ai_quota_ledger_sign CHECK ((kind = 'grant' AND amount_usd > 0) OR (kind = 'usage' AND amount_usd < 0)),
  CONSTRAINT ai_quota_ledger_kind_fields CHECK (
    (kind = 'grant' AND litellm_call_id IS NULL) OR (kind = 'usage' AND granted_by IS NULL AND litellm_call_id IS NOT NULL)
  )
);
CREATE INDEX ai_quota_ledger_user_id_idx ON ai_quota_ledger (user_id);
CREATE UNIQUE INDEX ai_quota_ledger_call_id_unique ON ai_quota_ledger (litellm_call_id) WHERE litellm_call_id IS NOT NULL;
COMMENT ON TABLE ai_quota_ledger IS 'AI 額度帳本，只能新增：發放（grant）與扣用（usage）都是一筆新列，餘額＝SUM(amount_usd)。'
  '不可 UPDATE（唯一例外：發放者帳號被刪時 granted_by 設為 NULL），不可單獨 DELETE（只有刪除帳號時連帶刪除）';
COMMENT ON COLUMN ai_quota_ledger.amount_usd IS '單位：美元。對齊 LiteLLM 回報的花費（非串流是 x-litellm-response-cost 標頭；串流要由 usage 自己換算）。發放為正、扣用為負';
COMMENT ON COLUMN ai_quota_ledger.litellm_call_id IS '扣用對應的 x-litellm-call-id；唯一，同一次呼叫不會被扣兩次';

CREATE FUNCTION ai_quota_ledger_append_only() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    -- 唯一允許的修改：granted_by 指向的管理員帳號被刪除，外鍵 ON DELETE SET NULL 把它設成 NULL
    IF NEW.granted_by IS NULL AND OLD.granted_by IS NOT NULL
       AND (NEW.id, NEW.user_id, NEW.kind, NEW.amount_usd, NEW.litellm_call_id, NEW.created_at)
           IS NOT DISTINCT FROM (OLD.id, OLD.user_id, OLD.kind, OLD.amount_usd, OLD.litellm_call_id, OLD.created_at) THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'ai_quota_ledger 只能新增，不能修改（id=%）', OLD.id USING ERRCODE = 'ZQ001';
  END IF;
  -- DELETE：只有帳號本身已被刪除（外鍵連帶）時才允許
  IF EXISTS (SELECT 1 FROM users WHERE id = OLD.user_id) THEN
    RAISE EXCEPTION 'ai_quota_ledger 不能單獨刪除，只會隨帳號刪除（id=%）', OLD.id USING ERRCODE = 'ZQ001';
  END IF;
  RETURN OLD;
END;
$$;
CREATE TRIGGER ai_quota_ledger_append_only BEFORE UPDATE OR DELETE ON ai_quota_ledger
  FOR EACH ROW EXECUTE FUNCTION ai_quota_ledger_append_only();
CREATE FUNCTION ai_quota_ledger_no_truncate() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'ai_quota_ledger 不能 TRUNCATE' USING ERRCODE = 'ZQ001';
END;
$$;
CREATE TRIGGER ai_quota_ledger_no_truncate BEFORE TRUNCATE ON ai_quota_ledger
  FOR EACH STATEMENT EXECUTE FUNCTION ai_quota_ledger_no_truncate();

-- ─── 命盤（只存出生輸入，需要時重算）───
CREATE TABLE charts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
  profile text NOT NULL CHECK (profile IN ('upstream', 'taiwan')),
  birth_input jsonb NOT NULL CHECK (jsonb_typeof(birth_input) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT charts_id_user_unique UNIQUE (id, user_id)
);
CREATE INDEX charts_user_id_idx ON charts (user_id, created_at DESC);
COMMENT ON TABLE charts IS '使用者保存的命盤。只存 chartFromBirth 的輸入（個資），不存排好的盤：盤由引擎重算，引擎修正後自動跟上';
COMMENT ON COLUMN charts.profile IS '排盤設定組 id（@ziwei/domain 的 CHART_PROFILES）';
COMMENT ON COLUMN charts.birth_input IS '@ziwei/engine 的 BirthInput，原樣。寫入前已經用 chartFromBirth 驗過排得出盤';

-- ─── 對話 ───
CREATE TABLE conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  chart_id uuid NOT NULL,
  title text CHECK (title IS NULL OR char_length(title) BETWEEN 1 AND 120),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT conversations_chart_fk FOREIGN KEY (chart_id, user_id) REFERENCES charts (id, user_id) ON DELETE CASCADE,
  CONSTRAINT conversations_id_user_unique UNIQUE (id, user_id)
);
CREATE INDEX conversations_user_id_idx ON conversations (user_id, updated_at DESC);
CREATE INDEX conversations_chart_id_idx ON conversations (chart_id);
COMMENT ON TABLE conversations IS '對話。屬於一張命盤，也屬於一個使用者；複合外鍵保證命盤與對話是同一個使用者的';

CREATE TABLE conversation_messages (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  conversation_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  seq integer NOT NULL CHECK (seq >= 0),
  message jsonb NOT NULL CHECK (jsonb_typeof(message) = 'object' AND message ->> 'role' IN ('user', 'assistant')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT conversation_messages_conversation_fk FOREIGN KEY (conversation_id, user_id)
    REFERENCES conversations (id, user_id) ON DELETE CASCADE,
  CONSTRAINT conversation_messages_seq_unique UNIQUE (conversation_id, seq)
);
COMMENT ON TABLE conversation_messages IS '對話紀錄，以後端為準。message 是 Claude 原生格式的一則訊息（{role, content}），含 thinking 區塊，原樣保存。'
  '注意 jsonb 不保留物件鍵的順序與空白，也不接受字串裡的 \u0000';
COMMENT ON COLUMN conversation_messages.seq IS '同一對話內從 0 起算的順序；送回 Claude 時照 seq 排';
