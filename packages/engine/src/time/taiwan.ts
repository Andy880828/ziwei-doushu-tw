// 台灣出生時間：台灣當地鐘點（含歷史上的日本時間與日光節約時間）→ UTC+8 標準鐘點 → 真太陽時排盤。
// 純函式：只查 taiwan-dst.generated.ts 的轉換表，不用 Intl、不用 Date、不讀本機時區。
//
// 為什麼要先換成 UTC+8 標準鐘點：真太陽時的經度修正以時區中央經線為基準（resolveBirthClock 的 utcOffsetMinutes）。
// 1937–1945 的台灣鐘點是 UTC+9、1946–1979 的日光節約期間也是 UTC+9；統一扣回 UTC+8 之後，
// 再以 utcOffsetMinutes = 480 與城市經度呼叫既有的 resolveBirthClock，既有的真太陽時行為完全不變。
//
// 結果的分類軸是「使用者現在該做什麼」：
//   resolved              不用做任何事；附生效偏移
//   needs-overlap-choice  撥慢那一小時的鐘點出現兩次，要使用者選先（日光節約時間）或後（標準時間）；不默默挑一個
//   needs-input-fix       輸入要改：鐘點不存在（撥快那一小時的空隙）、日期或鐘點不合法、超出表的年份範圍
import { DEFAULT_LATE_ZISHI_RULE, taiwanCityById, type LateZishiRule } from "@ziwei/domain";
import { civilFromDays, daysFromCivil, isValidYmd } from "../calendar/solar.ts";
import { TAIWAN_BASE_OFFSET, TAIWAN_OFFSET_RANGE, TAIWAN_OFFSET_TRANSITIONS } from "./taiwan-dst.generated.ts";
import { resolveBirthClock, type ResolvedBirthClock, type TrueSolarTimeResult } from "./true-solar.ts";

/** UTC+8 的標準偏移（分鐘）。轉出的鐘點一律以它表示。 */
export const TAIWAN_STANDARD_OFFSET_MINUTES = 480;

export interface CivilMinute {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

/** 一種可能的解讀：當地鐘點以 offsetMinutes 解讀後，對應的 UTC+8 標準鐘點 */
export interface TaiwanClockReading {
  standard: CivilMinute;
  /** 當時的 UTC 偏移（分鐘）：480 標準、540 日本時間或日光節約時間 */
  offsetMinutes: number;
}

export type TaiwanInputFixReason = "nonexistent-time" | "invalid-date" | "invalid-time" | "out-of-range";
export type OverlapChoice = "earlier" | "later";

export type TaiwanClockResult =
  | ({ kind: "resolved" } & TaiwanClockReading)
  | {
      kind: "needs-overlap-choice";
      /** 先出現的那一次（撥慢之前，偏移較大）與後出現的那一次 */
      earlier: TaiwanClockReading;
      later: TaiwanClockReading;
    }
  | {
      kind: "needs-input-fix";
      reason: TaiwanInputFixReason;
      /** reason 為 nonexistent-time 時：被跳過的當地鐘點區間 [from, to)，與轉換前後的偏移 */
      gap?: { from: CivilMinute; to: CivilMinute; before: number; after: number };
    };

const MINUTES_PER_DAY = 1440;
const toMinutes = (c: CivilMinute): number => daysFromCivil(c.year, c.month, c.day) * MINUTES_PER_DAY + c.hour * 60 + c.minute;
function fromMinutes(total: number): CivilMinute {
  const days = Math.floor(total / MINUTES_PER_DAY);
  const rest = total - days * MINUTES_PER_DAY;
  const { year, month, day } = civilFromDays(days);
  return { year, month, day, hour: Math.floor(rest / 60), minute: rest % 60 };
}

/** 偏移區段：[start, end) 以 UTC+8 標準鐘點的分鐘數表示，區段內的偏移是 offset */
interface Segment {
  start: number;
  end: number;
  offset: number;
}
const SEGMENTS: readonly Segment[] = (() => {
  const out: Segment[] = [];
  let start = -Infinity;
  let offset = TAIWAN_BASE_OFFSET;
  for (const t of TAIWAN_OFFSET_TRANSITIONS) {
    const at = toMinutes({ year: t.at[0], month: t.at[1], day: t.at[2], hour: t.at[3], minute: t.at[4] });
    out.push({ start, end: at, offset });
    start = at;
    offset = t.after;
  }
  out.push({ start, end: Infinity, offset });
  return out;
})();

/** 台灣當地鐘點 → UTC+8 標準鐘點。不丟例外，所有異常都在結果的 kind 裡。 */
export function taiwanClockToStandard(local: CivilMinute): TaiwanClockResult {
  const { year, month, day, hour, minute } = local;
  if (!Number.isInteger(year) || year < TAIWAN_OFFSET_RANGE.firstYear || year > TAIWAN_OFFSET_RANGE.lastYear) return { kind: "needs-input-fix", reason: "out-of-range" };
  if (!isValidYmd({ year, month, day })) return { kind: "needs-input-fix", reason: "invalid-date" };
  if (!Number.isInteger(hour) || hour < 0 || hour > 23 || !Number.isInteger(minute) || minute < 0 || minute > 59) return { kind: "needs-input-fix", reason: "invalid-time" };

  const wall = toMinutes(local);
  const readings: TaiwanClockReading[] = [];
  for (const seg of SEGMENTS) {
    const standard = wall - (seg.offset - TAIWAN_STANDARD_OFFSET_MINUTES);
    if (standard >= seg.start && standard < seg.end) readings.push({ standard: fromMinutes(standard), offsetMinutes: seg.offset });
  }
  if (readings.length === 1) return { kind: "resolved", ...readings[0]! };
  if (readings.length === 2) {
    // 區段依時間排序，先找到的就是先發生的
    return { kind: "needs-overlap-choice", earlier: readings[0]!, later: readings[1]! };
  }
  if (readings.length === 0) {
    // 空隙：找出跳過這個鐘點的那一筆轉換
    for (let i = 1; i < SEGMENTS.length; i++) {
      const prev = SEGMENTS[i - 1]!;
      const next = SEGMENTS[i]!;
      const from = next.start + (prev.offset - TAIWAN_STANDARD_OFFSET_MINUTES);
      const to = next.start + (next.offset - TAIWAN_STANDARD_OFFSET_MINUTES);
      if (wall >= from && wall < to) return { kind: "needs-input-fix", reason: "nonexistent-time", gap: { from: fromMinutes(from), to: fromMinutes(to), before: prev.offset, after: next.offset } };
    }
  }
  // 表的格式保證不會走到這裡（每個鐘點的解讀只有 0、1、2 種，且 0 種必定落在某個空隙）
  throw new Error(`台灣偏移表不一致：${year}-${month}-${day} ${hour}:${minute} 有 ${readings.length} 種解讀`);
}

export interface TaiwanBirthClockInput extends CivilMinute {
  /** 台灣城市 id（@ziwei/domain 的 TAIWAN_CITIES）；經度取自該城市 */
  cityId: string;
  lateZishi?: LateZishiRule;
  /** 只在鐘點重複時才讀；沒給而且鐘點重複，結果是 needs-overlap-choice */
  overlap?: OverlapChoice;
}

export type TaiwanBirthClockResult =
  | ({
      kind: "resolved";
      /** 排盤日與時辰支 */
      resolved: ResolvedBirthClock;
      solar: TrueSolarTimeResult;
      /** 換算用的 UTC+8 標準鐘點與當時的偏移 */
      reading: TaiwanClockReading;
      /** 鐘點重複時實際採用的選擇；不重複時不存在 */
      overlap?: OverlapChoice;
      longitude: number;
    })
  | Extract<TaiwanClockResult, { kind: "needs-overlap-choice" }>
  | { kind: "needs-input-fix"; reason: TaiwanInputFixReason | "unknown-city"; gap?: Extract<TaiwanClockResult, { kind: "needs-input-fix" }>["gap"] };

/** 台灣鐘點＋城市 → 排盤日與時辰支。先套台灣的歷史偏移，再以 UTC+8 與城市經度做真太陽時。 */
export function resolveTaiwanBirthClock(input: TaiwanBirthClockInput): TaiwanBirthClockResult {
  const city = taiwanCityById(input.cityId);
  if (city === undefined) return { kind: "needs-input-fix", reason: "unknown-city" };
  const clock = taiwanClockToStandard(input);
  if (clock.kind === "needs-input-fix") return clock;
  let reading: TaiwanClockReading;
  let overlap: OverlapChoice | undefined;
  if (clock.kind === "needs-overlap-choice") {
    if (input.overlap === undefined) return clock;
    overlap = input.overlap;
    reading = clock[overlap];
  } else {
    reading = { standard: clock.standard, offsetMinutes: clock.offsetMinutes };
  }
  const s = reading.standard;
  const { resolved, solar } = resolveBirthClock({
    year: s.year,
    month: s.month,
    day: s.day,
    clockHour: s.hour,
    clockMinute: s.minute,
    longitude: city.longitude,
    utcOffsetMinutes: TAIWAN_STANDARD_OFFSET_MINUTES,
    lateZishi: input.lateZishi ?? DEFAULT_LATE_ZISHI_RULE,
  });
  return { kind: "resolved", resolved, solar, reading, ...(overlap !== undefined ? { overlap } : {}), longitude: city.longitude };
}
