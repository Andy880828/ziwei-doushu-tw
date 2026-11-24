// 命盤的視覺狀態：聚焦宮位、四化路徑、三方四正、時間層。
// 形狀照 AG-UI 共享狀態 apps/api/src/agent/ui-state.ts 的 UiState（P4-4 會讓 AI 透過同一組欄位指盤），
// 這裡只缺 chartId：匿名排盤沒有命盤 id，P4-4 接上帳號後由外層補上。前端不另外發明一套狀態。
//
// 唯一的差異是時間層多一個 {layer: 'childhood'}：ui-state 的 UiTimeLayer 沒有童限，但 DTO 有童限、
// P4-2 的「大限」分頁在童限期間顯示童限。P4-4 要決定 ui-state 補上童限，或童限不讓 AI 切換。
//
// 本檔只有純函式（不碰 DOM），狀態轉換的單元測試在 test/board-state.test.ts。
import {SIHUA} from '@ziwei/domain';
import type {BranchId, PalaceId, SihuaId} from '@ziwei/domain';
import type {ChartDto, TimeLayersDto} from '@ziwei/contracts';
import {layerViewOf} from './time-layers';
import type {LayerView, TimeLayerTabId} from './time-layers';

export type BoardTimeLayer =
  | {layer: 'natal'}
  | {layer: 'decadal'; decadalIndex: number}
  | {layer: 'yearly'; year: number}
  /** ui-state 沒有的一種，見檔頭。year＝看的是哪一個流年的童限層（童限期間每一年各有一份，DTO 的 years[].childhood） */
  | {layer: 'childhood'; year: number};

export interface BoardState {
  timeLayer: BoardTimeLayer;
  focusPalace: PalaceId | null;
  /** 畫面上的四化路徑：起點宮位、畫哪幾種化（依 domain SIHUA 的順序） */
  sihuaPath: {fromPalace: PalaceId; sihua: SihuaId[]} | null;
  /** 點亮哪一宮的三方四正 */
  sanfang: PalaceId | null;
  /**
   * AI 註記（P6-W5）：AI 這一次講到的宮位，陣列順序就是盤上的編號（從 1 起），不重複。
   * 純前端欄位，不進 wire（ui-state.ts 的 toWire 不送、mergeWire 不碰）；資料由 W7 從最新一張小結卡填入。
   * 空陣列＝沒有註記。
   */
  annotations: readonly PalaceId[];
  /**
   * 最近一次盤面變化是誰動的（P7-W8）：盤邊那一行文案與 AI 指盤的花青外框都從這裡讀。純前端欄位，不進 wire。
   * 只有 use-agent-chat 的 onWireState 套用的變化標成 'ai'（markMove）；其餘一律由 applyUserUpdate 標成 'user'。
   * 沒有這個欄位＝還沒有人動過盤（剛打開）。
   */
  move?: BoardMove;
}

export type BoardMover = 'ai' | 'user';

/** 會被標成「有人動了盤」的欄位：就是 AG-UI 共享狀態的四個盤面欄位（annotations 不算，它跟著小結卡走） */
export const MOVE_FIELDS = ['timeLayer', 'focusPalace', 'sihuaPath', 'sanfang'] as const satisfies readonly (keyof BoardState)[];
export type MoveSnapshot = Pick<BoardState, (typeof MOVE_FIELDS)[number]>;

export interface BoardMove {
  by: BoardMover;
  /** 每動一次加一：同樣的內容連動兩次（例如 AI 先後兩次聚焦同一宮之間夾了別的動作）也分得出是新的一步 */
  seq: number;
  /** 動之前的四個欄位：盤邊文案比對前後，說出這一步動了什麼（pointer.ts） */
  before: MoveSnapshot;
}

const sameField = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** 四個盤面欄位裡哪些變了（順序同 MOVE_FIELDS） */
export function changedFields(before: MoveSnapshot, after: MoveSnapshot): (typeof MOVE_FIELDS)[number][] {
  return MOVE_FIELDS.filter((k) => !sameField(before[k], after[k]));
}

/** 標記一次變化是誰動的。四個盤面欄位都沒變（例如只換了註記）就原樣回傳，不算一步。 */
export function markMove(before: BoardState, after: BoardState, by: BoardMover): BoardState {
  if (changedFields(before, after).length === 0) return after;
  const snap: MoveSnapshot = {timeLayer: before.timeLayer, focusPalace: before.focusPalace, sihuaPath: before.sihuaPath, sanfang: before.sanfang};
  return {...after, move: {by, seq: (before.move?.seq ?? 0) + 1, before: snap}};
}

/**
 * 畫面上所有「使用者自己動」的入口共用的更新器（ChartViewScreen 包在 setBoard 外面）：
 * 更新已經自己標過誰動的（AI 的 onWireState 先標了 'ai'）就照原樣；沒標過的變化標成 'user'。
 */
export function applyUserUpdate(state: BoardState, update: BoardState | ((s: BoardState) => BoardState)): BoardState {
  const next = typeof update === 'function' ? update(state) : update;
  return next.move !== state.move ? next : markMove(state, next, 'user');
}

export const ALL_SIHUA: SihuaId[] = SIHUA.map((s) => s.id);

/** 命宮的宮位 id 一定是 PALACES 的第一個（命宮）；從 DTO 找 isMing 那一格，不寫死 id */
const mingPalaceId = (chart: ChartDto): PalaceId => {
  const ming = chart.palaces.find((p) => p.isMing);
  if (!ming) throw new Error('board-state: DTO 沒有命宮');
  return ming.palace;
};

export const palaceAt = (chart: ChartDto, branch: BranchId): PalaceId => {
  const p = chart.palaces.find((x) => x.branch === branch);
  if (!p) throw new Error(`board-state: DTO 沒有 ${branch} 宮`);
  return p.palace;
};

export const branchOf = (chart: ChartDto, palace: PalaceId): BranchId => {
  const p = chart.palaces.find((x) => x.palace === palace);
  if (!p) throw new Error(`board-state: DTO 沒有 ${palace}`);
  return p.branch;
};

export function defaultBoardState(chart: ChartDto): BoardState {
  return {timeLayer: {layer: 'natal'}, focusPalace: mingPalaceId(chart), sihuaPath: null, sanfang: null, annotations: []};
}

/** 換上一組 AI 註記（順序＝編號；重複的宮只留第一次出現的位置）。內容相同時回傳原狀態，避免多畫一次。 */
export function setAnnotations(state: BoardState, palaces: readonly PalaceId[]): BoardState {
  const next = [...new Set(palaces)];
  const prev = state.annotations;
  if (prev.length === next.length && prev.every((p, i) => p === next[i])) return state;
  return {...state, annotations: next};
}

/** 某一宮的註記編號（從 1 起）；沒有註記回 null */
export function annotationNumber(state: BoardState, palace: PalaceId): number | null {
  const i = state.annotations.indexOf(palace);
  return i < 0 ? null : i + 1;
}

/** 分頁 → 時間層。DTO 沒有這一層的資料時回 null（分頁要停用並寫出原因，見 tabAvailability）。 */
export function timeLayerForTab(tab: TimeLayerTabId, layers: TimeLayersDto): BoardTimeLayer | null {
  if (tab === 'natal') return {layer: 'natal'};
  if (layers.kind !== 'resolved') return null;
  if (tab === 'yearly') return {layer: 'yearly', year: layers.yearly.year};
  if (layers.decadal !== null) return {layer: 'decadal', decadalIndex: layers.decadal.index};
  const child = childhoodYear(layers);
  if (layers.childhood !== null && child !== null) return {layer: 'childhood', year: child};
  return null;
}

type ResolvedLayers = Extract<TimeLayersDto, {kind: 'resolved'}>;

/** 點「童限」該看哪一年：優先今天所在的流年，其次範圍內第一個在童限的年份；範圍內沒有童限資料回 null */
export function childhoodYear(layers: TimeLayersDto): number | null {
  if (layers.kind !== 'resolved') return null;
  const today = layers.years.find((y) => y.year === layers.yearly.year);
  if (today?.childhood) return today.year;
  return layers.years.find((y) => y.childhood !== null)?.year ?? null;
}

/** 某一年的流年能不能看；不能看時給原因（畫面照抄顯示）。資料只查 DTO 的 years，前端不推算 */
export function yearAvailability(layers: ResolvedLayers, year: number): {ok: true} | {ok: false; reason: string} {
  if (layers.years.some((y) => y.year === year)) return {ok: true};
  const {min, max} = layers.yearRange;
  if (year < min) return {ok: false, reason: `農曆 ${year} 年在出生之前，看不了；最早能看農曆 ${min} 年。`};
  if (year > max) {
    return max - min + 1 >= 120
      ? {ok: false, reason: `流年只看到出生後 120 年（農曆 ${max} 年），再後面看不了。`}
      : {ok: false, reason: `農曆 ${max + 1} 年以後超出曆法表，看不了；最晚能看農曆 ${max} 年。`};
  }
  return {ok: false, reason: `農曆 ${year} 年超出曆法表，看不了。`};
}

/** 時間層 → 分頁（童限顯示在「大限」分頁） */
export function tabOf(layer: BoardTimeLayer): TimeLayerTabId {
  return layer.layer === 'childhood' ? 'decadal' : layer.layer;
}

/** 分頁能不能選；不能選時給原因（畫面照抄顯示） */
export function tabAvailability(tab: TimeLayerTabId, layers: TimeLayersDto): {ok: true} | {ok: false; reason: string} {
  if (timeLayerForTab(tab, layers) !== null) return {ok: true};
  if (layers.kind === 'needs-as-of') return {ok: false, reason: '這次排盤沒有帶入今天的日期，算不出大限與流年。請回到排盤頁重新送出。'};
  return {
    ok: false,
    reason: layers.nominalAge <= 0 ? `今天還在出生之前（虛歲 ${layers.nominalAge}），沒有大限。` : `虛歲 ${layers.nominalAge} 已超過最後一個大限。`,
  };
}

/**
 * 時間層 → 畫面要畫的那一層。大限查 DTO 的 decadals（12 筆）、流年與童限查 years；查不到時明白寫出原因，不拿今天的資料冒充。
 */
export function resolveLayerView(layer: BoardTimeLayer, layers: TimeLayersDto): LayerView {
  if (layer.layer === 'natal') return {kind: 'natal'};
  if (layers.kind !== 'resolved') return {kind: 'none', message: '這次排盤沒有帶入今天的日期，算不出大限與流年。請回到排盤頁重新送出。'};
  if (layer.layer === 'yearly') {
    const y = layers.years.find((x) => x.year === layer.year);
    if (y) return layerViewOf({kind: 'yearly', yearly: y});
    const a = yearAvailability(layers, layer.year);
    return {kind: 'none', message: a.ok ? `農曆 ${layer.year} 年沒有流年資料。` : a.reason};
  }
  if (layer.layer === 'childhood') {
    const c = layers.years.find((x) => x.year === layer.year)?.childhood ?? null;
    return c !== null ? layerViewOf({kind: 'childhood', childhood: c}) : {kind: 'none', message: `農曆 ${layer.year} 年不在童限內。`};
  }
  const d = layers.decadals.find((x) => x.index === layer.decadalIndex);
  return d ? layerViewOf({kind: 'decadal', decadal: d}) : {kind: 'none', message: `沒有第 ${layer.decadalIndex + 1} 個大限（共 ${layers.decadals.length} 個）。`};
}

/** 這一層的命宮在哪一格（本命＝命宮；資料缺的層回 null） */
export function layerMingBranch(chart: ChartDto, view: LayerView): BranchId | null {
  if (view.kind === 'active') return view.palaceBranch;
  if (view.kind === 'natal') return branchOf(chart, mingPalaceId(chart));
  return null;
}

// ---- 狀態轉換 ----
// 規則：三方四正與四化路徑「打開」時跟著聚焦宮位走；切換時間層時聚焦移到該層命宮（讓人看出命宮移到哪裡），
// 打開中的三方四正與四化路徑也跟著移過去。

/** 聚焦某一宮（點選、Tab、方向鍵）。打開中的三方四正、四化路徑改以這一宮為本宮／起點。 */
export function focusPalace(state: BoardState, palace: PalaceId): BoardState {
  if (state.focusPalace === palace && (state.sanfang === null || state.sanfang === palace) && (state.sihuaPath === null || state.sihuaPath.fromPalace === palace)) return state;
  return {
    ...state,
    focusPalace: palace,
    sanfang: state.sanfang === null ? null : palace,
    sihuaPath: state.sihuaPath === null ? null : {...state.sihuaPath, fromPalace: palace},
  };
}

/** 打開／關閉三方四正（以聚焦的宮為本宮；沒有聚焦就用命宮） */
export function toggleSanfang(state: BoardState, chart: ChartDto): BoardState {
  if (state.sanfang !== null) return {...state, sanfang: null};
  return {...state, sanfang: state.focusPalace ?? mingPalaceId(chart)};
}

/** 打開／關閉四化路徑（起點＝聚焦的宮；四種化全畫） */
export function toggleSihuaPath(state: BoardState, chart: ChartDto): BoardState {
  if (state.sihuaPath !== null) return {...state, sihuaPath: null};
  return {...state, sihuaPath: {fromPalace: state.focusPalace ?? mingPalaceId(chart), sihua: [...ALL_SIHUA]}};
}

/** 切換時間層：聚焦移到該層命宮；打開中的三方四正與四化路徑跟著移。資料缺的層不移動聚焦。 */
export function selectTimeLayer(state: BoardState, layer: BoardTimeLayer, chart: ChartDto, layers: TimeLayersDto): BoardState {
  const ming = layerMingBranch(chart, resolveLayerView(layer, layers));
  const next = {...state, timeLayer: layer};
  return ming === null ? next : focusPalace(next, palaceAt(chart, ming));
}
