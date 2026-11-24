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
  /** ui-state 沒有的一種，見檔頭 */
  | {layer: 'childhood'};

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
   * 缺席與空陣列同義：沒有註記。暫時是選填，因為 test/agent-chat.test.ts（W7 的檔）還用沒有這一欄的字面值，
   * W7 改寫那支測試時把這裡改成必填。
   */
  annotations?: readonly PalaceId[];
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
  const prev = state.annotations ?? [];
  if (prev.length === next.length && prev.every((p, i) => p === next[i])) return state;
  return {...state, annotations: next};
}

/** 某一宮的註記編號（從 1 起）；沒有註記回 null */
export function annotationNumber(state: BoardState, palace: PalaceId): number | null {
  const i = (state.annotations ?? []).indexOf(palace);
  return i < 0 ? null : i + 1;
}

/** 分頁 → 時間層。DTO 沒有這一層的資料時回 null（分頁要停用並寫出原因，見 tabAvailability）。 */
export function timeLayerForTab(tab: TimeLayerTabId, layers: TimeLayersDto): BoardTimeLayer | null {
  if (tab === 'natal') return {layer: 'natal'};
  if (layers.kind !== 'resolved') return null;
  if (tab === 'yearly') return {layer: 'yearly', year: layers.yearly.year};
  if (layers.decadal !== null) return {layer: 'decadal', decadalIndex: layers.decadal.index};
  if (layers.childhood !== null) return {layer: 'childhood'};
  return null;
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
 * 時間層 → 畫面要畫的那一層。DTO 只帶「今天」所在的大限與流年；狀態指向別的大限或年份時（P4-4 由 AI 切換），
 * 明白寫出還沒接上，不拿今天的資料冒充。
 */
export function resolveLayerView(layer: BoardTimeLayer, layers: TimeLayersDto): LayerView {
  if (layer.layer === 'natal') return {kind: 'natal'};
  if (layers.kind !== 'resolved') return {kind: 'none', message: '這次排盤沒有帶入今天的日期，算不出大限與流年。請回到排盤頁重新送出。'};
  if (layer.layer === 'yearly') {
    return layers.yearly.year === layer.year
      ? layerViewOf({kind: 'yearly', yearly: layers.yearly})
      : {kind: 'none', message: `農曆 ${layer.year} 年的流年尚未接上：排盤結果只帶今天所在的流年（農曆 ${layers.yearly.year} 年）。`};
  }
  if (layer.layer === 'childhood') {
    return layers.childhood !== null ? layerViewOf({kind: 'childhood', childhood: layers.childhood}) : {kind: 'none', message: '今天不在童限內。'};
  }
  return layers.decadal !== null && layers.decadal.index === layer.decadalIndex
    ? layerViewOf({kind: 'decadal', decadal: layers.decadal})
    : {kind: 'none', message: `第 ${layer.decadalIndex + 1} 個大限尚未接上：排盤結果只帶今天所在的大限。`};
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
