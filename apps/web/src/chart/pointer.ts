// 盤邊一行（P7-W8）：盤面最近一次變化「誰動的、動了什麼」，給使用者一眼看出 AI 現在在看哪裡、盤為什麼在動。
// 由 BoardState.move（動之前的四個欄位）與現在的狀態比出來，純函式、不碰 DOM；畫面在 ChartViewScreen 的 BoardPointer。
//
// 一步裡同時變了好幾個欄位時只說最有資訊的一件，優先序：四化路徑 → 三方四正 → 時間層 → 聚焦。
// 理由：四化路徑與三方四正打開時聚焦本來就跟著移（board-state 的 focusPalace），說「聚焦某宮」是多餘的；
// 切時間層時聚焦也會跟著移到該層命宮，所以時間層排在聚焦前面。
// 全部都是「收起」（欄位變成 null）時才說「收起標示」。宮名一律取 DTO 的 palaceNaming（labels.ts）。
import type {PalaceId} from '@ziwei/domain';
import type {ChartDto, TimeLayersDto} from '@ziwei/contracts';
import {branchOf, changedFields, resolveLayerView} from './board-state';
import type {BoardMover, BoardState} from './board-state';
import {palaceFullName, sihuaName} from './labels';
import {sanfangOf} from './relations';

export type PointerKind = 'sihua' | 'sanfang' | 'layer' | 'focus' | 'clear';

/** 優先序的唯一決定點（測試對調它會紅） */
export const POINTER_PRIORITY: readonly Exclude<PointerKind, 'clear'>[] = ['sihua', 'sanfang', 'layer', 'focus'];

export interface PointerLine {
  kind: PointerKind;
  by: BoardMover;
  /** 第幾步（BoardMove.seq）：同樣的文字連出現兩次時，畫面用它重新落墨 */
  seq: number;
  text: string;
}

const FIELD_OF = {sihua: 'sihuaPath', sanfang: 'sanfang', layer: 'timeLayer', focus: 'focusPalace'} as const;

function layerText(state: BoardState, layers: TimeLayersDto, chart: ChartDto): string {
  if (state.timeLayer.layer === 'natal') return '回到本命盤';
  const view = resolveLayerView(state.timeLayer, layers);
  if (view.kind !== 'active') return view.kind === 'none' ? view.message : '回到本命盤';
  const ming = chart.palaces.find((p) => p.branch === view.palaceBranch);
  const where = ming ? `，${view.mingLabel}在${palaceFullName(chart.palaceNaming, ming.palace)}` : '';
  return view.layer === 'yearly' ? `切到流年（${view.summary}）${where}` : `切到${view.summary}${where}`;
}

/** 最近一次變化的一行文案；還沒有人動過盤、或這一步沒有可說的（不該發生）回 null */
export function pointerLine(chart: ChartDto, layers: TimeLayersDto, state: BoardState): PointerLine | null {
  const move = state.move;
  if (!move) return null;
  const changed = new Set(changedFields(move.before, state));
  const name = (p: PalaceId) => palaceFullName(chart.palaceNaming, p);
  const line = (kind: PointerKind, text: string): PointerLine => ({kind, by: move.by, seq: move.seq, text});
  for (const kind of POINTER_PRIORITY) {
    const field = FIELD_OF[kind];
    if (!changed.has(field)) continue;
    if (kind === 'layer') return line(kind, layerText(state, layers, chart));
    if (kind === 'sihua' && state.sihuaPath) return line(kind, `${name(state.sihuaPath.fromPalace)}的四化路徑：${state.sihuaPath.sihua.map(sihuaName).join('、')}`);
    if (kind === 'sanfang' && state.sanfang) {
      const sf = sanfangOf(chart, branchOf(chart, state.sanfang));
      const at = (b: typeof sf.self) => name(chart.palaces.find((p) => p.branch === b)!.palace);
      return line(kind, `${at(sf.self)}的三方四正：三合${at(sf.trines[0])}、${at(sf.trines[1])}，對宮${at(sf.opposite)}`);
    }
    if (kind === 'focus' && state.focusPalace) return line(kind, `聚焦${name(state.focusPalace)}`);
  }
  return changed.size > 0 ? line('clear', '收起標示') : null;
}

/** 誰動的：畫面上的稱呼（AI 用花青、使用者用濃墨，見 chart-page.css 的 .board-pointer） */
export const MOVER_LABEL: Readonly<Record<BoardMover, string>> = {ai: 'AI', user: '你'};
