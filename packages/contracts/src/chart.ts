// 命盤 DTO：前端畫十二宮命盤需要的全部欄位，不多也不少。型別由 zod schema 推導（單一決定點），
// 整合測試用同一份 schema（strict）驗回應形狀：後端多送一個欄位就不合格。
//
// 原則：
//   - 所有列舉都是 @ziwei/domain 的 id；顯示名由前端從 domain 取（例如宮名用 PALACE_NAMES[palaceNaming][palace]）。
//   - 本命盤（chart）不含任何與「現在」有關的欄位；虛歲、大限、流年在 timeLayers，由請求的 asOf 決定。
//   - 「沒有」與「查不到」分開：null 的意思在每個欄位的註解寫明，不用 0 或空字串代替。
//   - 宮位以地支識別（盤面的固定格位）；palaces 依寅宮起排（寅、卯 … 丑），與引擎的宮序相同。
import {
  ALL_BRIGHTNESSES,
  BRANCHES,
  BRIGHTNESSES,
  BRIGHTNESS_TONES,
  PALACES,
  PALACE_NAMINGS,
  SIHUA,
  STAR_IDS,
  STEMS,
  WUXING_JU,
  YINYANG_GENDERS,
  type StarId,
} from "@ziwei/domain";
import { z } from "zod";
import { chartProfileSchema, ids, OVERLAP_CHOICES } from "./birth.ts";
import { overviewOperationsSchema } from "./overview.ts";

const int = z.number().int();
const branchId = z.enum(ids(BRANCHES));
const stemId = z.enum(ids(STEMS));
const starId = z.enum(STAR_IDS as [StarId, ...StarId[]]);
const sihuaId = z.enum(ids(SIHUA));

export const ymdSchema = z.strictObject({ year: int, month: int, day: int });
export const civilMinuteSchema = z.strictObject({ year: int, month: int, day: int, hour: int, minute: int });

const pillarSchema = z.strictObject({ stem: stemId, branch: branchId });
const fourPillarsSchema = z.strictObject({ year: pillarSchema, month: pillarSchema, day: pillarSchema, hour: pillarSchema });

/**
 * v4 資料集實際使用的亮度（@ziwei/knowledge 的 V4_TONE_TABLE／V4_LEVEL_TABLE，CC BY 4.0，顯示時要標來源）。
 * "unobserved"＝這一格在 v4 讀本裡沒有出現過（不是「無亮度」）；level 的 "unmarked"＝出現過但不標亮度。
 */
export const v4BrightnessSchema = z.strictObject({
  tone: z.union([z.enum(ids(BRIGHTNESS_TONES)), z.literal("unobserved")]),
  level: z.union([z.enum(ids(ALL_BRIGHTNESSES)), z.literal("unmarked"), z.literal("unobserved")]),
});

export const chartStarSchema = z.strictObject({
  id: starId,
  /**
   * 上游亮度表（引擎，《斗數全書》派 7 級，按最終落宮的地支查）。null＝上游表對這顆星在這個地支沒有亮度。
   * 畫面與 AI 讀盤顯示哪一套由 DISPLAYED_BRIGHTNESS_TABLE 決定（目前是 v4）；這一欄照樣送出，供日後對照。
   */
  brightnessUpstream: z.enum(ids(BRIGHTNESSES)).nullable(),
  /** v4 資料集的亮度（見 v4BrightnessSchema）。null＝v4 表沒有這顆星（目前只有十四主星有） */
  brightnessV4: v4BrightnessSchema.nullable(),
  /** 生年四化；null＝這顆星沒有生年四化 */
  natalSihua: sihuaId.nullable(),
});

/**
 * 畫面與 AI 讀盤（read_chart）共用的亮度表：全 repo 只有這一個決定點。
 * 使用者 2026-11-24 決定用 v4：斷語是用 v4 的亮度寫的（例：「七杀（落陷）」），上游表在主星 168 格中有 34 格粗分不同，
 * 畫面若顯示上游表，會和出處卡的斷語互相矛盾。代價：v4 只有十四主星有亮度，輔煞星與雜曜不標亮度。
 */
export const DISPLAYED_BRIGHTNESS_TABLE: "upstream" | "v4" = "v4";

/** 要顯示的亮度 id（ALL_BRIGHTNESSES 的 id，v4 可能是「閒」）；null＝這一套表對這顆星在這一格沒有亮度（含 v4 的 unmarked／unobserved），不顯示任何字 */
export function displayedBrightnessId(
  star: Pick<ChartStarDto, "brightnessUpstream" | "brightnessV4">,
  table: "upstream" | "v4" = DISPLAYED_BRIGHTNESS_TABLE,
): (typeof ALL_BRIGHTNESSES)[number]["id"] | null {
  if (table === "upstream") return star.brightnessUpstream;
  const v4 = star.brightnessV4;
  if (v4 === null || v4.level === "unmarked" || v4.level === "unobserved") return null;
  return v4.level;
}

export const chartPalaceSchema = z.strictObject({
  branch: branchId,
  stem: stemId,
  /** 本命宮位 id；顯示名＝PALACE_NAMES[chart.palaceNaming][palace] */
  palace: z.enum(ids(PALACES)),
  isMing: z.boolean(),
  isShen: z.boolean(),
  /** 三組星依引擎的分組：主星、輔煞星（引擎 aux：六吉、六煞、祿存、天馬等）、雜曜（引擎 misc）；組內照上游的排列順序 */
  majorStars: z.array(chartStarSchema),
  auxStars: z.array(chartStarSchema),
  miscStars: z.array(chartStarSchema),
  /** 沒有主星 */
  isEmpty: z.boolean(),
  /** 空宮借星的對宮（地支）；不是空宮時為 null。借來的主星就是那一宮的 majorStars */
  borrowedFromBranch: branchId.nullable(),
  /** 這一宮的大限區間（虛歲，頭尾都含） */
  decadal: z.strictObject({ startAge: int, endAge: int }),
  /**
   * 三方四正（不含本宮）：對宮與兩個三合宮的地支，由引擎的 sanFang 算出（本宮、+4、+8、對宮）。
   * 前端不可自己推宮位關係（ARCHITECTURE「分層」：排盤規則只在後端），點亮三方四正一律讀這裡。
   */
  sanfang: z.strictObject({ opposite: branchId, trines: z.tuple([branchId, branchId]) }),
});

export const chartDtoSchema = z.strictObject({
  profile: chartProfileSchema,
  /** 這個設定組的宮名慣用語（@ziwei/domain PALACE_NAMES 的鍵） */
  palaceNaming: z.enum(ids(PALACE_NAMINGS)),
  birth: z.strictObject({
    /** 換算後的公曆出生日（民國年、農曆輸入都已換成公曆；尚未做真太陽時換日） */
    solarDate: ymdSchema,
    /** 實際排盤用的公曆日（真太陽時與晚子時換日之後） */
    chartDate: ymdSchema,
    hourBranch: branchId,
    /** 排盤日的真實農曆日期（未套用閏月口徑） */
    lunarDate: z.strictObject({ year: int, month: int, day: int, isLeapMonth: z.boolean() }),
    /** 台灣鐘點輸入才有；時辰支直接輸入時為 null */
    clock: z
      .strictObject({
        /** 當時實際生效的 UTC 偏移（分鐘）：480 標準時間；540 日本時間或日光節約時間 */
        utcOffsetMinutes: int,
        /** 鐘點重複時採用的那一次；不重複時為 null */
        overlap: z.enum(OVERLAP_CHOICES).nullable(),
        /** 真太陽時（排盤用的鐘點，已依城市經度與均時差修正） */
        trueSolarTime: z.strictObject({ hour: int, minute: int }),
      })
      .nullable(),
  }),
  wuxingJu: z.enum(ids(WUXING_JU)),
  mingZhu: starId,
  shenZhu: starId,
  yinyangGender: z.enum(ids(YINYANG_GENDERS)),
  /** 四柱兩種：solarTerm＝節氣四柱（立春與十二節換年換月，八字用）；lunar＝農曆四柱（正月初一換年） */
  fourPillars: z.strictObject({ solarTerm: fourPillarsSchema, lunar: fourPillarsSchema }),
  /** 十二宮，依寅宮起排（寅、卯 … 丑） */
  palaces: z.array(chartPalaceSchema).length(12),
});
export type ChartDto = z.infer<typeof chartDtoSchema>;
export type ChartPalaceDto = z.infer<typeof chartPalaceSchema>;
export type ChartStarDto = z.infer<typeof chartStarSchema>;

/** 某一層天干的四化：依祿、權、科、忌的順序，星在本命盤的哪一宮（地支）。palaceBranch 為 null＝這顆星不在盤上 */
const transformsSchema = z
  .array(z.strictObject({ sihua: sihuaId, star: starId, palaceBranch: branchId.nullable() }))
  .length(SIHUA.length);

/** 一個大限層（decadal 與 decadals 共用） */
const decadalLayerSchema = z.strictObject({
  /** 第幾個大限（0 起，依起始歲數排序） */
  index: int,
  palaceBranch: branchId,
  startAge: int,
  endAge: int,
  /** 這個大限起始的農曆年 */
  startYear: int,
  stem: stemId,
  transforms: transformsSchema,
});
const childhoodLayerSchema = z.strictObject({ palaceBranch: branchId, stem: stemId, transforms: transformsSchema });
/** 某一個流年的完整層：虛歲、流年干支與四化、所屬大限序號（童限或範圍外為 null）、童限層（不在童限為 null） */
const yearLayerSchema = z.strictObject({
  year: int,
  nominalAge: int,
  stem: stemId,
  branch: branchId,
  transforms: transformsSchema,
  decadalIndex: int.nullable(),
  childhood: childhoodLayerSchema.nullable(),
});

/**
 * 時間層。只暴露引擎已有、且經過差分驗證（baseline 的 as-of 與 horoscope 關卡）的部分：虛歲、大限、童限、流年。
 * 「命宮移位」以地支表示：該層的命宮落在本命盤的哪一個地支的格位。
 */
export const timeLayersSchema = z.discriminatedUnion("kind", [
  /** 請求沒帶 asOf：後端不讀時鐘，要前端補上 asOf（YYYY-MM-DD，台灣當地日期）再查 */
  z.strictObject({ kind: z.literal("needs-as-of"), field: z.literal("asOf") }),
  z.strictObject({
    kind: z.literal("resolved"),
    asOf: ymdSchema,
    /** asOf 所在的農曆年（正月初一換年）；流年就是這一年 */
    lunarYear: int,
    /** 虛歲；可能 ≤ 0（asOf 在出生之前） */
    nominalAge: int,
    /** 所在大限；童限期間、虛歲 ≤ 0 或超過最後一限時為 null */
    decadal: decadalLayerSchema.nullable(),
    /** 童限（虛歲 1 到第一個大限起始之前）；不在童限時為 null */
    childhood: childhoodLayerSchema.nullable(),
    /** 流年：branch 同時是流年命宮所在的地支 */
    yearly: z.strictObject({ year: int, stem: stemId, branch: branchId, transforms: transformsSchema }),
    /** 全部大限（固定 12 筆，依起始歲數排序；形狀同 decadal）。前端換大限直接查這裡，不再問後端 */
    decadals: z.array(decadalLayerSchema).length(12),
    /** 流年可選範圍（農曆年序號，含頭尾）：出生那一年到曆法表最後一年之前，最多 120 年；years 恰好涵蓋這個範圍 */
    yearRange: z.strictObject({ min: int, max: int }),
    /** 範圍內每一年的流年層；2015 年以後出生的盤，後段年份超出曆法表時不在這裡（大限仍在 decadals） */
    years: z.array(yearLayerSchema),
  }),
]);
export type TimeLayersDto = z.infer<typeof timeLayersSchema>;

/** 排不出盤時「要改哪裡」的分類；與 @ziwei/engine 的 BirthInputFixReason 一一對應（apps/api 有型別斷言守著） */
export const BIRTH_INPUT_FIX_REASONS = [
  "minguo-not-accepted",
  "invalid-year",
  "invalid-date",
  "lunar-year-not-accepted",
  "invalid-lunar-date",
  "out-of-range",
  "invalid-time",
  "nonexistent-time",
  "unknown-city",
  "invalid-gender",
  "invalid-option",
  "upstream-origin-month-day",
] as const;
export type BirthInputFixReasonId = (typeof BIRTH_INPUT_FIX_REASONS)[number];

/**
 * 排盤 API 的回應（POST /charts/compute 與 GET /charts/:id/computed 共用），HTTP 200，依 kind 分流：
 *   chart                 排好了
 *   needs-overlap-choice  台灣鐘點在撥慢的那一小時出現兩次：請使用者從 options 選一個，填進 birth.time.overlap 再送
 *   needs-input-fix       輸入要改：field 指向要改的欄位（相對於請求 body 的點號路徑），reason 是分類
 * 形狀不合法（型別、列舉、多出欄位、asOf 格式）不在這裡，是 HTTP 400 validation_failed。
 */
export const computeChartResponseSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("chart"),
    chart: chartDtoSchema,
    timeLayers: timeLayersSchema,
    /** 命盤總覽的零 LLM 骨架（A2UI v1.0 操作，每段狀態 skeleton，只有盤面事實）；匿名盤也有。asOf 沒給時沒有 year 段 */
    overview: overviewOperationsSchema,
  }),
  z.strictObject({
    kind: z.literal("needs-overlap-choice"),
    field: z.literal("birth.time.overlap"),
    options: z
      .array(
        z.strictObject({
          overlap: z.enum(OVERLAP_CHOICES),
          /** 這一次解讀下的 UTC 偏移（分鐘） */
          utcOffsetMinutes: int,
          /** 換成 UTC+8 標準時間的鐘點 */
          standard: civilMinuteSchema,
        }),
      )
      .length(2),
  }),
  z.strictObject({
    kind: z.literal("needs-input-fix"),
    reason: z.enum(BIRTH_INPUT_FIX_REASONS),
    field: z.string(),
    /** reason 為 nonexistent-time 時：被跳過的當地鐘點區間 [from, to) 與前後的偏移（分鐘）；其餘為 null */
    gap: z.strictObject({ from: civilMinuteSchema, to: civilMinuteSchema, before: int, after: int }).nullable(),
  }),
]);
export type ComputeChartResponse = z.infer<typeof computeChartResponseSchema>;
