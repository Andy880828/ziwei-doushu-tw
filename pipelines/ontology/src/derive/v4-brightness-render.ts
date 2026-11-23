// v4 亮度表產出檔的渲染（純函式，不連資料庫）。產生器（v4-brightness.ts）用它寫檔；
// packages/knowledge 的測試用它把產出檔裡的資料重新渲染一次，比對逐位元組相同——手改過產出檔就會紅。
import { createHash } from "node:crypto";
import { STAR_IDS, type AnyBrightnessId, type BrightnessToneId, type StarId } from "@ziwei/domain";

export const V4_BRIGHTNESS_GENERATOR = "pipelines/ontology/src/derive/v4-brightness.ts";

export type ToneCell = BrightnessToneId | null;
export type LevelCell = AnyBrightnessId | "unmarked" | null;

export interface V4BrightnessInput {
  dataset: string;
  releaseTag: string;
  license: string;
  observed: { charts: number; readings: number; toneMentions: number; levelMentions: number };
  tone: Readonly<Partial<Record<StarId, readonly ToneCell[]>>>;
  level: Readonly<Partial<Record<StarId, readonly LevelCell[]>>>;
}

const cells = (row: readonly (string | null)[]): string => `[${row.map((v) => (v === null ? "null" : JSON.stringify(v))).join(", ")}]`;
const rows = (t: Readonly<Partial<Record<StarId, readonly (string | null)[]>>>): string =>
  STAR_IDS.filter((s) => t[s] !== undefined).map((s) => `  ${s}: ${cells(t[s]!)},`).join("\n");
const filled = (t: Readonly<Partial<Record<StarId, readonly (string | null)[]>>>): number =>
  Object.values(t).reduce((n, r) => n + (r ?? []).filter((v) => v !== null).length, 0);

/** 表內容的摘要（星依 domain 順序、各格原值）。寫進產出檔；手改任何一格，重新渲染出的摘要就對不上。 */
export function v4BrightnessDigest(x: Pick<V4BrightnessInput, "tone" | "level">): string {
  const canon = (t: V4BrightnessInput["tone"] | V4BrightnessInput["level"]) => STAR_IDS.filter((s) => t[s] !== undefined).map((s) => [s, t[s]]);
  return createHash("sha256").update(JSON.stringify({ tone: canon(x.tone), level: canon(x.level) })).digest("hex");
}

export function renderV4BrightnessFile(x: V4BrightnessInput): string {
  const o = x.observed;
  return `// 本檔由 ${V4_BRIGHTNESS_GENERATOR} 產生，不可手改。
// 重新產生：在 pipelines/ontology 執行 \`node --import tsx src/derive/v4-brightness.ts\`；驗證一致：加 \`--check\`。
// 來源：${x.dataset}，releaseTag ${x.releaseTag}，授權 ${x.license}（對外頁面必須標註來源）。
// 內容：v4 資料集實際使用的亮度，由 v4 讀本反推（座標＝引擎算出的星曜落宮），每格在 v4 內單值。
//   V4_TONE_TABLE：三方四正行的粗分（（庙旺）→ bright、（落陷）→ dim、不標 → normal），${filled(x.tone)} 格。
//   V4_LEVEL_TABLE：應期行的 7 級（方括號內的字；"unmarked"＝出現過但不標亮度），${filled(x.level)} 格。
//   陣列依地支子、丑 … 亥排列；null＝這一格在 v4 的這種行裡沒有出現過（不是「無亮度」）。
import type { AnyBrightnessId, BrightnessToneId, StarId } from "@ziwei/domain";

export const V4_BRIGHTNESS_SOURCE = {
  dataset: ${JSON.stringify(x.dataset)},
  releaseTag: ${JSON.stringify(x.releaseTag)},
  license: ${JSON.stringify(x.license)},
  generator: ${JSON.stringify(V4_BRIGHTNESS_GENERATOR)},
  observed: { charts: ${o.charts}, readings: ${o.readings}, toneMentions: ${o.toneMentions}, levelMentions: ${o.levelMentions} },
  /** 兩張表內容的 sha256（產生器計算）；測試重算比對，手改表格會紅 */
  digest: ${JSON.stringify(v4BrightnessDigest(x))},
} as const;

export type V4ToneCell = BrightnessToneId | null;
export type V4LevelCell = AnyBrightnessId | "unmarked" | null;

export const V4_TONE_TABLE: Readonly<Partial<Record<StarId, readonly V4ToneCell[]>>> = {
${rows(x.tone)}
};

export const V4_LEVEL_TABLE: Readonly<Partial<Record<StarId, readonly V4LevelCell[]>>> = {
${rows(x.level)}
};
`;
}
