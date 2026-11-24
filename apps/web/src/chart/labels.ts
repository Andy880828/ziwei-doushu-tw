// 命盤畫面的顯示文字：DTO 只帶 @ziwei/domain 的 id，這裡把 id 換成畫面上的字。
// 前端所有「id → 顯示名」都經過這個檔案；元件裡不手寫星名、宮名、干支、四化的字面值。
import {
  BRANCHES,
  BRIGHTNESSES,
  CHART_PROFILES,
  PALACE_NAMES,
  SIHUA,
  STARS,
  STEMS,
  taiwanCityById,
  WUXING_JU,
  YINYANG_GENDERS,
} from '@ziwei/domain';
import type {
  BranchId,
  BrightnessId,
  ChartProfileId,
  PalaceId,
  PalaceNamingId,
  SihuaId,
  StarId,
  StemId,
  WuxingJuId,
  YinyangGenderId,
} from '@ziwei/domain';

const nameOf = <T extends {readonly id: string; readonly name: string}>(items: readonly T[]) => {
  const map = new Map<string, string>(items.map((i) => [i.id, i.name]));
  return (id: T['id']): string => {
    const name = map.get(id);
    // DTO 已經由 zod 驗過列舉，走到這裡表示 domain 與 contracts 不同步，是程式錯誤
    if (name === undefined) throw new Error(`labels: domain 找不到 id ${JSON.stringify(id)}`);
    return name;
  };
};

export const branchName: (id: BranchId) => string = nameOf(BRANCHES);
export const stemName: (id: StemId) => string = nameOf(STEMS);
export const brightnessName: (id: BrightnessId) => string = nameOf(BRIGHTNESSES);
export const sihuaName: (id: SihuaId) => string = nameOf(SIHUA);
export const wuxingJuName: (id: WuxingJuId) => string = nameOf(WUXING_JU);
export const yinyangGenderName: (id: YinyangGenderId) => string = nameOf(YINYANG_GENDERS);
/** 排法（設定組）在畫面上的名稱：domain 的 CHART_PROFILES.name 是唯一決定點（使用者用語「台灣慣用／古籍原樣」） */
export const profileName: (id: ChartProfileId) => string = nameOf(CHART_PROFILES);

export const starName = (id: StarId): string => STARS[id].name;

/** 宮名：依 DTO 的 palaceNaming 取 domain 的 PALACE_NAMES，原樣顯示（domain 的格式是只有命宮帶「宮」字）。 */
export function palaceName(naming: PalaceNamingId, palace: PalaceId): string {
  return PALACE_NAMES[naming][palace];
}

/** 宮名的完整稱呼（給 aria-label 與說明文字）：「財帛宮」「命宮」 */
export function palaceFullName(naming: PalaceNamingId, palace: PalaceId): string {
  const name = palaceName(naming, palace);
  return name.endsWith('宮') ? name : `${name}宮`;
}

/** 四化的完整稱呼：「化祿」 */
export const sihuaFullName = (id: SihuaId): string => `化${sihuaName(id)}`;

export const ganzhiName = (stem: StemId, branch: BranchId): string => stemName(stem) + branchName(branch);

const LUNAR_MONTH_NAMES = ['正月', '二月', '三月', '四月', '五月', '六月', '七月', '八月', '九月', '十月', '十一月', '十二月'] as const;
const CN_DIGITS = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九'] as const;

/** 農曆月名（1–12）：正月 … 十二月 */
export function lunarMonthName(month: number): string {
  const name = LUNAR_MONTH_NAMES[month - 1];
  if (name === undefined) throw new Error(`labels: 農曆月份超出範圍 ${month}`);
  return name;
}

/** 農曆日名（1–30）：初一 … 初十、十一 … 二十、廿一 … 三十 */
export function lunarDayName(day: number): string {
  if (!Number.isInteger(day) || day < 1 || day > 30) throw new Error(`labels: 農曆日期超出範圍 ${day}`);
  if (day <= 10) return `初${day === 10 ? '十' : CN_DIGITS[day]}`;
  if (day < 20) return `十${CN_DIGITS[day - 10]}`;
  if (day === 20) return '二十';
  if (day < 30) return `廿${CN_DIGITS[day - 20]}`;
  return '三十';
}

/** 出生當時的時制（UTC 偏移，分鐘）→ 白話：台灣標準時間是 UTC+8；其他值只會是日光節約或日治時期的日本時間（A0 審計 W5） */
export function clockZoneLabel(minutes: number): string {
  if (minutes === 480) return '台灣標準時間';
  const diff = (minutes - 480) / 60;
  return `當時有日光節約或日本時間（${diff > 0 ? '快' : '慢'} ${Math.abs(diff)} 小時）`;
}

export const pad2 = (n: number): string => String(n).padStart(2, '0');
export const clockLabel = (hour: number, minute: number): string => `${pad2(hour)}:${pad2(minute)}`;
export const ymdLabel = (d: {year: number; month: number; day: number}): string => `${d.year} 年 ${d.month} 月 ${d.day} 日`;

/** 縣市名；查不到（舊資料或前後端不同步）就明白寫出來，不補預設城市 */
export const cityName = (id: string): string => taiwanCityById(id)?.name ?? `不認得的縣市（${id}）`;
