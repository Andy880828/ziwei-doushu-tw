// P2-4 在實驗庫 schema `kg` 新增的表（DDL 與 COMMENT）。只新增，不改 P2-3 的既有表。
// `units build` 只重建它自己的表，這些表會保留。kg.nc_free_variants 引用 kg.units／templates：
// 被引用的單元換了內容（或倪師類別改判）時，units build 會移除它並報錯，要重跑 `sources load-drafts`
// （草稿本身存在 data/derived/sources/，不必重付費；見 units/downstream.ts）。
import { NC_CLASSES } from "../units/nc.ts";
import { KG } from "../units/schema.ts";
import { CORNELL_KINDS } from "./cornell.ts";
import { LICENSE_REFS, SOURCE_IDS } from "./registry.ts";
import { SCRIPTS } from "./common.ts";

export const REVIEW_STATUSES = ["pending", "approved", "rejected"] as const;
export const TARGET_KINDS = ["unit", "template"] as const;
export const SOURCE_UNIT_KINDS = ["quote", ...CORNELL_KINDS, "paragraph"] as const;

const lit = (s: string): string => `'${s.replaceAll("'", "''")}'`;
const inList = (xs: readonly string[]): string => xs.map(lit).join(", ");

export function sourcesDdl(): string {
  const k = KG;
  const c = (t: string, col: string, text: string): string => `COMMENT ON COLUMN ${k}.${t}.${col} IS ${lit(text)};`;
  const refs = Object.entries(LICENSE_REFS)
    .map(([id, d]) => `${id}：${d}`)
    .join(" ");
  return `
DROP TABLE IF EXISTS ${k}.classics_checks, ${k}.source_units, ${k}.ext_sources CASCADE;

CREATE TABLE ${k}.ext_sources (
  id text PRIMARY KEY CHECK (id IN (${inList(SOURCE_IDS)})),
  title text NOT NULL,
  upstream_path text NOT NULL,
  upstream_commit text NOT NULL CHECK (upstream_commit ~ '^[0-9a-f]{40}$'),
  license text NOT NULL CHECK (license <> ''),
  commercial boolean NOT NULL,
  is_nc boolean NOT NULL,
  attribution text NOT NULL
);
COMMENT ON TABLE ${k}.ext_sources IS ${lit(`P2-4 匯入的外部來源與授權。內容來自程式碼 sources/registry.ts 的 SOURCE_DEFS（唯一決定點），由 \`node --import tsx src/sources/main.ts import\` 重建，不手改。${refs}`)};
${c("ext_sources", "id", "來源代號：tianji＝倪師原話、cornell＝康奈爾筆記、classics-pd＝比對確認的古籍原文、classics-mit＝上游的古籍改寫。")}
${c("ext_sources", "upstream_path", "上游 clone 裡的路徑。")}
${c("ext_sources", "upstream_commit", "匯入時上游的 commit（完整 40 碼）。")}
${c("ext_sources", "license", "授權：SPDX 運算式；SPDX 沒有的用 LicenseRef-*（定義見表註解）。")}
${c("ext_sources", "commercial", "可否商用。false 的來源在轉商用時整層移除。")}
${c("ext_sources", "is_nc", "true：這個來源的單元一律標 nc = pure（倪師原話，或內嵌倪師原話的整理）。")}
${c("ext_sources", "attribution", "對外頁面要顯示的來源標註。")}

CREATE TABLE ${k}.source_units (
  key text PRIMARY KEY,
  source_id text NOT NULL REFERENCES ${k}.ext_sources (id),
  kind text NOT NULL CHECK (kind IN (${inList(SOURCE_UNIT_KINDS)})),
  text_s text NOT NULL CHECK (text_s <> ''),
  text_t text NOT NULL CHECK (text_t <> ''),
  script text NOT NULL CHECK (script IN (${inList(SCRIPTS)})),
  license text NOT NULL CHECK (license <> ''),
  source_path text NOT NULL CHECK (source_path <> ''),
  source_line integer NOT NULL CHECK (source_line > 0),
  upstream_commit text NOT NULL CHECK (upstream_commit ~ '^[0-9a-f]{40}$'),
  locator jsonb NOT NULL,
  nc text NOT NULL CHECK (nc IN (${inList(NC_CLASSES)})),
  nc_reason text NOT NULL,
  nc_text text NOT NULL CHECK (nc_text IN (${inList(NC_CLASSES)}))
);
COMMENT ON TABLE ${k}.source_units IS ${lit("P2-4 匯入的外部單元：倪師原話一條一列、康奈爾筆記一個提示＋筆記列（或一條總結、一條待核）一列、上游古籍一段一列。每一列都帶 license 與出處（source_path、source_line、upstream_commit、locator）。")};
${c("source_units", "key", "來源內穩定的鍵：tianji:0001（entries.jsonl 第幾行）、cornell:P07:s01:cue_note:03、classics:qs-1-1。")}
${c("source_units", "source_id", "來源（ext_sources.id）。")}
${c("source_units", "kind", "單元種類：quote＝倪師原話；cue_note＝康奈爾提示＋筆記列（原樣保留 markdown 表格列）；episode_summary／section_summary＝全集與段落總結的一條；pending_check＝待核的一條；paragraph＝古籍段落。")}
${c("source_units", "text_s", "上游原文，逐字不改。上游是簡體，但可能夾雜繁體字，見 script。")}
${c("source_units", "text_t", "繁體。script = traditional 時等於原文（不經 toTraditional，避免繁體的斗、干、里被誤轉）；其餘經 @ziwei/zh 的 toTraditional。")}
${c("source_units", "script", "原文字形：simplified＝沒有繁體專用字；traditional＝沒有簡體專用字且有繁體專用字；mixed＝兩者都有（經 toTraditional，並逐字斷言繁體字原樣保留）。")}
${c("source_units", "license", "授權，取自 ext_sources.license（registry.ts 一處決定）。")}
${c("source_units", "source_path", "上游 clone 裡的檔案路徑。")}
${c("source_units", "source_line", "檔案內的行號（1 起算）。")}
${c("source_units", "upstream_commit", "上游 commit（完整 40 碼）。")}
${c("source_units", "locator", "條目內的出處。倪師原話：講次（lecture）、md 行、時間點（t_hms）、bvid、part、B 站連結、冊目；康奈爾：集（episode）、主題、段落號與標題、提示（cue）；古籍：書、章、段落 id。")}
${c("source_units", "nc", "倪師類別：倪師原話與康奈爾筆記依來源一律 pure；古籍依 NC 偵測器（上游改寫的段落裡也可能寫「倪师强调」）。")}
${c("source_units", "nc_reason", "nc 的依據：source:<來源代號>（來源整層 NC）或 detector（units/nc.ts 的 detectNc）。")}
${c("source_units", "nc_text", "NC 偵測器對文字本身的判定，供參考（康奈爾筆記的條目不一定寫出倪師字樣，但仍依來源標 NC）。")}
CREATE INDEX source_units_source ON ${k}.source_units (source_id);

CREATE TABLE ${k}.classics_checks (
  key text PRIMARY KEY REFERENCES ${k}.source_units (key),
  corpus jsonb NOT NULL,
  n_gram integer NOT NULL,
  min_coverage real NOT NULL,
  chars integer NOT NULL,
  covered integer NOT NULL,
  ratio real NOT NULL,
  longest_match text NOT NULL,
  verdict text NOT NULL CHECK (verdict IN ('classics-pd', 'classics-mit'))
);
COMMENT ON TABLE ${k}.classics_checks IS ${lit("上游古籍段落對維基文庫底本的全量比對紀錄（sources/classics.ts）。段落轉繁體後只留漢字，以 n_gram 字片段查底本，覆蓋率 ≥ min_coverage 才判古籍原文（classics-pd，公有領域），否則是上游改寫（classics-mit）。")};
${c("classics_checks", "corpus", "底本：[{pageid, title, revid}]，維基文庫頁面與版本。")}
${c("classics_checks", "chars", "段落的漢字數（轉繁體後）。")}
${c("classics_checks", "covered", "被底本片段覆蓋的漢字數。")}
${c("classics_checks", "ratio", "覆蓋率 = covered / chars。")}
${c("classics_checks", "longest_match", "最長的連續命中片段（人工抽查用）。")}
${c("classics_checks", "verdict", "判定的來源代號。")}
`;
}

export function variantsDdl(): string {
  const k = KG;
  const c = (t: string, col: string, text: string): string => `COMMENT ON COLUMN ${k}.${t}.${col} IS ${lit(text)};`;
  return `
DROP TABLE IF EXISTS ${k}.nc_free_variants;
CREATE TABLE ${k}.nc_free_variants (
  target text PRIMARY KEY,
  target_kind text NOT NULL CHECK (target_kind IN (${inList(TARGET_KINDS)})),
  unit_id integer REFERENCES ${k}.units (id),
  template_id integer REFERENCES ${k}.templates (id),
  original_s text NOT NULL,
  dropped boolean NOT NULL,
  draft_s text,
  draft_t text,
  slot_map integer[],
  removed jsonb NOT NULL,
  novel_ratio real NOT NULL,
  model text NOT NULL,
  prompt_version integer NOT NULL,
  attempt integer NOT NULL,
  call_id text,
  review_status text NOT NULL DEFAULT 'pending' CHECK (review_status IN (${inList(REVIEW_STATUSES)})),
  license text NOT NULL CHECK (license <> ''),
  source_id smallint NOT NULL REFERENCES ${k}.sources (id),
  CHECK ((target_kind = 'unit') = (unit_id IS NOT NULL)),
  CHECK ((target_kind = 'template') = (template_id IS NOT NULL)),
  CHECK ((target_kind = 'template') = (slot_map IS NOT NULL)),
  CHECK (dropped = (draft_s IS NULL)),
  CHECK ((draft_s IS NULL) = (draft_t IS NULL))
);
COMMENT ON TABLE ${k}.nc_free_variants IS ${lit("mixed 行的去倪師版本（P2-4 草稿）。對象是 nc = mixed 的內容／結構單元（逐行）與 mixed 渲染單元所屬的樣板（樣板層級）。草稿由 LLM 起草（sources/draft.ts，規則在 sources/nc-free.ts），全部通過機械檢查才寫進來；review_status 一律從 pending 開始，人工審查在 PHASE 審查時做。原始草稿與呼叫紀錄在 data/derived/sources/。")};
${c("nc_free_variants", "target", "unit:<kg.units.id> 或 template:<kg.templates.id>。")}
${c("nc_free_variants", "original_s", "起草時的簡體原文（unit 是整行含頭尾空白；template 是 template_s）。")}
${c("nc_free_variants", "dropped", "true：刪掉倪師內容後沒有實質內容，關閉倪師層時整行移除（同 pure）。")}
${c("nc_free_variants", "draft_s", "去倪師版本的簡體（unit 含原行頭尾空白；template 的槽位寫成 {P} 等記號）。dropped 時為 NULL。")}
${c("nc_free_variants", "draft_t", "draft_s 經 @ziwei/zh 的 toTraditional。")}
${c("nc_free_variants", "slot_map", "template 才有：草稿保留的槽位在原樣板的位置（0 起算、嚴格遞增）。渲染：fill(draft_s, slots_s[slot_map])。只能刪槽位（隨被刪的倪師片段），不可改種類、換順序或新增。")}
${c("nc_free_variants", "removed", "模型自述刪掉的原文片段（審查參考，不保證完整）。")}
${c("nc_free_variants", "novel_ratio", "草稿中不被原文任何 3 字片段覆蓋的漢字比例（新增字詞的機械指標，上限見 nc-free.ts 的 MAX_NOVEL_RATIO）。")}
${c("nc_free_variants", "model", "LiteLLM 的模型別名。")}
${c("nc_free_variants", "prompt_version", "起草提示詞與檢查規則的版本（draft.ts 的 PROMPT_VERSION）。")}
${c("nc_free_variants", "attempt", "第幾次起草才通過檢查。")}
${c("nc_free_variants", "call_id", "閘道回應標頭 x-litellm-call-id。")}
${c("nc_free_variants", "review_status", "人工審查狀態：pending（預設）／approved／rejected。")}
${c("nc_free_variants", "license", "草稿是 v4 斷語的衍生，沿用原單元的授權（CC-BY-4.0）。")}
${c("nc_free_variants", "source_id", "原單元的來源（kg.sources.id）。")}
`;
}
