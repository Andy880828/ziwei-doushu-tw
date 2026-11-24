// fx 層的能力閘門（P6-W8）。這支檔案在入口 chunk 裡，所以只放判斷與排程，shader 全在延遲載入的 engine.ts。
//
// 閘門不成立時不下載 fx chunk（AGENTS.md「前端」：shaders 套件那一條），畫面就是 W5 的靜態 SVG／CSS。
// 順序是先查不花成本的設定（減少動態、省流量），最後才建一個 WebGL2 context 試試看。

/** 閘門擋下的原因。只給測試與除錯看，畫面上不顯示（靜態畫面本身就是完整的） */
export type FxBlock = 'reduced-motion' | 'save-data' | 'no-webgl2';

export interface FxEnv {
  reducedMotion(): boolean;
  saveData(): boolean;
  webgl2(): boolean;
}

interface NetworkInformationLike {
  saveData?: boolean;
}

const media = (q: string): boolean => typeof window.matchMedia === 'function' && window.matchMedia(q).matches;

export const browserEnv: FxEnv = {
  reducedMotion: () => media('(prefers-reduced-motion: reduce)'),
  saveData: () => (navigator as Navigator & {connection?: NetworkInformationLike}).connection?.saveData === true || media('(prefers-reduced-data: reduce)'),
  webgl2: () => {
    if (typeof WebGL2RenderingContext !== 'function') return false;
    // failIfMajorPerformanceCaveat：軟體繪圖（沒有 GPU 時的 SwiftShader 之類）也算不成立，寧可靜態
    const gl = document.createElement('canvas').getContext('webgl2', {failIfMajorPerformanceCaveat: true});
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  },
};

export function fxBlock(env: FxEnv = browserEnv): FxBlock | null {
  if (env.reducedMotion()) return 'reduced-motion';
  if (env.saveData()) return 'save-data';
  if (!env.webgl2()) return 'no-webgl2';
  return null;
}

type Idle = (run: () => void) => () => void;

/** 第一個畫面畫完、瀏覽器閒置時才下載 fx（裝飾不該跟首屏搶頻寬） */
const whenIdle: Idle = (run) => {
  if (typeof window.requestIdleCallback === 'function') {
    const id = window.requestIdleCallback(run, {timeout: 3000});
    return () => window.cancelIdleCallback(id);
  }
  const id = setTimeout(run, 1000);
  return () => clearTimeout(id);
};

export interface StartFxDeps {
  env?: FxEnv;
  idle?: Idle;
  load?: () => Promise<{mountFx: () => () => void}>;
}

/**
 * 閘門成立才排程下載並掛上 fx；回傳的函式取消排程或卸下 fx。
 * 下載或初始化失敗只寫 console、維持靜態畫面（裝飾失敗不該讓使用者看到錯誤）。
 */
export function startFx({env = browserEnv, idle = whenIdle, load = () => import('./engine')}: StartFxDeps = {}): () => void {
  if (fxBlock(env) !== null) return () => undefined;
  let stop: (() => void) | null = null;
  let cancelled = false;
  const cancelIdle = idle(() => {
    load()
      .then((m) => {
        if (cancelled) return;
        stop = m.mountFx();
      })
      .catch((err: unknown) => console.warn('fx：延遲載入的 shader chunk 下載或初始化失敗，維持靜態畫面', err));
  });
  return () => {
    cancelled = true;
    cancelIdle();
    stop?.();
  };
}
