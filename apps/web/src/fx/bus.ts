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
