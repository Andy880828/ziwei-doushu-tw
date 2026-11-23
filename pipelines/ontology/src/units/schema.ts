// 實驗庫 schema `kg` 的 DDL 與 COMMENT（單元表）。`units build` 每次整個重建（DROP SCHEMA … CASCADE 後重建，同一個 transaction）。
import { LINE_KINDS, LINE_KIND_IDS, UNIT_CLASSES } from "./classify.ts";
import { NC_CLASSES } from "./nc.ts";
import { SLOT_KIND_IDS, SLOT_KINDS } from "./template.ts";

export const KG = "kg";

function lit(s: string): string {
  return `'${s.replaceAll("'", "''")}'`;
}

const inList = (xs: readonly string[]): string => xs.map(lit).join(", ");

export function kgDdl(norm: string): string {
  const k = KG;
  const c = (t: string, col: string, text: string): string => `COMMENT ON COLUMN ${k}.${t}.${col} IS ${lit(text)};`;
  const kindDoc = LINE_KIND_IDS.map((id) => `${id}＝${LINE_KINDS[id].label}`).join("；");
  const slotDoc = SLOT_KIND_IDS.map((id) => `{${id}}＝${SLOT_KINDS[id].label}`).join("、");
  return `
DROP SCHEMA IF EXISTS ${k} CASCADE;
CREATE SCHEMA ${k};
COMMENT ON SCHEMA ${k} IS ${lit(`知識圖譜的單元表（P2-3c）。由 \`pnpm --filter @ziwei/ontology-pipeline v4 units build\` 從 ${norm} 整個重建，不手改；驗證用 \`units verify\`。每一列都帶 license 與 source_id。`)};

CREATE TABLE ${k}.sources (
  id smallint PRIMARY KEY,
  dataset text NOT NULL,
  release_tag text NOT NULL,
  license text NOT NULL,
  license_spdx text NOT NULL CHECK (license_spdx <> ''),
  attribution text NOT NULL,
  v4_source_id smallint NOT NULL REFERENCES ${norm}.sources (id)
);
COMMENT ON TABLE ${k}.sources IS ${lit(`單元的來源與授權。目前只有 v4 資料集一筆，值複製自 ${norm}.sources（即 MANIFEST 的 dataset、releaseTag、license）；P2-4 匯入古籍、倪師原話時在這裡加列。`)};
${c("sources", "license_spdx", "SPDX 授權識別碼，例 CC-BY-4.0。執行期依它整層過濾。")}
${c("sources", "attribution", "對外頁面要顯示的來源標註文字（CC BY 4.0 要求標註）。")}
${c("sources", "v4_source_id", `對應的 ${norm}.sources.id。`)}

CREATE TABLE ${k}.nc_blocks (
  id text PRIMARY KEY,
  is_nc boolean NOT NULL,
  opener_pattern text NOT NULL,
  why text NOT NULL
);
COMMENT ON TABLE ${k}.nc_blocks IS ${lit("NC 區塊級歸屬的判定。內容來自程式碼 units/nc.ts 的 NC_BLOCKS（唯一決定點）；改判要改那裡再重建，不要直接改這張表。")};
${c("nc_blocks", "is_nc", "true：區塊內本身沒有倪師字樣的行，因歸屬而標 nc = pure。")}
${c("nc_blocks", "opener_pattern", "區塊開頭行的辨識式（正規式原文）。")}

CREATE TABLE ${k}.templates (
  id integer PRIMARY KEY,
  template_s text NOT NULL,
  template_t text NOT NULL,
  slot_kinds text[] NOT NULL,
  family text NOT NULL,
  klass text NOT NULL CHECK (klass IN (${inList(UNIT_CLASSES)}, 'mixed')),
  render_basis text,
  line_count integer NOT NULL,
  occurrences bigint NOT NULL,
  license text NOT NULL CHECK (license <> ''),
  source_id smallint NOT NULL REFERENCES ${k}.sources (id),
  UNIQUE (template_s)
);
COMMENT ON TABLE ${k}.templates IS ${lit(`樣板：行去掉頭尾空白後，把星、宮、五行局、亮度、四化、干支、數字、星名串列遮成槽位（${slotDoc}）。遮罩規則在 units/template.ts。id 依首見行（${norm}.lines.id 最小者）排序編號，重建結果不變。`)};
${c("templates", "template_s", "樣板的簡體原文（槽位寫成 {S} 等記號）。")}
${c("templates", "template_t", "樣板的繁體：template_s 經 @ziwei/zh 的 toTraditional（槽位記號是 ASCII，原樣通過）。")}
${c("templates", "slot_kinds", "槽位種類，依出現順序。")}
${c("templates", "family", "家族鍵：把「星＋四化＋亮度」串列收成 {STARS}，同句型不同星數的樣板歸成一族。只供彙總。")}
${c("templates", "klass", "這個樣板底下單元的類別；同一樣板的行若分屬不同類別（例：同一句型同時出現在標題與內文）記 mixed。")}
${c("templates", "render_basis", "渲染判定的依據（units/classify.ts 的 renderVerdict）；結構類樣板為 NULL。")}
${c("templates", "line_count", `屬於這個樣板的 ${norm}.lines 行數。`)}
${c("templates", "occurrences", "這些行的全量出現次數合計。")}
${c("templates", "license", "授權（SPDX）。樣板文字取自 v4 斷語，CC-BY-4.0。")}

CREATE TABLE ${k}.units (
  id integer PRIMARY KEY REFERENCES ${norm}.lines (id),
  klass text NOT NULL CHECK (klass IN (${inList(UNIT_CLASSES)})),
  kind text NOT NULL CHECK (kind IN (${inList(LINE_KIND_IDS)})),
  template_id integer NOT NULL REFERENCES ${k}.templates (id),
  lead text NOT NULL,
  trail text NOT NULL,
  slots_s text[] NOT NULL,
  slots_t text[] NOT NULL,
  text_s text,
  text_t text,
  occurrences bigint NOT NULL,
  citations jsonb NOT NULL,
  nc_text text NOT NULL CHECK (nc_text IN (${inList(NC_CLASSES)})),
  nc_block text REFERENCES ${k}.nc_blocks (id),
  nc text NOT NULL CHECK (nc IN (${inList(NC_CLASSES)})),
  license text NOT NULL CHECK (license <> ''),
  source_id smallint NOT NULL REFERENCES ${k}.sources (id),
  CHECK ((klass = 'render') = (text_s IS NULL)),
  CHECK ((text_s IS NULL) = (text_t IS NULL)),
  CHECK (cardinality(slots_s) = cardinality(slots_t))
);
COMMENT ON TABLE ${k}.units IS ${lit(`單元：${norm}.lines 的每一行一列（含渲染行與空行，逆向還原才能全量斷言）。id 就是 ${norm}.lines.id。klass：render＝渲染單元（槽位全是命盤事實，不存文字，由樣板＋槽位還原）；content＝內容單元；structure＝結構單元（標題、引言、〔词义〕，依附見 unit_deps）；blank＝空行（段落分隔，不是知識單元）。`)};
${c("units", "klass", "單元類別，判定規則在 units/classify.ts。")}
${c("units", "kind", `行的版面角色：${kindDoc}。`)}
${c("units", "template_id", "所屬樣板。")}
${c("units", "lead", "原行的頭部空白（Python str.strip 口徑）。還原：lead ＋ 樣板填入 slots_s ＋ trail。")}
${c("units", "trail", "原行的尾部空白。")}
${c("units", "slots_s", "槽位值（簡體原文），依樣板中的出現順序。")}
${c("units", "slots_t", "槽位值的繁體，逐個經 toTraditional。注意：樣板與槽位分開轉換，渲染結果不保證等於整行一起轉換（詞組可能跨槽位邊界），差異數見 build_stats。")}
${c("units", "text_s", "整行簡體原文（含頭尾空白），逐字等於 lines.text。渲染單元為 NULL（不存渲染後的文字）。")}
${c("units", "text_t", "整行繁體：text_s 整行經 @ziwei/zh 的 toTraditional。渲染單元為 NULL。")}
${c("units", "occurrences", `全量出現次數，取自 ${norm}.lines.occurrences。`)}
${c("units", "citations", "行內寫明的出處（units/citations.ts）：[{work, locator, episodes, times, raw, work_t, locator_t}]，work 是書名號內第一段（《紫微斗数全书·卷二·官禄》→ work 紫微斗数全书、locator 卷二·官禄），《天纪》另抽集數與時間碼。沒有出處是空陣列。")}
${c("units", "nc_text", "文字本身的倪師類別（units/nc.ts 的 detectNc）：先刪「非倪师断法」再比對標記，切句後全句有標記＝pure，部分＝mixed。")}
${c("units", "nc_block", "這一行出現在哪個 NC 區塊內（nc_blocks.id）；依據是全量讀本中它所在的段落有該區塊的開頭行。NULL＝從未出現在任何 NC 區塊內。")}
${c("units", "nc", "最終的倪師類別：nc_text 不是 none 就照它；否則 nc_block 所指區塊 is_nc 時為 pure（因區塊歸屬而標 NC），其餘 none。關閉倪師層時 pure 整行移除、mixed 換去倪師版。")}
${c("units", "license", "授權（SPDX）。v4 斷語是 CC-BY-4.0；行內引用的古籍、倪師原話另見 citations 與 nc，授權以 sources 為準。")}
${c("units", "source_id", "來源（sources.id）。")}
CREATE INDEX units_klass ON ${k}.units (klass);
CREATE INDEX units_template ON ${k}.units (template_id);

CREATE TABLE ${k}.unit_deps (
  structure_id integer NOT NULL REFERENCES ${k}.units (id),
  dep_id integer NOT NULL REFERENCES ${k}.units (id),
  readings integer NOT NULL CHECK (readings > 0),
  PRIMARY KEY (structure_id, dep_id)
);
COMMENT ON TABLE ${k}.unit_deps IS ${lit("結構單元的依附：結構單元只在它依附的單元至少出現一個時才出現。依據是全量讀本中的共現：dep_id 出現在 structure_id 的作用範圍內（範圍規則見 units/scan.ts 的 scopeOf：標題到下一個同級或更高級標題；引言、小標往後到段落結束；〔词义〕往前到段落開頭；> 引言／附註取所在標題段的前後；段落內沒有可依附的行時退到標題範圍）。只依附渲染或內容單元，不依附其他結構單元。")};
${c("unit_deps", "readings", "兩者在同一讀本、且 dep 在範圍內的讀本數（同一讀本只算一次）。")}
CREATE INDEX unit_deps_dep ON ${k}.unit_deps (dep_id);

CREATE TABLE ${k}.build_stats (
  key text PRIMARY KEY,
  value bigint NOT NULL,
  note text NOT NULL
);
COMMENT ON TABLE ${k}.build_stats IS ${lit("建表時算出、驗證時要比對的數字（讀本掃描的統計、繁體一致性等）。不含時間戳，重建結果不變。")};
`;
}
