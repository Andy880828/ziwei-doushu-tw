-- 命盤總覽的白話（P7-W7a）：每張盤、每段一列，存模型交出、已驗過的參數（@ziwei/contracts 的 overviewSectionInputSchema），不存 A2UI。
-- 讀取時才和骨架事實一起組成 A2UI 操作，並重驗引文（apps/api/src/overview/）。
--
-- 段落只會是 OVERVIEW_GENERATED_SECTIONS（流年段不呼叫 LLM、沒有列）。允許值不在這裡另列一份：寫入前由程式驗證。
-- 狀態只存兩種：ready（有參數）與 failed（沒有參數、有 error_code）。stale 不存：它是讀取時拿「生成當時的條件」
-- （lunar_year、ni_layer）與現在比出來的，條件一變就自動成立，不需要排程去改列。
-- 屬於命盤，也屬於使用者：複合外鍵 cascade（刪命盤連帶刪除），user_id 直接指向 users（刪帳號連帶刪除，見 0001 的 schema 稽核）。

CREATE TABLE chart_overview_sections (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  chart_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  section_id text NOT NULL CHECK (char_length(section_id) BETWEEN 1 AND 40),
  status text NOT NULL CHECK (status IN ('ready', 'failed')),
  params jsonb CHECK (params IS NULL OR jsonb_typeof(params) = 'object'),
  error_code text CHECK (error_code IS NULL OR char_length(error_code) BETWEEN 1 AND 80),
  as_of date NOT NULL,
  lunar_year integer NOT NULL,
  ni_layer boolean NOT NULL,
  graph_digest text NOT NULL CHECK (char_length(graph_digest) BETWEEN 1 AND 128),
  prompt_version text NOT NULL CHECK (char_length(prompt_version) BETWEEN 1 AND 40),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chart_overview_sections_chart_fk FOREIGN KEY (chart_id, user_id) REFERENCES charts (id, user_id) ON DELETE CASCADE,
  CONSTRAINT chart_overview_sections_unique UNIQUE (chart_id, section_id),
  CONSTRAINT chart_overview_sections_status_fields CHECK (
    (status = 'ready' AND params IS NOT NULL AND error_code IS NULL) OR (status = 'failed' AND params IS NULL AND error_code IS NOT NULL)
  )
);
CREATE INDEX chart_overview_sections_user_id_idx ON chart_overview_sections (user_id);
COMMENT ON TABLE chart_overview_sections IS '命盤總覽每段的白話（模型參數，已驗過）。該盤有任何一列（含 failed）就不再自動生成；刪掉全部列才會再自動生成';
COMMENT ON COLUMN chart_overview_sections.params IS 'overviewSectionInputSchema 驗過的參數（prose、keywords、points、quotes 單元鍵）。不存 A2UI：讀取時才組';
COMMENT ON COLUMN chart_overview_sections.error_code IS '失敗分類（例：llm_rate-limited、quote_not_in_reading、invalid_output、no_reading）。只放分類，不放閘道原始訊息';
COMMENT ON COLUMN chart_overview_sections.as_of IS '生成當時的台灣日期（讀本依它查）';
COMMENT ON COLUMN chart_overview_sections.lunar_year IS '生成當時的農曆年；與今天的農曆年不同 → 讀取時標 stale';
COMMENT ON COLUMN chart_overview_sections.ni_layer IS '生成當時的倪師層；當時開、現在關 → 讀取時標 stale';
COMMENT ON COLUMN chart_overview_sections.graph_digest IS '生成當時的圖譜檔本體摘要（header.bodySha256），追查用';
COMMENT ON COLUMN chart_overview_sections.prompt_version IS '生成當時的提示詞版本（apps/api/src/overview/prompt.ts 的 OVERVIEW_PROMPT_VERSION），追查用';
