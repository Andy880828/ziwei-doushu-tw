// 給 AI 讀的命盤結構化內容。資料一律由後端以 chartFromBirth 從保存的出生輸入重算（不信任前端、不存排好的盤）。
//
// 這裡只「讀」引擎的輸出、換成 domain 的 id 與繁體名稱，不新增任何安星或四化規則：
//   - 宮名用設定組的慣用語（chartFromBirth 的 palaceNames）
//   - 星名、四化名、亮度名取自 @ziwei/domain；亮度與畫面同一套表（@ziwei/contracts 的 displayedBrightnessId，兩套表的值與命盤 DTO 同一個來源）
//   - 三方四正的宮序位移取自 @ziwei/knowledge 的 SINGLE_ROLES／GROUP_ROLES（全 repo 唯一一份）
//   - 時間層的天干與四化由引擎的 horoscope 算
import { displayedBrightnessId } from "@ziwei/contracts";
import {
  ALL_BRIGHTNESSES,
  BRANCHES,
  PALACES,
  SIHUA,
  STARS,
  STEMS,
  branchIndex,
  mod,
  stemIndex,
  type ChartProfileId,
  type PalaceId,
  type SihuaId,
  type StarId,
} from "@ziwei/domain";
import { CALENDAR_RANGE, brightnessOf, chartFromBirth, horoscope, natalSihua, type BirthInput, type NatalChart, type NatalPalace } from "@ziwei/engine";
import { GROUP_ROLES, SINGLE_ROLES } from "@ziwei/knowledge";
import { v4BrightnessOf } from "../charts/chart-dto.ts";

const SIHUA_NAME: Readonly<Record<SihuaId, string>> = Object.fromEntries(SIHUA.map((s) => [s.id, s.name])) as Record<SihuaId, string>;
const BRIGHTNESS_NAME = new Map<string, string>(ALL_BRIGHTNESSES.map((b) => [b.id, b.name]));
/** 畫面顯示的那一套亮度的名稱；undefined＝那一套表在這一格沒有亮度 */
function brightnessNameAt(id: StarId, branchIdx: number): string | undefined {
  const b = displayedBrightnessId({ brightnessUpstream: brightnessOf(id, branchIdx)?.id ?? null, brightnessV4: v4BrightnessOf(id, branchIdx) });
  return b === null ? undefined : BRIGHTNESS_NAME.get(b);
}
const STEM_NAME = (i: number): string => STEMS[i]!.name;
const BRANCH_NAME = (i: number): string => BRANCHES[i]!.name;

/** 三方四正的成員角色（本宮、兩個三合、對宮）與各自的宮序位移。 */
const SANFANG_OFFSETS: readonly number[] = (() => {
  const group = GROUP_ROLES.find((g) => g.id === "sf");
  if (!group) throw new Error("@ziwei/knowledge 的 GROUP_ROLES 沒有 sf（三方四正）");
  return group.members.map((m) => {
    const role = SINGLE_ROLES.find((r) => r.id === m);
    if (!role) throw new Error(`@ziwei/knowledge 的 SINGLE_ROLES 沒有 ${m}`);
    return role.offset;
  });
})();

export interface ChartContext {
  chartId: string;
  profile: ChartProfileId;
  chart: NatalChart;
  palaceNames: Readonly<Record<PalaceId, string>>;
  /** 流年可選的範圍（農曆年序號，含頭尾）：出生那一年到曆法資料表的最後一年，最多 120 年 */
  yearRange: { min: number; max: number };
  /** 大限序號的上限（不含）：chart.decadal.sequence.length */
  decadalCount: number;
}

export type ChartContextResult = { kind: "ok"; ctx: ChartContext } | { kind: "unchartable"; reason: string };

/** 從保存的出生輸入重算命盤。輸入在保存時驗過排得出盤；排不出來代表引擎改了規則，回 unchartable 讓呼叫端回報。 */
export function buildChartContext(chartId: string, birth: BirthInput, profile: ChartProfileId): ChartContextResult {
  const r = chartFromBirth(birth, profile);
  if (r.kind !== "chart") return { kind: "unchartable", reason: r.kind === "needs-input-fix" ? r.reason : r.kind };
  const birthYear = r.chart.basis.lunarYear;
  return {
    kind: "ok",
    ctx: {
      chartId,
      profile,
      chart: r.chart,
      palaceNames: r.palaceNames,
      yearRange: { min: birthYear, max: Math.min(birthYear + 119, CALENDAR_RANGE.last[0] - 1) },
      decadalCount: r.chart.decadal.sequence.length,
    },
  };
}

const palaceById = (ctx: ChartContext, id: PalaceId): NatalPalace => {
  const p = ctx.chart.palaces.find((x) => x.palace.id === id);
  if (!p) throw new Error(`命盤沒有宮位 ${id}`);
  return p;
};
const palaceByOrder = (ctx: ChartContext, order: number): NatalPalace => ctx.chart.palaces[mod(order, 12)]!;
const palaceByBranch = (ctx: ChartContext, branch: number): NatalPalace => {
  const p = ctx.chart.palaces.find((x) => branchIndex(x.branch.id) === branch);
  if (!p) throw new Error(`命盤沒有地支 ${branch} 的宮位`);
  return p;
};
const palaceOfStar = (ctx: ChartContext, star: StarId): NatalPalace | null => ctx.chart.palaces.find((p) => p.stars.includes(star)) ?? null;

interface PalaceRef {
  palace: PalaceId;
  name: string;
}
const ref = (ctx: ChartContext, p: NatalPalace): PalaceRef => ({ palace: p.palace.id, name: ctx.palaceNames[p.palace.id] });

/** 三方四正：本宮、兩個三合宮、對宮（順序同 GROUP_ROLES 的 sf）。 */
export function sanfangOf(ctx: ChartContext, id: PalaceId): PalaceRef[] {
  const base = palaceById(ctx, id).order;
  return SANFANG_OFFSETS.map((off) => ref(ctx, palaceByOrder(ctx, base + off)));
}

/** 某宮宮干飛出的四化：化什麼 → 哪顆星 → 落在哪一宮（星不在盤上時 palace 為 null）。 */
export function flyingSihua(ctx: ChartContext, from: PalaceId, only: readonly SihuaId[]): { sihua: SihuaId; sihuaName: string; star: StarId; starName: string; lands: PalaceRef | null }[] {
  const p = palaceById(ctx, from);
  const byStar = natalSihua(stemIndex(p.stem.id));
  const out = [];
  for (const s of SIHUA) {
    if (!only.includes(s.id)) continue;
    const star = (Object.entries(byStar) as [StarId, SihuaId][]).find(([, h]) => h === s.id)?.[0];
    if (!star) continue;
    const lands = palaceOfStar(ctx, star);
    out.push({ sihua: s.id, sihuaName: s.name, star, starName: STARS[star].name, lands: lands ? ref(ctx, lands) : null });
  }
  return out;
}

/** 本命盤的結構化內容（給 read_chart 工具）。 */
export function natalView(ctx: ChartContext): unknown {
  const c = ctx.chart;
  return {
    命主: c.frame.mingZhu.name,
    身主: c.frame.shenZhu.name,
    五行局: c.frame.wuxingJu.name,
    陰陽男女: c.frame.yinyangGender.name,
    出生農曆年: c.basis.lunarYear,
    生年四化: (Object.entries(c.sihua) as [StarId, SihuaId][]).map(([star, h]) => {
      const at = palaceOfStar(ctx, star);
      return { sihua: h, 名稱: `${STARS[star].name}化${SIHUA_NAME[h]}`, 落宮: at ? ref(ctx, at) : null };
    }),
    大限: c.decadal.sequence.map((d, i) => ({ decadalIndex: i, 虛歲: `${d.startAge}–${d.endAge}`, ...ref(ctx, palaceByOrder(ctx, d.order)) })),
    十二宮: c.palaces.map((p) => ({
      ...ref(ctx, p),
      干支: `${p.stem.name}${p.branch.name}`,
      ...(p.isMing ? { 命宮: true } : {}),
      ...(p.isShen ? { 身宮: true } : {}),
      ...(p.isEmpty && p.borrowedFromOrder !== undefined ? { 空宮借對宮: ref(ctx, palaceByOrder(ctx, p.borrowedFromOrder)) } : {}),
      大限虛歲: `${p.decadal.startAge}–${p.decadal.endAge}`,
      星曜: p.stars.map((id) => {
        const b = brightnessNameAt(id, branchIndex(p.branch.id));
        const h = c.sihua[id];
        return { id, 名稱: STARS[id].name, 類別: STARS[id].category, ...(b ? { 亮度: b } : {}), ...(h ? { 生年四化: SIHUA_NAME[h] } : {}) };
      }),
    })),
  };
}

export type YearViewResult = { kind: "ok"; view: unknown } | { kind: "out-of-range" };

/** 某個流年的時間層（給 read_year 工具）：虛歲、所屬大限、流年命宮與流年四化、大限四化。 */
export function yearView(ctx: ChartContext, year: number): YearViewResult {
  if (!Number.isInteger(year) || year < ctx.yearRange.min || year > ctx.yearRange.max) return { kind: "out-of-range" };
  const h = horoscope(ctx.chart, { year, month: 1, isLeapMonth: false, day: 1, hourBranchIndex: 0 });
  const transforms = (t: Readonly<Record<SihuaId, StarId>>): unknown[] =>
    SIHUA.map((s) => {
      const star = t[s.id];
      const at = palaceOfStar(ctx, star);
      return { sihua: s.id, 名稱: `${STARS[star].name}化${s.name}`, 落宮: at ? ref(ctx, at) : null };
    });
  return {
    kind: "ok",
    view: {
      流年: year,
      流年干支: `${STEM_NAME(h.yearly.stemIndex)}${BRANCH_NAME(h.yearly.branchIndex)}`,
      虛歲: year - ctx.chart.basis.lunarYear + 1,
      流年命宮在本命的: ref(ctx, palaceByBranch(ctx, h.yearly.branchIndex)),
      流年四化: transforms(h.yearly.transforms),
      大限:
        h.decadal === null
          ? null
          : { decadalIndex: h.decadalIndex, 大限命宮在本命的: ref(ctx, palaceByBranch(ctx, h.decadal.branchIndex)), 宮干: STEM_NAME(h.decadal.stemIndex), 大限四化: transforms(h.decadal.transforms) },
      童限: h.childhood === null ? null : { 童限命宮在本命的: ref(ctx, palaceByBranch(ctx, h.childhood.branchIndex)), 童限四化: transforms(h.childhood.transforms) },
    },
  };
}

export const PALACE_IDS = PALACES.map((p) => p.id) as [PalaceId, ...PalaceId[]];
export const SIHUA_IDS = SIHUA.map((s) => s.id) as [SihuaId, ...SihuaId[]];
