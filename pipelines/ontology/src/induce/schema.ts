// kg.rules／kg.induce_stats 的 DDL 與 COMMENT（P2-3d1：內容單元的出現條件）。
// 只動這兩張表，不碰 kg 既有的表。`units build` 只重建它自己的表，這兩張會保留；
// 重建後它會檢查 kg.rules 引用的單元是否仍是同一行，不是就移除這兩張表並報錯要求重跑 induce（units/downstream.ts）。
import { TOPICS } from "@ziwei/domain";
import { KG } from "../units/schema.ts";
import { FAIL_CLASSES } from "./failures.ts";
import { MAX_TERMS } from "./learn.ts";

export const RULE_STATUSES = ["always", "conj", "dnf", "none"] as const;
export type RuleStatus = (typeof RULE_STATUSES)[number];
export const RULE_TIERS = ["slot", "all"] as const;

const lit = (s: string): string => `'${s.replaceAll("'", "''")}'`;
const inList = (xs: readonly string[]): string => xs.map(lit).join(", ");

export function rulesDdl(): string {
  const k = KG;
  const c = (t: string, col: string, text: string): string => `COMMENT ON COLUMN ${k}.${t}.${col} IS ${lit(text)};`;
  return `
DROP TABLE IF EXISTS ${k}.rules;
DROP TABLE IF EXISTS ${k}.induce_stats;
CREATE TABLE ${k}.rules (
  unit_id integer NOT NULL REFERENCES ${k}.units (id),
  topic text NOT NULL CHECK (topic IN (${inList(TOPICS.map((t) => t.id))})),
  status text NOT NULL CHECK (status IN (${inList(RULE_STATUSES)})),
  tier text CHECK (tier IN (${inList(RULE_TIERS)})),
  dnf jsonb,
  terms integer NOT NULL,
  atoms integer NOT NULL,
  support integer NOT NULL CHECK (support > 0),
  occurrences bigint NOT NULL CHECK (occurrences >= support),
  induce_fp integer,
  induce_fn integer,
  unrelated_facts text[] NOT NULL,
  holdout jsonb,
  fail_class text CHECK (fail_class IN (${inList(FAIL_CLASSES)})),
  fail_reason text,
  fail_detail jsonb,
  verified_fp integer,
  verified_fn integer,
  verified_support integer,
  PRIMARY KEY (unit_id, topic),
  CHECK ((status = 'none') = (dnf IS NULL)),
  CHECK ((status = 'none') = (fail_class IS NOT NULL)),
  CHECK (status = 'none' OR (induce_fp = 0 AND induce_fn = 0))
);
COMMENT ON TABLE ${k}.rules IS ${lit(`內容單元（${k}.units.klass = 'content'）在各主題讀本中出現的條件，一個（單元, 主題）一列。由 \`pnpm --filter @ziwei/ontology-pipeline induce\` 在全量 674,976 盤上歸納後整表重建（不手改），\`induce:verify\` 逐盤重算並寫入 verified_*。規則是事實名稱的 DNF：dnf 為 [[文字, …], …]，外層是「或」、內層是「且」；[[]]＝該主題每盤都出現。文字是事實名稱，前綴「!」表示否定（例：!p.ming.star.ziwei＝命宮沒有紫微；induce/space.ts 的 NEGATION_PREFIX）。否定只在正向事實只拼得出析取或歸納不出、而且用了否定項數變少時才用。事實名稱見 @ziwei/knowledge 的 vocabulary.ts，存名稱不存 id（id 會隨字典改變）。單宮主題角色（t.<主題>.self 等）只是 p.<宮> 的別名，不用。units build 重建單元表時保留這張表；若它引用的單元換了內容（例：v4_norm 重新入庫使行 id 位移），units build 會移除這張表並報錯，要重跑 induce。`)};
${c("rules", "unit_id", `內容單元 id（${k}.units.id＝v4_norm.lines.id）。`)}
${c("rules", "topic", "主題 id（@ziwei/domain 的 TOPICS）。同一單元在不同主題各自歸納。")}
${c("rules", "status", "always＝該主題每盤都有；conj＝單一合取；dnf＝多項析取；none＝歸納不出（看 fail_class）。")}
${c("rules", "tier", "規則用到的候選層：slot＝只用「提到行內星宮或主題宮位」的事實就找到；all＝要用到全部事實。none 時為 NULL。")}
${c("rules", "dnf", "規則本體：文字的 DNF（jsonb 二維陣列）；文字＝事實名稱，或「!」加事實名稱（否定）。none 時為 NULL。")}
${c("rules", "terms", `析取項數（always 記 1、none 記 0）。上限 ${MAX_TERMS}（induce/learn.ts 的 MAX_TERMS），超過算歸納不出。`)}
${c("rules", "atoms", "全部項的事實數合計。")}
${c("rules", "support", "全量中該主題讀本含這個單元的盤數（同一讀本出現多次只算一次）。")}
${c("rules", "occurrences", "全量中該主題讀本裡這個單元的出現次數（含同一讀本內重複）。")}
${c("rules", "induce_fp", "歸納後在共享事實欄上自我核對的誤判盤數（規則為真、實際沒出現）；有規則時必為 0。")}
${c("rules", "induce_fn", "歸納後自我核對的漏判盤數（實際出現、規則為假）；有規則時必為 0。")}
${c("rules", "unrelated_facts", "規則裡和行內出現的星名、宮名無關，也不是主題宮位的事實（過擬合防護：要逐條給人看）。空陣列＝沒有。")}
${c("rules", "holdout", "留出驗證（過擬合防護）：{aToB, bToA}，盤依盤鍵雜湊分成 A、B 兩半（induce/run.ts 的 holdoutSide），各是「只用一半的盤歸納，在另一半檢查」的 {trainSupport, terms, fp, fn}；訓練半邊歸納不出時 fp、fn 記 -1。兩個方向都有誤差的規則視為湊出來的，降為 status = none、fail_reason = unstable。NULL＝always、或某一半沒有正例。")}
${c("rules", "fail_class", "歸納不出的分類（induce/failures.ts 的 FAIL_CLASSES）：missing_fact＝缺事實；v4_engine＝v4 引擎差異；selection＝選句規則；other＝其他。")}
${c("rules", "fail_reason", "歸納失敗的直接原因：conflict＝有反例盤的事實集合包含正例盤的；too_many_terms＝析取項數超過上限；unstable＝全量上找到精確 DNF，但兩個方向的留出驗證都對不上（湊出來的，原規則放在 fail_detail.fullRule）。")}
${c("rules", "fail_detail", "失敗的佐證：衝突時是正例、反例的盤鍵；項數超限時是已覆蓋與未覆蓋的盤數。")}
${c("rules", "verified_fp", "induce:verify 逐盤重新抽事實、逐條求值得到的誤判盤數。NULL＝尚未驗證或沒有規則。")}
${c("rules", "verified_fn", "induce:verify 得到的漏判盤數。")}
${c("rules", "verified_support", "induce:verify 重新數到的出現盤數；必須等於 support。")}
CREATE INDEX rules_topic ON ${k}.rules (topic, status);

CREATE TABLE ${k}.induce_stats (
  key text PRIMARY KEY,
  value bigint NOT NULL,
  note text NOT NULL
);
COMMENT ON TABLE ${k}.induce_stats IS ${lit("induce 建表時算出的數字（盤數、讀本數、內容單元出現次數、各狀態列數等），verify 會比對。不含時間戳，重跑結果不變。")};
`;
}
