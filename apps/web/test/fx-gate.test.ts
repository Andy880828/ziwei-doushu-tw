// fx 層的能力閘門（P6-W8）：閘門不成立時，延遲載入的 shader chunk（src/fx/engine.ts）根本不可以被 import。
// 用 engine 模組的 mock factory 記錄「被載入了幾次」，量的是真的動態 import，不是 mountFx 有沒有被叫。
// vi.mock 的 factory 結果會被快取（resetModules 也不重跑），所以每個案例在 beforeEach 以 vi.doMock 重新登記、
// 並重設模組快取，factory 才會在該案例裡重新計數。
import {existsSync, readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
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

// 閘門不成立時（減少動態、省流量、沒有 WebGL2）engine 不會被下載，紙紋只能靠 CSS 的靜態後備（P7-W5）。
// 這個檔在 jsdom 環境（import.meta.url 不是 file:，路徑用 __dirname）。jsdom 不算 mask，所以這裡守的是「規則與檔案在」：後備規則不可依附 fx 才有的 data-fx-paper／--fx-paper-grain，
// 後備貼圖要存在、是 WebP，像素邊長等於 --paper-grain-size（shader 的週期跟著它，不同就會錯位或糊掉）。
describe('靜態後備紙紋（閘門不成立仍有紙紋）', () => {
  const css = readFileSync(resolve(__dirname, '../src/styles/base.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({selector: (m[1] ?? '').trim(), body: m[2] ?? ''}));
  const prop = (body: string, name: string) => new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*([^;]+)`).exec(body)?.[1]?.trim();

  it('base.css 有不依附 fx 的紙紋規則，蓋到全站與命盤，遮罩預設是 public/ 裡的貼圖', () => {
    const grain = rules.filter((r) => prop(r.body, 'mask-image') !== undefined && r.selector.includes('::before'));
    expect(grain.length, '空跑防護：應該找得到紙紋規則').toBeGreaterThan(0);
    const selectors = grain.flatMap((r) => r.selector.split(',').map((x) => x.trim()));
    expect(selectors).toEqual(expect.arrayContaining(['.site::before', '.board::before']));
    for (const r of grain) {
      expect(r.selector, '後備規則不可只在 fx 載入後才成立').not.toMatch(/data-fx-paper/);
      const mask = prop(r.body, 'mask-image')!;
      // fx 的貼圖只是覆寫；沒有它時 var() 要退回靜態檔
      const fallback = /var\(--fx-paper-grain\s*,\s*url\(['"]?\/([^'")]+)['"]?\)\s*\)/.exec(mask);
      expect(fallback, `mask-image 要以靜態貼圖當 var() 的後備：${mask}`).not.toBeNull();
      const file = resolve(__dirname, '../public', fallback![1]!);
      expect(existsSync(file), file).toBe(true);
      // 墨色取主題變數，不寫死色碼
      expect(prop(r.body, 'background-color')).toMatch(/var\(--ziwei-ink-3\)/);
      expect(r.body).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgb\(|oklch\(/);
    }
  });

  it('後備貼圖是用現在的 PAPER_FS 產生的（sha256 與 PAPER_TILE_SOURCE_SHA256 相同）', async () => {
    const {PAPER_FS, PAPER_TILE_SOURCE_SHA256} = await import('../src/fx/shaders');
    expect(PAPER_TILE_SOURCE_SHA256, '空跑防護：常數要是 64 位十六進位').toMatch(/^[0-9a-f]{64}$/);
    const sha = createHash('sha256').update(PAPER_FS).digest('hex');
    expect(sha, '改了 PAPER_FS 要跑 pnpm --filter @ziwei/web fx:paper-tile 重產貼圖').toBe(PAPER_TILE_SOURCE_SHA256);
  });

  it('後備貼圖是 WebP，像素邊長等於 --paper-grain-size', () => {
    const root = rules.find((r) => r.selector === ':root' && prop(r.body, '--paper-grain-size') !== undefined);
    expect(root, '空跑防護：:root 要宣告 --paper-grain-size').toBeDefined();
    const size = /^(\d+)px$/.exec(prop(root!.body, '--paper-grain-size')!);
    expect(size).not.toBeNull();
    const buf = readFileSync(resolve(__dirname, '../public/paper-grain.webp'));
    expect(buf.toString('ascii', 0, 4)).toBe('RIFF');
    expect(buf.toString('ascii', 8, 12)).toBe('WEBP');
    const chunk = buf.toString('ascii', 12, 16);
    let w = 0;
    let h = 0;
    if (chunk === 'VP8X') {
      w = 1 + buf.readUIntLE(24, 3);
      h = 1 + buf.readUIntLE(27, 3);
    } else if (chunk === 'VP8 ') {
      w = buf.readUInt16LE(26) & 0x3fff;
      h = buf.readUInt16LE(28) & 0x3fff;
    } else if (chunk === 'VP8L') {
      const bits = buf.readUInt32LE(21);
      w = (bits & 0x3fff) + 1;
      h = ((bits >> 14) & 0x3fff) + 1;
    }
    expect([w, h]).toEqual([Number(size![1]), Number(size![1])]);
  });
});

// ---- P7-W10：安星順序的播放條件與總長（A0 審計 O6）、換頁與亮暗的墨色過場 ----

describe('安星順序：總長、同一分頁只播一次、減少動態', () => {
  const FAST = 175;
  const MEDIUM = 410;
  const SLOW = 975;
  beforeEach(() => {
    // jsdom 沒有 Astryx 的主題變數：照 tempo 1.4 下實際的值設上
    document.documentElement.style.setProperty('--duration-fast', `${FAST}ms`);
    document.documentElement.style.setProperty('--duration-medium', `${MEDIUM}ms`);
    document.documentElement.style.setProperty('--duration-slow', `${SLOW}ms`);
  });
  afterEach(() => {
    for (const n of ['--duration-fast', '--duration-medium', '--duration-slow']) document.documentElement.style.removeProperty(n);
    window.sessionStorage.clear();
  });

  async function loadReveal() {
    const reveal = await import('../src/chart/reveal');
    const {CHART} = await import('./fixture');
    const {renderHook} = await import('@testing-library/react');
    reveal.resetRevealPlayedInTab();
    return {reveal, CHART, renderHook};
  }

  it('第一次自動播放；最後一顆星淡入完（含宮序錯開）在 4 秒內，留 1 秒給排盤請求與換頁', async () => {
    setup({});
    const {reveal, CHART, renderHook} = await loadReveal();
    vi.useFakeTimers();
    const h = renderHook(() => reveal.useReveal(CHART, false, () => undefined));
    expect(h.result.current.state.playing).toBe(true);
    let elapsed = 0;
    while (h.result.current.state.playing && elapsed < 30_000) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(25);
      });
      elapsed += 25;
    }
    expect(h.result.current.state.playing, '空跑防護：要真的播完').toBe(false);
    expect(h.result.current.steps.length, '空跑防護：夾具要有五步').toBe(5);
    // 最後一步出現的時間＝結束前一個 dwell；之後還有淡入（medium）與宮序錯開（最多 11 × fast / 4）
    const lastStepShown = elapsed - SLOW * reveal.REVEAL_DWELL_FACTOR;
    const settled = lastStepShown + MEDIUM + (11 * FAST) / 4;
    expect(settled).toBeLessThanOrEqual(4000);
    h.unmount();
  });

  it('同一分頁第二次起不播（換一張盤也一樣）；重播仍可以', async () => {
    setup({});
    const {reveal, CHART, renderHook} = await loadReveal();
    const first = renderHook(() => reveal.useReveal(CHART, false, () => undefined));
    expect(first.result.current.state.playing).toBe(true);
    act(() => first.result.current.skip());
    expect(first.result.current.state.playing).toBe(false);
    first.unmount();
    expect(window.sessionStorage.getItem('ziwei.reveal-played')).toBe('1');
    const other = {...CHART, birth: {...CHART.birth, hourBranch: 'zi' as const}};
    const second = renderHook(() => reveal.useReveal(other, false, () => undefined));
    expect(second.result.current.state.playing).toBe(false);
    act(() => second.result.current.replay());
    expect(second.result.current.state.playing).toBe(true);
    second.unmount();
  });

  it('減少動態效果：第一次也直接是完成狀態', async () => {
    setup({reducedMotion: true});
    const {reveal, CHART, renderHook} = await loadReveal();
    const h = renderHook(() => reveal.useReveal(CHART, false, () => undefined));
    expect(h.result.current.state.playing).toBe(false);
    h.unmount();
  });

  it('跳過動畫會通知 fx（那一批放出來的星不落墨）', async () => {
    setup({});
    const {reveal, CHART, renderHook} = await loadReveal();
    const bus = await import('../src/fx/bus');
    const before = bus.revealSkippedAt();
    const h = renderHook(() => reveal.useReveal(CHART, false, () => undefined));
    act(() => h.result.current.skip());
    expect(bus.revealSkippedAt()).toBeGreaterThan(before);
    h.unmount();
  });
});

describe('換頁與亮暗的墨色過場（View Transitions）', () => {
  afterEach(() => {
    Reflect.deleteProperty(document, 'startViewTransition');
    delete document.documentElement.dataset.inkVt;
  });

  function stubViewTransition() {
    let finish: () => void = () => undefined;
    const finished = new Promise<void>((r) => {
      finish = r;
    });
    const start = vi.fn((update: () => void) => {
      update();
      return {ready: Promise.resolve(), updateCallbackDone: Promise.resolve(), finished};
    });
    Object.defineProperty(document, 'startViewTransition', {value: start, configurable: true, writable: true});
    return {start, finish: () => finish()};
  }

  it('瀏覽器不支援：直接更新，不留標記', async () => {
    setup({});
    const {inkTransition} = await import('../src/fx/transition');
    const update = vi.fn();
    inkTransition('page', update);
    expect(update).toHaveBeenCalledTimes(1);
    expect(document.documentElement.dataset.inkVt).toBeUndefined();
  });

  it('減少動態效果：支援也不啟動過場，直接更新', async () => {
    setup({reducedMotion: true});
    const vt = stubViewTransition();
    const {inkTransition} = await import('../src/fx/transition');
    const update = vi.fn();
    inkTransition('theme', update);
    expect(vt.start).not.toHaveBeenCalled();
    expect(update).toHaveBeenCalledTimes(1);
  });

  it('對照組：支援時在過場裡更新，期間 <html> 帶著種類與化開的半徑，結束後清掉', async () => {
    setup({});
    const vt = stubViewTransition();
    const {inkTransition} = await import('../src/fx/transition');
    const update = vi.fn();
    inkTransition('theme', update);
    expect(vt.start).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledTimes(1);
    const root = document.documentElement;
    expect(root.dataset.inkVt).toBe('theme');
    expect(root.style.getPropertyValue('--ink-r-end')).toMatch(/^\d+px$/);
    vt.finish();
    await flush();
    expect(root.dataset.inkVt).toBeUndefined();
    expect(root.style.getPropertyValue('--ink-r-end')).toBe('');
  });
});
