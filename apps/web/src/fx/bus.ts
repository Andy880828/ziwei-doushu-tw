// 命盤 → fx 的幾何出口（P6-W8）。BoardOverlay 把它量到的同一份幾何（measure() 的 cells，座標是相對
// .board-grid 的 CSS px）與 AI 註記交過來；fx 沒載入時沒有人訂閱，這裡只是存著。
// 這支檔案會被命盤頁與入口共用，只能放資料結構，不可 import engine.ts。
import type {BranchId} from '@ziwei/domain';

export interface FxRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface FxBoardSnapshot {
  cells: Partial<Record<BranchId, FxRect>>;
  /** 順序即編號；fresh＝使用者還沒看過（濕） */
  annotations: readonly {branch: BranchId; fresh: boolean}[];
  /** 聚焦的宮與最近一步是誰動的（P7-W8；null＝還沒人動過）。fx 比對前後：AI 換了聚焦就在那一格暈一次花青 */
  focus: {branch: BranchId; by: 'ai' | 'user' | null} | null;
  /**
   * 時間層（P7-W8）：key 是時間層本身（換一年、換一個大限都不同），mingBranch 是這一層命宮的格子（資料缺時 null）。
   * key 變了而且新舊命宮都在盤上，fx 就從舊命宮掃到新命宮；顏色跟著 focus.by（AI 花青、使用者焦墨）。
   */
  layer: {kind: 'natal' | 'decadal' | 'yearly' | 'childhood' | 'none'; mingBranch: BranchId | null; key: string};
}

const boards = new Map<SVGSVGElement, FxBoardSnapshot>();
const listeners = new Set<() => void>();
let queued = false;

/**
 * 更新（或以 null 移除）一張盤的快照。通知延到 microtask 才送：React 重跑 effect 時是「先清掉、再設回」，
 * 合併之後 fx 只看到最後的結果，不會把畫布拆掉重建；也保證 fx 讀 DOM 時這一輪的 commit 已經完成。
 */
export function exposeBoard(svg: SVGSVGElement, snapshot: FxBoardSnapshot | null): void {
  if (snapshot) boards.set(svg, snapshot);
  else boards.delete(svg);
  if (queued || listeners.size === 0) return;
  queued = true;
  queueMicrotask(() => {
    queued = false;
    for (const l of listeners) l();
  });
}

export function exposedBoards(): ReadonlyMap<SVGSVGElement, FxBoardSnapshot> {
  return boards;
}

export function onBoardsChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// ---- 安星順序的「跳過動畫」（P7-W10） ----
// fx 看 data-reveal 的變化，在星落下的位置落一滴淡墨；跳過是一次把剩下的星全部放出來，那一批不該每顆都落一滴。
// reveal.ts 在跳過時呼叫；fx 沒載入時沒人看，只是記一個時間。

let skippedAt = -Infinity;

export function noteRevealSkipped(): void {
  skippedAt = performance.now();
}

/** 最近一次跳過的時間（performance.now()；沒跳過過是 -Infinity） */
export function revealSkippedAt(): number {
  return skippedAt;
}
