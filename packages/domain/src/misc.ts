// 亮度、四化、五行局、時間層、性別與陰陽男女。

/**
 * 亮度 7 級，由亮到暗。upstream 為上游輸出的字元（簡體）。
 * tone 是上游的粗分（BRIGHTNESS_TONES）：廟旺 bright、不陷 dim、其餘 normal（P1-7 依上游實測，natal@brightness 全量 0 不一致）。
 */
export const BRIGHTNESSES = [
  { id: "miao", name: "廟", upstream: "庙", tone: "bright" },
  { id: "wang", name: "旺", upstream: "旺", tone: "bright" },
  { id: "de", name: "得", upstream: "得", tone: "normal" },
  { id: "li", name: "利", upstream: "利", tone: "normal" },
  { id: "ping", name: "平", upstream: "平", tone: "normal" },
  { id: "bu", name: "不", upstream: "不", tone: "dim" },
  { id: "xian", name: "陷", upstream: "陷", tone: "dim" },
] as const satisfies readonly { tone: "bright" | "normal" | "dim"; [k: string]: unknown }[];
export type Brightness = (typeof BRIGHTNESSES)[number];
export type BrightnessId = Brightness["id"];

/** 上游的粗分亮度（bright／dim／normal）；與 7 級的對應見 BRIGHTNESSES 的 tone。 */
export const BRIGHTNESS_TONES = [
  { id: "bright", name: "亮", upstream: "bright" },
  { id: "dim", name: "暗", upstream: "dim" },
  { id: "normal", name: "平", upstream: "normal" },
] as const;
export type BrightnessTone = (typeof BRIGHTNESS_TONES)[number];
export type BrightnessToneId = BrightnessTone["id"];

/**
 * 上游亮度表不會輸出、但其他來源用到的級別。目前只有 v4 資料集的「闲」（紫微在辰、廉貞在卯，P2-3a／P2-3b 實測）。
 * 刻意不併進 BRIGHTNESSES：那份與上游實際輸出一一對應（domain.test 對 upstream-inventory.json 驗雙射），
 * 引擎的亮度表也只會查到那七級，所以加在這裡不影響引擎與差分。
 * tone 取 dim：上游 mapBrightness 把「閒」歸為 dim（見 engine 的 chart/brightness.ts 檔頭），v4 的粗分表在這兩格也是落陷。
 */
export const BRIGHTNESSES_DATASET_ONLY = [
  { id: "xianIdle", name: "閒", upstream: "闲", tone: "dim" },
] as const satisfies readonly { tone: "bright" | "normal" | "dim"; [k: string]: unknown }[];

/** 上游七級加上資料集專有的級別；知識層（v4 亮度表、亮度事實）用這一份，引擎只用 BRIGHTNESSES。 */
export const ALL_BRIGHTNESSES = [...BRIGHTNESSES, ...BRIGHTNESSES_DATASET_ONLY] as const;
export type AnyBrightness = (typeof ALL_BRIGHTNESSES)[number];
export type AnyBrightnessId = AnyBrightness["id"];

/** 四化。上游以空字串表示「無四化」，不是列舉項（見 SIHUA_NONE_UPSTREAM）。 */
export const SIHUA = [
  { id: "lu", name: "祿", upstream: "禄" },
  { id: "quan", name: "權", upstream: "权" },
  { id: "ke", name: "科", upstream: "科" },
  { id: "ji", name: "忌", upstream: "忌" },
] as const;
export type Sihua = (typeof SIHUA)[number];
export type SihuaId = Sihua["id"];
export const SIHUA_NONE_UPSTREAM = "";

/** 五行局，num 為局數。 */
export const WUXING_JU = [
  { id: "water2", name: "水二局", upstream: "水二局", num: 2 },
  { id: "wood3", name: "木三局", upstream: "木三局", num: 3 },
  { id: "metal4", name: "金四局", upstream: "金四局", num: 4 },
  { id: "earth5", name: "土五局", upstream: "土五局", num: 5 },
  { id: "fire6", name: "火六局", upstream: "火六局", num: 6 },
] as const;
export type WuxingJu = (typeof WUXING_JU)[number];
export type WuxingJuId = WuxingJu["id"];

/** 時間層：本命盤與各層運限。上游沒有對應的輸出值，故無 upstream。 */
export const TIME_LAYERS = [
  { id: "natal", name: "本命" },
  { id: "decadal", name: "大限" },
  { id: "yearly", name: "流年" },
  { id: "monthly", name: "流月" },
  { id: "daily", name: "流日" },
  { id: "hourly", name: "流時" },
] as const;
export type TimeLayer = (typeof TIME_LAYERS)[number];
export type TimeLayerId = TimeLayer["id"];

/**
 * 閏月出生者用哪個月排盤（流派分歧）。upstream 為上游設定值的原字串；上游預設是 split。
 * - split：月中分界，初一到十五算本月、十六以後算下個月
 * - next-month：一律算下個月
 * - prev-month：一律算本月（閏月所閏的那個月）
 * - origin-month：保留閏月
 */
export const LEAP_MONTH_POLICIES = [
  { id: "split", name: "月中分界", upstream: "split" },
  { id: "next-month", name: "算下個月", upstream: "next-month" },
  { id: "prev-month", name: "算本月", upstream: "prev-month" },
  { id: "origin-month", name: "保留閏月", upstream: "origin-month" },
] as const;
export type LeapMonthPolicyItem = (typeof LEAP_MONTH_POLICIES)[number];
export type LeapMonthPolicy = LeapMonthPolicyItem["id"];
export const DEFAULT_LEAP_MONTH_POLICY: LeapMonthPolicy = "split";

/**
 * 晚子時（23:00–24:00）的歸屬規則。upstream 為上游設定值的原字串；上游預設是 next-day。
 * - next-day：排盤日算隔天
 * - current-day：排盤日算當天
 * - all-current：日、時都算當天
 * - day-cur-time-next：日算當天、時柱天干算隔天
 */
export const LATE_ZISHI_RULES = [
  { id: "next-day", name: "算隔天", upstream: "next-day" },
  { id: "current-day", name: "算當天", upstream: "current-day" },
  { id: "all-current", name: "日時皆算當天", upstream: "all-current" },
  { id: "day-cur-time-next", name: "日算當天、時算隔天", upstream: "day-cur-time-next" },
] as const;
export type LateZishiRuleItem = (typeof LATE_ZISHI_RULES)[number];
export type LateZishiRule = LateZishiRuleItem["id"];
export const DEFAULT_LATE_ZISHI_RULE: LateZishiRule = "next-day";

export const GENDERS = [
  { id: "male", name: "男" },
  { id: "female", name: "女" },
] as const;
export type Gender = (typeof GENDERS)[number];
export type GenderId = Gender["id"];

/** 陰陽男女（大限順逆的依據）：年干陰陽 × 性別。 */
export const YINYANG_GENDERS = [
  { id: "yangMale", name: "陽男", upstream: "阳男", yang: true, gender: "male" },
  { id: "yangFemale", name: "陽女", upstream: "阳女", yang: true, gender: "female" },
  { id: "yinMale", name: "陰男", upstream: "阴男", yang: false, gender: "male" },
  { id: "yinFemale", name: "陰女", upstream: "阴女", yang: false, gender: "female" },
] as const satisfies readonly { gender: GenderId; [k: string]: unknown }[];
export type YinyangGender = (typeof YINYANG_GENDERS)[number];
export type YinyangGenderId = YinyangGender["id"];
