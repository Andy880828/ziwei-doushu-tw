// fx 層的能力閘門（P6-W8）：閘門不成立時，延遲載入的 shader chunk（src/fx/engine.ts）根本不可以被 import。
// 用 engine 模組的 mock factory 記錄「被載入了幾次」，量的是真的動態 import，不是 mountFx 有沒有被叫。
// vi.mock 的 factory 結果會被快取（resetModules 也不重跑），所以每個案例在 beforeEach 以 vi.doMock 重新登記、
// 並重設模組快取，factory 才會在該案例裡重新計數。
import {createElement} from 'react';
import {act, render} from '@testing-library/react';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

const engine = {imported: 0, mounted: 0, stopped: 0};
const engineFactory = () => {
  engine.imported++;
  return {
    mountFx: () => {
      engine.mounted++;
      return () => {
        engine.stopped++;
      };
    },
  };
};

const runNow = (run: () => void) => {
  run();
  return () => undefined;
};

interface Setup {
  reducedMotion?: boolean;
  reducedData?: boolean;
  saveData?: boolean;
  /** undefined：沒有 WebGL2RenderingContext（jsdom 的原狀）；true／false：有建構子，getContext 取不取得到 */
  webgl2?: boolean;
}

const getContext = vi.fn();

function setup({reducedMotion = false, reducedData = false, saveData, webgl2}: Setup): void {
  vi.stubGlobal('matchMedia', (q: string) => ({
    matches: (q.includes('prefers-reduced-motion') && reducedMotion) || (q.includes('prefers-reduced-data') && reducedData),
    media: q,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  if (saveData !== undefined) Object.defineProperty(navigator, 'connection', {value: {saveData}, configurable: true});
  if (webgl2 !== undefined) {
    vi.stubGlobal('WebGL2RenderingContext', function WebGL2RenderingContext() {});
    getContext.mockImplementation((kind: string) => (kind === 'webgl2' && webgl2 ? {getExtension: () => ({loseContext: () => undefined})} : null));
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(getContext as never);
  }
}

async function flush(): Promise<void> {
  for (let i = 0; i < 5; i++) await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
}

beforeEach(() => {
  vi.resetModules();
  vi.doMock('../src/fx/engine', engineFactory);
  engine.imported = engine.mounted = engine.stopped = 0;
  getContext.mockReset();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
  Reflect.deleteProperty(navigator, 'connection');
});

describe('fx 能力閘門', () => {
  it('沒有 WebGL2（jsdom 原狀）：擋下，engine 沒被 import', async () => {
    setup({});
    const {fxBlock, startFx} = await import('../src/fx/gate');
    expect(fxBlock()).toBe('no-webgl2');
    startFx({idle: runNow});
    await flush();
    expect(engine.imported).toBe(0);
  });

  it('有建構子但取不到 context（GPU 被封鎖、軟體繪圖）：擋下，engine 沒被 import', async () => {
    setup({webgl2: false});
    const {fxBlock, startFx} = await import('../src/fx/gate');
    expect(fxBlock()).toBe('no-webgl2');
    startFx({idle: runNow});
    await flush();
    expect(engine.imported).toBe(0);
    // 要求的是不接受效能大打折扣的 context
    expect(getContext).toHaveBeenCalledWith('webgl2', {failIfMajorPerformanceCaveat: true});
  });

  it('減少動態效果：擋下，engine 沒被 import，也不必建 WebGL context 試', async () => {
    setup({reducedMotion: true, webgl2: true});
    const {fxBlock, startFx} = await import('../src/fx/gate');
    expect(fxBlock()).toBe('reduced-motion');
    startFx({idle: runNow});
    await flush();
    expect(engine.imported).toBe(0);
    expect(getContext).not.toHaveBeenCalled();
  });

  it('省流量（navigator.connection.saveData）：擋下，engine 沒被 import', async () => {
    setup({saveData: true, webgl2: true});
    const {fxBlock, startFx} = await import('../src/fx/gate');
    expect(fxBlock()).toBe('save-data');
    startFx({idle: runNow});
    await flush();
    expect(engine.imported).toBe(0);
  });

  it('省流量（prefers-reduced-data）：擋下，engine 沒被 import', async () => {
    setup({reducedData: true, webgl2: true});
    const {fxBlock, startFx} = await import('../src/fx/gate');
    expect(fxBlock()).toBe('save-data');
    startFx({idle: runNow});
    await flush();
    expect(engine.imported).toBe(0);
  });

  it('對照組：三個條件都成立才 import 並掛上；卸下時 fx 跟著卸', async () => {
    setup({saveData: false, webgl2: true});
    const {fxBlock, startFx} = await import('../src/fx/gate');
    expect(fxBlock()).toBeNull();
    const stop = startFx({idle: runNow});
    await flush();
    expect(engine.imported).toBe(1);
    expect(engine.mounted).toBe(1);
    stop();
    expect(engine.stopped).toBe(1);
  });

  it('閒置之前就卸下（換頁、StrictMode 的重跑）：不 import', async () => {
    setup({webgl2: true});
    const {startFx} = await import('../src/fx/gate');
    let pending: (() => void) | null = null;
    const stop = startFx({
      idle: (run) => {
        pending = run;
        return () => {
          pending = null;
        };
      },
    });
    stop();
    expect(pending).toBeNull();
    await flush();
    expect(engine.imported).toBe(0);
  });

  // FxLayer 用預設的排程（jsdom 沒有 requestIdleCallback，退到 1 秒的 setTimeout）：假時鐘推過排程，
  // 再換回真時鐘等模組真的載入（動態 import 是真的非同步 I/O，假時鐘推不動）
  async function mountLayerAndWait(): Promise<() => void> {
    vi.useFakeTimers();
    const {FxLayer} = await import('../src/fx/FxLayer');
    const r = render(createElement(FxLayer));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    vi.useRealTimers();
    await new Promise((res) => setTimeout(res, 200));
    return () => r.unmount();
  }

  it('App 掛的 FxLayer：條件不成立時，過了閒置時間也沒有 import', async () => {
    setup({reducedMotion: true, webgl2: true});
    const unmount = await mountLayerAndWait();
    expect(engine.imported).toBe(0);
    unmount();
  });

  it('App 掛的 FxLayer（對照組）：條件成立時在閒置後 import 並掛上，卸下時跟著卸', async () => {
    setup({webgl2: true});
    const unmount = await mountLayerAndWait();
    expect(engine.imported).toBe(1);
    expect(engine.mounted).toBe(1);
    unmount();
    expect(engine.stopped).toBe(1);
  });
});
