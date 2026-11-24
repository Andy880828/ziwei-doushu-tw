// 前端這一側的 AG-UI 共享狀態（線上格式）。形狀照後端 apps/api/src/agent/ui-state.ts 的 UiState；
// 畫面上的狀態是 chart/board-state.ts 的 BoardState，兩者只差 chartId 與「童限」。
//
// 童限（P4-4 決定）：後端的 UiTimeLayer 沒有童限，這裡**不補後端**，童限只是前端本地的畫面狀態：
//   - 後端的時間層必須是 domain TIME_LAYERS 的子集（ui-state.ts 用 satisfies 守住），domain 沒有童限，要補得先改 domain；
//   - AI 的 set_time_layer 工具的 enum 直接取自後端的 UI_TIME_LAYERS，補了就等於讓 AI 能切到童限，但工具沒有童限的處理；
//   - 童限只出現在虛歲還沒到第一個大限的盤（幼童），自己問 AI 的使用者很少碰到。
// 所以畫面在童限時，送給後端的時間層是「本命」（toWire），畫面上明白寫出 AI 看的是本命（見 ChatPanel）。
// 後端在一輪之中送回的狀態用「逐欄比對上一份」合併（mergeWire）：後端沒動的欄位保留畫面上的值，童限因此不會被本命蓋掉；
// 後端真的切了時間層，就照後端的。
//
// 出處卡（sourceCard）不是命盤的畫面狀態：只有主題、asOf 與單元 id，由對話面板另外保存（use-agent-chat），
// 卡片內容拿這些 id 打 GET /charts/:id/sources 取（SourceCards）。形狀的唯一決定點是 @ziwei/contracts 的 sourceCardStateSchema。
import {sourceCardStateSchema} from '@ziwei/contracts';
import type {SourceCardState} from '@ziwei/contracts';
import {PALACES, SIHUA} from '@ziwei/domain';
import type {PalaceId, SihuaId} from '@ziwei/domain';
import type {BoardState} from '../chart/board-state';

export type WireTimeLayer = {layer: 'natal'} | {layer: 'decadal'; decadalIndex: number} | {layer: 'yearly'; year: number};

export interface WireState {
  chartId: string;
  timeLayer: WireTimeLayer;
  focusPalace: PalaceId | null;
  sihuaPath: {fromPalace: PalaceId; sihua: SihuaId[]} | null;
  sanfang: PalaceId | null;
  sourceCard: SourceCardState | null;
}

/** 合併時逐欄比對的欄位（chartId 不進畫面狀態） */
const BOARD_FIELDS = ['timeLayer', 'focusPalace', 'sihuaPath', 'sanfang'] as const satisfies readonly (keyof WireState & keyof BoardState)[];

/** 畫面狀態 → 送給後端的 state。童限送本命（見檔頭）。 */
export function toWire(board: BoardState, chartId: string, sourceCard: SourceCardState | null): WireState {
  const timeLayer: WireTimeLayer = board.timeLayer.layer === 'childhood' ? {layer: 'natal'} : board.timeLayer;
  return {chartId, timeLayer, focusPalace: board.focusPalace, sihuaPath: board.sihuaPath, sanfang: board.sanfang, sourceCard};
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isPalace = (v: unknown): v is PalaceId => typeof v === 'string' && PALACES.some((p) => p.id === v);
const isSihua = (v: unknown): v is SihuaId => typeof v === 'string' && SIHUA.some((s) => s.id === v);

function timeLayerOf(raw: unknown): WireTimeLayer | null {
  if (!isRecord(raw)) return null;
  if (raw.layer === 'natal') return {layer: 'natal'};
  if (raw.layer === 'decadal' && Number.isInteger(raw.decadalIndex)) return {layer: 'decadal', decadalIndex: raw.decadalIndex as number};
  if (raw.layer === 'yearly' && Number.isInteger(raw.year)) return {layer: 'yearly', year: raw.year as number};
  return null;
}

/**
 * 後端送來的 state（STATE_SNAPSHOT 或套用 STATE_DELTA 之後的整份）。後端已經驗過，但這裡仍是跨邊界的輸入：
 * 形狀不對就回 null，呼叫端不套用（不把半懂的狀態畫上盤）。
 */
export function parseWire(raw: unknown): WireState | null {
  if (!isRecord(raw) || typeof raw.chartId !== 'string') return null;
  const timeLayer = timeLayerOf(raw.timeLayer);
  if (!timeLayer) return null;
  if (!(raw.focusPalace === null || isPalace(raw.focusPalace))) return null;
  if (!(raw.sanfang === null || isPalace(raw.sanfang))) return null;
  let sihuaPath: WireState['sihuaPath'] = null;
  if (raw.sihuaPath !== null) {
    const p = raw.sihuaPath;
    if (!isRecord(p) || !isPalace(p.fromPalace) || !Array.isArray(p.sihua) || !p.sihua.every(isSihua)) return null;
    sihuaPath = {fromPalace: p.fromPalace, sihua: p.sihua};
  }
  let sourceCard: SourceCardState | null = null;
  if (raw.sourceCard !== null) {
    const c = sourceCardStateSchema.safeParse(raw.sourceCard);
    if (!c.success) return null;
    sourceCard = c.data;
  }
  return {chartId: raw.chartId, timeLayer, focusPalace: raw.focusPalace, sihuaPath, sanfang: raw.sanfang, sourceCard};
}

export const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * 把後端的新狀態合併進畫面：只套用「跟上一份後端狀態不同」的欄位，其餘保留畫面現在的值。
 * 這樣使用者在這一輪之中自己點的宮位不會被沒動到那一欄的 delta 蓋掉，童限也不會被代理的本命蓋掉。
 */
export function mergeWire(board: BoardState, prev: WireState, next: WireState): BoardState {
  let out = board;
  for (const k of BOARD_FIELDS) {
    if (same(prev[k], next[k])) continue;
    out = {...out, [k]: next[k]};
  }
  return out;
}
