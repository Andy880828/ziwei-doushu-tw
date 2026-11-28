// A2UI v1.0 命盤總覽的前端驗證與整理（P7-W7b）。A2UI 只當線上格式，渲染器是自己寫的（AGENTS.md「AG-UI」）。
//
// 官方渲染器對不在 catalog 裡的元件名完全靜默（P6-P1 實測），所以守門在這裡：渲染前每一段各自過 contracts 的
// overviewOperationsSchema（catalog id、七種元件名、各自的屬性、父子引用都在裡面）。
// 逐段驗證而不是整份驗：一段出現陌生元件或形狀不符，只有那一段不畫（記在 rejected 與 console.warn），其他段照常。
// 整份的外殼（不是兩個操作、catalog 不是總覽、沒有根元件）不符就整份不畫（回 null）。
import {
  OVERVIEW_CATALOG_ID,
  OVERVIEW_COMPONENTS,
  OVERVIEW_ROOT_ID,
  OVERVIEW_SECTIONS,
  overviewOperationsSchema,
} from '@ziwei/contracts';
import type {OverviewFact, OverviewSectionId, OverviewSectionState} from '@ziwei/contracts';
import {ALL_BRIGHTNESSES, TOPICS} from '@ziwei/domain';
import type {PalaceId, PalaceNamingId, TopicId} from '@ziwei/domain';
import {ganzhiName, palaceName, sihuaName, starName, wuxingJuName} from '../chart/labels';

export interface OverviewSectionModel {
  id: OverviewSectionId;
  state: OverviewSectionState;
  facts: OverviewFact[];
  prose: string | null;
  keywords: string[];
  points: string[];
  quotes: {unitKey: string; topic: TopicId; asOf: string}[];
}

export interface OverviewModel {
  surfaceId: string;
  asOf: string | null;
  sections: OverviewSectionModel[];
  /** 驗不過、沒有畫的段落（給開發者與測試看，不給使用者） */
  rejected: OverviewSectionId[];
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const sectionOrder = (id: OverviewSectionId): number => OVERVIEW_SECTIONS.findIndex((s) => s.id === id);

/** 段落標題：有主題的段落取 domain 的 TOPICS，year 段是流年（唯一決定點在這裡） */
export function sectionTitle(id: OverviewSectionId): string {
  const topic = OVERVIEW_SECTIONS.find((s) => s.id === id)?.topic ?? null;
  if (topic === null) return '今年運勢';
  return TOPICS.find((t) => t.id === topic)?.name ?? topic;
}

/**
 * 段落格（解讀欄「看解讀」的八格）的短名：格子窄、兩排四格，不放得下 sectionTitle 的四字全名。
 * 與 sectionTitle 同一處維護；用 Record 讓新增段落時漏填成為型別錯誤。
 */
export const SECTION_SHORT_NAME: Record<OverviewSectionId, string> = {
  overview: '命格',
  personality: '性格',
  career: '事業',
  wealth: '財運',
  love: '感情',
  health: '健康',
  year: '流年',
};
/** 段落格裡最後一格「宮位」（宮位詳情，不是總覽段落） */
export const PALACE_TAB_NAME = '宮位';
/** 段落格與它的面板的 id（aria-controls／aria-labelledby 的決定點；格子在 OverviewPanel、面板在 OverviewPanel 與 OverviewView） */
export const sectionTabId = (id: OverviewSectionId | 'palace'): string => `ov-tab-${id}`;
export const sectionPanelId = (id: OverviewSectionId | 'palace'): string => `ov-panel-${id}`;

/** 操作 → 總覽模型；外殼不符回 null。reason 只給開發者（console.warn），不給使用者 */
export function parseOverview(operations: unknown): OverviewModel | null {
  if (!Array.isArray(operations) || operations.length !== 2) {
    console.warn('A2UI 總覽不是兩個操作，沒有渲染');
    return null;
  }
  const [create, update] = operations as [unknown, unknown];
  const surface = isRecord(create) && isRecord(create.createSurface) ? create.createSurface : null;
  const uc = isRecord(update) && isRecord(update.updateComponents) ? update.updateComponents : null;
  if (surface === null || uc === null || surface.catalogId !== OVERVIEW_CATALOG_ID || !Array.isArray(uc.components)) {
    console.warn('A2UI 總覽的 catalog 或外殼不符，沒有渲染');
    return null;
  }
  const comps = uc.components.filter(isRecord);
  const byId = new Map(comps.map((c) => [String(c.id), c]));
  const root = byId.get(OVERVIEW_ROOT_ID);
  if (!root || root.component !== OVERVIEW_COMPONENTS.overview || !Array.isArray(root.children)) {
    console.warn('A2UI 總覽沒有根元件，沒有渲染');
    return null;
  }

  const sections: OverviewSectionModel[] = [];
  const rejected: OverviewSectionId[] = [];
  for (const sid of root.children) {
    const sec = byId.get(String(sid));
    const secName = isRecord(sec) ? String(sec.section) : String(sid);
    const kidIds = sec && Array.isArray(sec.children) ? sec.children : [];
    // 這一段單獨組成一份完整操作再驗：陌生元件、錯的屬性、缺的子元件都只讓這一段出局
    const candidate = [
      create,
      {...(update as object), updateComponents: {...uc, components: [{...root, children: [sid]}, ...(sec ? [sec] : []), ...kidIds.map((k) => byId.get(String(k))).filter((k) => k !== undefined)]}},
    ];
    const parsed = overviewOperationsSchema.safeParse(candidate);
    if (!parsed.success) {
      console.warn(`A2UI 總覽的「${secName}」段不符合 catalog，沒有渲染`, parsed.error.issues[0]?.message);
      rejected.push(secName as OverviewSectionId);
      continue;
    }
    const list = parsed.data[1].updateComponents.components;
    const s = list.find((c) => c.component === OVERVIEW_COMPONENTS.section);
    if (!s || s.component !== OVERVIEW_COMPONENTS.section) continue;
    const m: OverviewSectionModel = {id: s.section, state: s.state, facts: [], prose: null, keywords: [], points: [], quotes: []};
    const byKid = new Map(list.map((c) => [c.id, c]));
    for (const id of s.children) {
      const c = byKid.get(id);
      if (!c) continue;
      if (c.component === OVERVIEW_COMPONENTS.fact) {
        const {id: _id, component: _c, ...fact} = c;
        m.facts.push(fact as OverviewFact);
      } else if (c.component === OVERVIEW_COMPONENTS.prose) m.prose = c.text;
      else if (c.component === OVERVIEW_COMPONENTS.keyword) m.keywords.push(c.text);
      else if (c.component === OVERVIEW_COMPONENTS.point) m.points.push(c.text);
      else if (c.component === OVERVIEW_COMPONENTS.quote) m.quotes.push({unitKey: c.unitKey, topic: c.topic, asOf: c.asOf});
    }
    sections.push(m);
  }
  sections.sort((a, b) => sectionOrder(a.id) - sectionOrder(b.id));
  const rootAsOf = typeof root.asOf === 'string' ? root.asOf : null;
  return {surfaceId: String(surface.surfaceId), asOf: rootAsOf, sections, rejected};
}

/** 亮度名稱：含 v4 才有的「閒」，所以取 ALL_BRIGHTNESSES（同 chart/brightness.ts） */
const brightnessName = (id: OverviewFact extends infer F ? (F extends {brightness: infer B} ? NonNullable<B> : never) : never): string => ALL_BRIGHTNESSES.find((b) => b.id === id)?.name ?? id;

/** 盤面事實 → 顯示文字（事實本身不含文字，名稱一律取 domain） */
export function factText(naming: PalaceNamingId, f: OverviewFact): string {
  const pal = (p: PalaceId): string => palaceName(naming, p);
  switch (f.fact) {
    case 'star':
      return `${pal(f.palace)}　${starName(f.star)}${f.brightness === null ? '' : `（${brightnessName(f.brightness)}）`}`;
    case 'empty':
      return `${pal(f.palace)}沒有主星，借${pal(f.borrowedFrom)}的星`;
    case 'sihua':
      return `${pal(f.palace)}　${starName(f.star)}化${sihuaName(f.sihua)}`;
    case 'ju':
      return wuxingJuName(f.wuxingJu);
    case 'yearPillar':
      return `${f.year} 年　${ganzhiName(f.stem, f.branch)}年，虛歲 ${f.nominalAge}`;
    case 'yearMing':
      return `流年命宮落在${pal(f.palace)}`;
    case 'yearSihua':
      return `流年${starName(f.star)}化${sihuaName(f.sihua)}，${f.palace === null ? '不在本命盤上' : `落在${pal(f.palace)}`}`;
    case 'yearDecadal':
      return `所在大限：${pal(f.palace)}（${f.startAge}–${f.endAge} 歲）`;
  }
}

/** 點這一段時盤面要聚焦的宮位：第一個帶宮位的事實（流年段是流年命宮）；沒有就 null */
export function sectionFocusPalace(m: OverviewSectionModel): PalaceId | null {
  for (const f of m.facts) if ('palace' in f && f.palace !== null) return f.palace;
  return null;
}
