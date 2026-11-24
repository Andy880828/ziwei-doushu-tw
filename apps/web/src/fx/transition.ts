// 換頁與亮暗切換的墨色過場（P7-W10）：View Transitions（document.startViewTransition）。
//
// 為什麼不放進延遲載入的 fx chunk：過場是 CSS 動畫（base.css 的 ::view-transition-*），不用 WebGL，
// 這支只有判斷與一個呼叫；放進 fx chunk 反而要等它下載完才有過場。
// 不支援（舊瀏覽器）或開了「減少動態效果」就直接切換，不做任何替代動畫。
// 過場期間畫面是兩張快照，結束後一律回到真的 DOM；語義與焦點都不經過這裡（焦點由 App 在換頁後搬）。
import {flushSync} from 'react-dom';

export type InkTransitionKind = 'page' | 'theme';

interface ViewTransitionLike {
  ready: Promise<void>;
  updateCallbackDone: Promise<void>;
  finished: Promise<void>;
}
type StartViewTransition = (update: () => void) => ViewTransitionLike;

const reducedMotion = (): boolean => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** 可以做過場嗎（給 App 判斷要不要等畫面程式下載完才切） */
export function canInkTransition(): boolean {
  return typeof (document as Document & {startViewTransition?: unknown}).startViewTransition === 'function' && !reducedMotion() && !document.hidden;
}

/** 最近一次指標按下的位置：亮暗切換的墨從那裡化開（鍵盤操作時改用焦點元素的中心） */
let lastPointer: {x: number; y: number} | null = null;
let listening = false;
function trackPointer(): void {
  if (listening) return;
  listening = true;
  window.addEventListener(
    'pointerdown',
    (e) => {
      lastPointer = {x: e.clientX, y: e.clientY};
    },
    {capture: true, passive: true},
  );
}
if (typeof window !== 'undefined') trackPointer();

function originOf(): {x: number; y: number} {
  const el = document.activeElement;
  if (el instanceof HTMLElement && el !== document.body) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) return {x: r.left + r.width / 2, y: r.top + r.height / 2};
  }
  return lastPointer ?? {x: window.innerWidth, y: 0};
}

let generation = 0;

/**
 * 以墨色過場套用一次畫面更新。update 是一般的 React setState：支援過場時在 flushSync 裡跑（快照前後要是同步的 DOM），
 * 不支援時直接呼叫。過場結束（或被下一次過場打斷）就清掉 <html> 上的標記。
 */
export function inkTransition(kind: InkTransitionKind, update: () => void): void {
  if (!canInkTransition()) {
    update();
    return;
  }
  const root = document.documentElement;
  const gen = ++generation;
  root.dataset.inkVt = kind;
  if (kind === 'theme') {
    const {x, y} = originOf();
    // 墨要化到最遠的那個角
    const r = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
    root.style.setProperty('--ink-x', `${x}px`);
    root.style.setProperty('--ink-y', `${y}px`);
    root.style.setProperty('--ink-r-end', `${Math.ceil(r)}px`);
  }
  const start = (document as Document & {startViewTransition: StartViewTransition}).startViewTransition.bind(document);
  const vt = start(() => flushSync(update));
  // 被下一次過場打斷（或快照失敗）時 ready 會 reject；那只代表這次沒有動畫，DOM 一樣更新了，不是錯誤
  vt.ready.catch(() => undefined);
  vt.updateCallbackDone.catch((err: unknown) => console.error('換頁／亮暗過場：畫面更新本身失敗', err));
  vt.finished
    .catch(() => undefined)
    .finally(() => {
      if (gen !== generation) return;
      delete root.dataset.inkVt;
      root.style.removeProperty('--ink-x');
      root.style.removeProperty('--ink-y');
      root.style.removeProperty('--ink-r-end');
    });
}
