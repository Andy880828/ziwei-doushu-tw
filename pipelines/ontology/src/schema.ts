// 兩種形狀的 DDL 與 COMMENT。DDL 全部冪等（IF NOT EXISTS），每次 load 開頭都跑一次。
import type pg from "pg";
import type { Schemas } from "./db.ts";
import type { Manifest } from "./manifest.ts";

/** v4 斷語的授權。MANIFEST 的 license 欄寫的是 "CC BY 4.0 (see DATASET-LICENSE)"。 */
export const V4_LICENSE_SPDX = "CC-BY-4.0";

export function assertV4License(m: Manifest): void {
  if (!m.license.startsWith("CC BY 4.0")) {
    throw new Error(`MANIFEST 的授權不是預期的 CC BY 4.0：${m.license}；授權變了要先人工確認再入庫`);
  }
}

function lit(s: string): string {
  return `'${s.replaceAll("'", "''")}'`;
}

function sourceLabel(m: Manifest): string {
  return `來源：${m.dataset}，releaseTag ${m.releaseTag}；授權 ${m.license}（SPDX ${V4_LICENSE_SPDX}），對外頁面必須標註來源。`;
}

/** `sources` 表：兩個 schema 各一張，資料列帶 source_id 指向它。 */
function sourcesDdl(schema: string, m: Manifest): string {
  return `
CREATE TABLE IF NOT EXISTS ${schema}.sources (
  id smallint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  dataset text NOT NULL,
  release_tag text NOT NULL,
  license text NOT NULL,
  license_spdx text NOT NULL,
  UNIQUE (dataset, release_tag)
);
COMMENT ON TABLE ${schema}.sources IS ${lit("資料來源與授權。每一列資料以 source_id 指向這裡；值取自 data/raw/v4/MANIFEST.json 的 dataset、releaseTag、license。")};
INSERT INTO ${schema}.sources (dataset, release_tag, license, license_spdx)
VALUES (${lit(m.dataset)}, ${lit(m.releaseTag)}, ${lit(m.license)}, ${lit(V4_LICENSE_SPDX)})
ON CONFLICT (dataset, release_tag) DO NOTHING;`;
}

function statusDdl(schema: string, shape: string): string {
  return `
CREATE TABLE IF NOT EXISTS ${schema}.load_status (
  y smallint PRIMARY KEY,
  shape text NOT NULL CHECK (shape = ${lit(shape)}),
  charts integer NOT NULL,
  readings integer NOT NULL,
  raw_bytes bigint NOT NULL,
  zst_sha256 text NOT NULL,
  t_utf16_mismatch integer NOT NULL,
  seconds real NOT NULL,
  loaded_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE ${schema}.load_status IS ${lit(`${shape} 形狀的逐年載入狀態。一年一個 transaction，這一列與該年資料同時 commit；有列就代表該年完整入庫，重跑會跳過。charts、raw_bytes、zst_sha256 已與 MANIFEST 斷言相等。`)};
COMMENT ON COLUMN ${schema}.load_status.t_utf16_mismatch IS ${lit("該年 t[主題] 不等於原文 UTF-16 單元數的讀本數。")};`;
}

function chartColumnsComments(schema: string, table: string): string {
  const c = (col: string, text: string): string => `COMMENT ON COLUMN ${schema}.${table}.${col} IS ${lit(text)};`;
  return [
    c("k", "盤的鍵：YYYY-MM-DD-時辰-性別，例 1990-01-01-0-male。"),
    c("y", "國曆出生年。"),
    c("m", "國曆出生月。"),
    c("d", "國曆出生日。"),
    c("h", "時辰序 0–11（子=0 … 亥=11）。"),
    c("g", "性別 male／female。"),
    c("ms", "命宮主星，資料集原樣的簡體字串；資料集為 null 時存 NULL（原樣，不推斷意義）。"),
    c("t", "資料集原樣的 t：每個主題一個數字。實測等於該主題原文的 UTF-16 單元數（JS string.length），不是字元數也不是位元組數。"),
    c("source_id", "指向 sources，帶來源與授權。"),
  ].join("\n");
}

const CHART_COLUMNS = `
  k text COLLATE "C" PRIMARY KEY,
  y smallint NOT NULL,
  m smallint NOT NULL,
  d smallint NOT NULL,
  h smallint NOT NULL CHECK (h BETWEEN 0 AND 11),
  g text NOT NULL CHECK (g IN ('male', 'female')),
  ms text,
  t jsonb NOT NULL`;

export function rawDdl(s: Schemas, m: Manifest): string {
  const raw = s.raw;
  const topicCols = m.topics.map((t) => `  ${t} text COMPRESSION lz4 NOT NULL`).join(",\n");
  return `
CREATE SCHEMA IF NOT EXISTS ${raw};
COMMENT ON SCHEMA ${raw} IS ${lit(`v4 資料集的原樣形狀：一盤一列，13 個主題的原文各一欄，逐字不動（簡體）。${sourceLabel(m)}`)};
${sourcesDdl(raw, m)}
CREATE TABLE IF NOT EXISTS ${raw}.charts (${CHART_COLUMNS},
  source_id smallint NOT NULL REFERENCES ${raw}.sources (id),
${topicCols}
);
CREATE INDEX IF NOT EXISTS charts_y_brin ON ${raw}.charts USING brin (y);
COMMENT ON TABLE ${raw}.charts IS ${lit(`一盤一列。主題欄的欄名就是 MANIFEST topics 的 id，內容是該主題的簡體 Markdown 原文，以 lz4 壓縮。${sourceLabel(m)}`)};
${chartColumnsComments(raw, "charts")}
${m.topics.map((t) => `COMMENT ON COLUMN ${raw}.charts.${t} IS ${lit(`主題 ${t} 的原文（簡體 Markdown，逐字原樣）。授權 CC BY 4.0。`)};`).join("\n")}
${statusDdl(raw, "raw")}`;
}

export function normDdl(s: Schemas, m: Manifest): string {
  const n = s.norm;
  return `
CREATE SCHEMA IF NOT EXISTS ${n};
COMMENT ON SCHEMA ${n} IS ${lit(`v4 資料集的正規化形狀：去重後的行表＋每個讀本（盤×主題）依序排列的行 id。以 "\\n" 接回行就逐字還原原文。${sourceLabel(m)}`)};
${sourcesDdl(n, m)}
CREATE TABLE IF NOT EXISTS ${n}.lines (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  text text NOT NULL,
  sha256 bytea NOT NULL UNIQUE,
  source_id smallint NOT NULL REFERENCES ${n}.sources (id),
  first_y smallint,
  first_k text COLLATE "C",
  first_topic text,
  first_heading text,
  occurrences bigint
);
COMMENT ON TABLE ${n}.lines IS ${lit(`不重複的行。切行只認 "\\n"，不 trim、保留空字串與 "\\r"，所以這裡的「行」比普查（strip 後丟空行）多：空字串、只差首尾空白的變體各自一列。id 有空號（並行入庫時 ON CONFLICT 會消耗序號），不代表任何順序。${sourceLabel(m)}`)};
COMMENT ON COLUMN ${n}.lines.text IS ${lit("行的原文（簡體），逐字原樣，不含 \\n。")};
COMMENT ON COLUMN ${n}.lines.sha256 IS ${lit("text 的 UTF-8 位元組 SHA-256。入庫時同雜湊不同文字會讓該年失敗（碰撞偵測），不會合併。")};
COMMENT ON COLUMN ${n}.lines.source_id IS ${lit("指向 sources，帶來源與授權。")};
COMMENT ON COLUMN ${n}.lines.first_y IS ${lit("首見年份。「首見」的順序：年份 → 年份檔內的盤序 → MANIFEST topics 順序 → 行序。")};
COMMENT ON COLUMN ${n}.lines.first_k IS ${lit("首見的盤 k。")};
COMMENT ON COLUMN ${n}.lines.first_topic IS ${lit("首見的主題 id（MANIFEST topics）。")};
COMMENT ON COLUMN ${n}.lines.first_heading IS ${lit("首見時所在的標題：同一讀本中，這一行（含）之前最近一個 strip 後符合 ^\\*\\*【.+】\\*\\*$ 的行（strip 後的文字），與 census.py 相同。NULL 代表前面沒有標題（普查記為「(無標題)」）。")};
COMMENT ON COLUMN ${n}.lines.occurrences IS ${lit("全量出現次數（含同一讀本內重複）。由 finalize 從 line_year 加總；NULL 代表尚未 finalize。")};

CREATE TABLE IF NOT EXISTS ${n}.charts (${CHART_COLUMNS},
  source_id smallint NOT NULL REFERENCES ${n}.sources (id)
);
CREATE INDEX IF NOT EXISTS charts_y_brin ON ${n}.charts USING brin (y);
COMMENT ON TABLE ${n}.charts IS ${lit(`一盤一列，只有命盤條件與 t，沒有原文。${sourceLabel(m)}`)};
${chartColumnsComments(n, "charts")}

CREATE TABLE IF NOT EXISTS ${n}.readings (
  k text COLLATE "C" NOT NULL,
  y smallint NOT NULL,
  topic text NOT NULL,
  line_ids integer[] NOT NULL,
  sha256 bytea NOT NULL,
  PRIMARY KEY (k, topic)
);
CREATE INDEX IF NOT EXISTS readings_y_brin ON ${n}.readings USING brin (y);
COMMENT ON TABLE ${n}.readings IS ${lit(`讀本：盤 × 主題一列。原文 = array_to_string 依序取 lines.text、以 "\\n" 接起來。不採「盤×主題×序號一列」：那會是數億列、每列 tuple header 就 24 位元組以上；陣列一列約 8.8 百萬列。授權與來源同 charts。`)};
COMMENT ON COLUMN ${n}.readings.k IS ${lit("盤的鍵，對應 charts.k。")};
COMMENT ON COLUMN ${n}.readings.y IS ${lit("出生年（冗餘自 charts，供逐年處理）。")};
COMMENT ON COLUMN ${n}.readings.topic IS ${lit("主題 id（MANIFEST topics）。")};
COMMENT ON COLUMN ${n}.readings.line_ids IS ${lit("依序排列的 lines.id；空字串行（段落間的空行）也在內。")};
COMMENT ON COLUMN ${n}.readings.sha256 IS ${lit("入庫時對原文（UTF-8）算的 SHA-256，供驗證重組結果與原樣形狀。")};

CREATE TABLE IF NOT EXISTS ${n}.line_year (
  line_id integer NOT NULL,
  y smallint NOT NULL,
  n integer NOT NULL,
  first_k text COLLATE "C" NOT NULL,
  first_topic text NOT NULL,
  first_heading text,
  PRIMARY KEY (line_id, y)
);
COMMENT ON TABLE ${n}.line_year IS ${lit("每行在每個年份的出現次數與該年首見位置。與該年資料同一個 transaction 寫入；finalize 由此算出 lines 的 occurrences 與首見欄位，結果與並行順序無關。")};
${statusDdl(n, "norm")}`;
}

export async function ensureSchemas(client: pg.Client, s: Schemas, m: Manifest, shapes: readonly Shape[]): Promise<void> {
  assertV4License(m);
  if (shapes.includes("raw")) await client.query(rawDdl(s, m));
  if (shapes.includes("norm")) await client.query(normDdl(s, m));
}

export type Shape = "raw" | "norm";
export const SHAPES: readonly Shape[] = ["raw", "norm"];

export async function sourceId(client: pg.Client, schema: string, m: Manifest): Promise<number> {
  const r = await client.query<{ id: number }>(
    `SELECT id FROM ${schema}.sources WHERE dataset = $1 AND release_tag = $2`,
    [m.dataset, m.releaseTag],
  );
  const id = r.rows[0]?.id;
  if (id === undefined) throw new Error(`${schema}.sources 找不到 ${m.releaseTag}`);
  return id;
}
