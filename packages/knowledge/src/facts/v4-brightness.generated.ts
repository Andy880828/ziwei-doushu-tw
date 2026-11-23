// 本檔由 pipelines/ontology/src/derive/v4-brightness.ts 產生，不可手改。
// 重新產生：在 pipelines/ontology 執行 `node --import tsx src/derive/v4-brightness.ts`；驗證一致：加 `--check`。
// 來源：紫微斗数开源解读数据集 v4.0（Ziwei Doushu open interpretation dataset v4.0），releaseTag v4.0-13d，授權 CC-BY-4.0（對外頁面必須標註來源）。
// 內容：v4 資料集實際使用的亮度，由 v4 讀本反推（座標＝引擎算出的星曜落宮），每格在 v4 內單值。
//   V4_TONE_TABLE：三方四正行的粗分（（庙旺）→ bright、（落陷）→ dim、不標 → normal），168 格。
//   V4_LEVEL_TABLE：應期行的 7 級（方括號內的字；"unmarked"＝出現過但不標亮度），168 格。
//   陣列依地支子、丑 … 亥排列；null＝這一格在 v4 的這種行裡沒有出現過（不是「無亮度」）。
import type { AnyBrightnessId, BrightnessToneId, StarId } from "@ziwei/domain";

export const V4_BRIGHTNESS_SOURCE = {
  dataset: "紫微斗数开源解读数据集 v4.0（Ziwei Doushu open interpretation dataset v4.0）",
  releaseTag: "v4.0-13d",
  license: "CC-BY-4.0",
  generator: "pipelines/ontology/src/derive/v4-brightness.ts",
  observed: { charts: 674976, readings: 8774688, toneMentions: 40948242, levelMentions: 270802 },
  /** 兩張表內容的 sha256（產生器計算）；測試重算比對，手改表格會紅 */
  digest: "38b95a8ef986cceb5e1ee2aadd08f0a9bfd51ac34412c2bdd8d9d966d033b715",
} as const;

export type V4ToneCell = BrightnessToneId | null;
export type V4LevelCell = AnyBrightnessId | "unmarked" | null;

export const V4_TONE_TABLE: Readonly<Partial<Record<StarId, readonly V4ToneCell[]>>> = {
  ziwei: ["dim", "bright", "bright", "bright", "dim", "bright", "bright", "bright", "bright", "normal", "dim", "bright"],
  tianji: ["bright", "dim", "bright", "bright", "bright", "normal", "bright", "dim", "bright", "bright", "bright", "normal"],
  taiyang: ["dim", "dim", "bright", "bright", "bright", "bright", "bright", "bright", "normal", "normal", "dim", "dim"],
  wuqu: ["bright", "bright", "normal", "dim", "bright", "normal", "bright", "bright", "normal", "bright", "bright", "normal"],
  tiantong: ["bright", "dim", "normal", "bright", "bright", "bright", "dim", "dim", "bright", "normal", "normal", "bright"],
  lianzhen: ["normal", "bright", "bright", "dim", "bright", "dim", "normal", "bright", "bright", "normal", "bright", "dim"],
  tianfu: ["bright", "bright", "bright", "normal", "bright", "bright", "bright", "bright", "bright", "normal", "bright", "bright"],
  taiyin: ["bright", "bright", "dim", "dim", "dim", "dim", "dim", "dim", "bright", "bright", "bright", "bright"],
  tanlang: ["bright", "bright", "normal", "bright", "bright", "dim", "bright", "bright", "normal", "bright", "bright", "dim"],
  jumen: ["bright", "dim", "bright", "bright", "dim", "bright", "bright", "dim", "bright", "bright", "dim", "bright"],
  tianxiang: ["bright", "bright", "bright", "dim", "bright", "normal", "bright", "normal", "bright", "dim", "dim", "normal"],
  tianliang: ["bright", "bright", "bright", "bright", "bright", "dim", "bright", "bright", "dim", "normal", "bright", "dim"],
  qisha: ["bright", "bright", "bright", "dim", "bright", "normal", "bright", "bright", "bright", "normal", "bright", "normal"],
  pojun: ["bright", "bright", "dim", "bright", "bright", "normal", "bright", "bright", "dim", "dim", "bright", "normal"],
};

export const V4_LEVEL_TABLE: Readonly<Partial<Record<StarId, readonly V4LevelCell[]>>> = {
  ziwei: ["xianIdle", "miao", "miao", "wang", "xianIdle", "wang", "miao", "miao", "wang", "ping", "xian", "wang"],
  tianji: ["miao", "xian", "wang", "wang", "wang", "ping", "miao", "xian", "wang", "wang", "wang", "ping"],
  taiyang: ["xian", "xian", "wang", "miao", "wang", "wang", "miao", "wang", "ping", "ping", "xian", "xian"],
  wuqu: ["wang", "miao", "ping", "xian", "miao", "ping", "wang", "miao", "ping", "wang", "miao", "ping"],
  tiantong: ["wang", "xian", "ping", "miao", "wang", "miao", "xian", "xian", "wang", "ping", "ping", "miao"],
  lianzhen: ["ping", "wang", "miao", "xianIdle", "wang", "xian", "ping", "miao", "miao", "ping", "wang", "xian"],
  tianfu: ["wang", "miao", "miao", "ping", "miao", "wang", "wang", "miao", "wang", "ping", "miao", "wang"],
  taiyin: ["miao", "miao", "xian", "xian", "xian", "xian", "xian", "xian", "wang", "wang", "miao", "miao"],
  tanlang: ["wang", "miao", "ping", "wang", "miao", "xian", "wang", "miao", "ping", "wang", "miao", "xian"],
  jumen: ["wang", "xian", "miao", "wang", "xian", "miao", "wang", "xian", "miao", "wang", "xian", "miao"],
  tianxiang: ["miao", "miao", "miao", "xian", "wang", "ping", "wang", "ping", "miao", "xian", "xian", "ping"],
  tianliang: ["miao", "wang", "miao", "miao", "wang", "xian", "miao", "wang", "xian", "ping", "wang", "xian"],
  qisha: ["wang", "wang", "miao", "xian", "miao", "ping", "wang", "wang", "miao", "ping", "miao", "ping"],
  pojun: ["miao", "miao", "xian", "wang", "wang", "ping", "miao", "miao", "xian", "xian", "wang", "ping"],
};
