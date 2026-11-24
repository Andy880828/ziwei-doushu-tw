// P7-W8 AI 指盤看得見：盤邊一行（pointer.ts）、誰動的（board-state 的 markMove／applyUserUpdate、use-agent-chat 的 onWireState）、
// 指盤節奏（createWirePacer）、註記層的花青外框與四化線起筆（BoardOverlay）。
import {useCallback, useState} from 'react';
import type {Dispatch, SetStateAction} from 'react';
import {act, cleanup, render, renderHook} from '@testing-library/react';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {SIHUA} from '@ziwei/domain';
import type {BranchId} from '@ziwei/domain';
import {applyUserUpdate, defaultBoardState, focusPalace, markMove, selectTimeLayer, toggleSanfang} from '../src/chart/board-state';
import type {BoardState} from '../src/chart/board-state';
import {MOVER_LABEL, pointerLine} from '../src/chart/pointer';
import {palaceFullName} from '../src/chart/labels';
import {applyAiWire, createWirePacer, useAgentChat} from '../src/agent/use-agent-chat';
import {emptyChat} from '../src/agent/chat-state';
import {toWire} from '../src/agent/ui-state';
import type {WireState} from '../src/agent/ui-state';
import {ChartBoard, BRANCH_CELLS} from '../src/chart/ChartBoard';
import {layerView} from '../src/chart/time-layers';
import {TID, tid} from '../src/testids';
import {CHART, CHART_CLASSIC, TIME_LAYERS} from './fixture';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const base = defaultBoardState(CHART);
const ming = CHART.palaces.find((p) => p.isMing)!.palace;
const name = (p: Parameters<typeof palaceFullName>[1], chart = CHART) => palaceFullName(chart.palaceNaming, p);

describe('盤邊一行：由「動之前」與現在比出來', () => {
  it('還沒人動過盤：沒有文案；只換註記不算一步', () => {
    expect(pointerLine(CHART, TIME_LAYERS, base)).toBeNull();
    expect(markMove(base, {...base, annotations: ['caibo']}, 'ai').move).toBeUndefined();
  });

  it('優先序：四化路徑 → 三方四正 → 時間層 → 聚焦（同一步變了好幾欄只說最前面那件）', () => {
    const all = markMove(base, {...base, focusPalace: 'caibo', sanfang: 'caibo', sihuaPath: {fromPalace: 'caibo', sihua: ['lu', 'ji']}, timeLayer: {layer: 'yearly', year: 2026}}, 'ai');
    expect(pointerLine(CHART, TIME_LAYERS, all)).toMatchObject({kind: 'sihua', text: `${name('caibo')}的四化路徑：祿、忌`});
    const sf = markMove(base, {...base, focusPalace: 'caibo', sanfang: 'caibo', timeLayer: {layer: 'yearly', year: 2026}}, 'ai');
    expect(pointerLine(CHART, TIME_LAYERS, sf)?.kind).toBe('sanfang');
    const layer = markMove(base, {...base, focusPalace: 'caibo', timeLayer: {layer: 'yearly', year: 2026}}, 'ai');
    expect(pointerLine(CHART, TIME_LAYERS, layer)?.kind).toBe('layer');
    const focus = markMove(base, {...base, focusPalace: 'caibo'}, 'ai');
    expect(pointerLine(CHART, TIME_LAYERS, focus)).toMatchObject({kind: 'focus', by: 'ai', text: `聚焦${name('caibo')}`});
  });

  it('三方四正與時間層的文案寫出宮名（取 DTO 的 palaceNaming：古籍宮名的盤就用古籍宮名）', () => {
    const s = markMove(base, toggleSanfang(base, CHART), 'user');
    const t = pointerLine(CHART, TIME_LAYERS, s)!;
    expect(t.text.startsWith(`${name(ming)}的三方四正：三合`)).toBe(true);
    const classic = pointerLine(CHART_CLASSIC, TIME_LAYERS, s)!;
    expect(classic.text.startsWith(`${name(ming, CHART_CLASSIC)}的三方四正`)).toBe(true);
    if (TIME_LAYERS.kind !== 'resolved' || TIME_LAYERS.decadal === null) throw new Error('fixture 應該落在大限內');
    const d = selectTimeLayer(base, {layer: 'decadal', decadalIndex: TIME_LAYERS.decadal.index}, CHART, TIME_LAYERS);
    const lt = pointerLine(CHART, TIME_LAYERS, markMove(base, d, 'user'))!;
    expect(lt.kind).toBe('layer');
    expect(lt.text).toMatch(new RegExp(`^切到第 ${TIME_LAYERS.decadal.index + 1} 個大限.*大限命宮在${name(d.focusPalace!)}$`));
    const back = pointerLine(CHART, TIME_LAYERS, markMove(d, selectTimeLayer(d, {layer: 'natal'}, CHART, TIME_LAYERS), 'user'))!;
    expect(back.text).toBe('回到本命盤');
  });

  it('全部收起時說「收起標示」；誰動的稱呼只有一個決定點', () => {
    const on = {...base, sanfang: 'caibo' as const, focusPalace: 'caibo' as const};
    expect(pointerLine(CHART, TIME_LAYERS, markMove(on, {...on, sanfang: null, focusPalace: null}, 'ai'))).toMatchObject({kind: 'clear', text: '收起標示'});
    expect(MOVER_LABEL).toEqual({ai: 'AI', user: '你'});
  });
});

describe('誰動的：只有 onWireState 套用的變化是 AI', () => {
  it('applyUserUpdate：沒標過的變化一律是使用者；AI 先標過的照原樣；每一步 seq 加一', () => {
    const u = applyUserUpdate(base, (s) => focusPalace(s, 'caibo'));
    expect(u.move).toMatchObject({by: 'user', seq: 1, before: {focusPalace: ming}});
    const sent = toWire(u, 'c1');
    const a = applyUserUpdate(u, (s) => applyAiWire(s, sent, {...sent, sanfang: 'guanlu'}));
    expect(a.move).toMatchObject({by: 'ai', seq: 2});
    expect(applyUserUpdate(a, (s) => s)).toBe(a);
  });

  it('createWirePacer：第一步立刻套用，之後每步至少隔 dwellMs；flush 立刻補完', () => {
    vi.useFakeTimers();
    const applied: string[] = [];
    const w = (f: string): WireState => ({chartId: 'c', timeLayer: {layer: 'natal'}, focusPalace: f as WireState['focusPalace'], sihuaPath: null, sanfang: null});
    const p = createWirePacer((_prev, next) => applied.push(String(next.focusPalace)), 1000);
    p.push(w('ming'), w('caibo'));
    p.push(w('caibo'), w('guanlu'));
    p.push(w('guanlu'), w('qianyi'));
    expect(applied).toEqual(['caibo']);
    vi.advanceTimersByTime(999);
    expect(applied).toEqual(['caibo']);
    vi.advanceTimersByTime(1);
    expect(applied).toEqual(['caibo', 'guanlu']);
    p.flush();
    expect(applied).toEqual(['caibo', 'guanlu', 'qianyi']);
    p.dispose();
  });

  it('分得出 AI 與使用者：真的跑一輪（假的 SSE），AI 的 STATE_DELTA 讓盤面標成 AI 動的；之後使用者點一宮就是使用者', async () => {
    const enc = new TextEncoder();
    const events = [
      {type: 'RUN_STARTED', threadId: 't', runId: 'r1'},
      {type: 'STATE_DELTA', delta: [{op: 'replace', path: '/focusPalace', value: 'caibo'}]},
      {type: 'STATE_DELTA', delta: [{op: 'replace', path: '/sanfang', value: 'caibo'}]},
      {type: 'RUN_FINISHED', threadId: 't', runId: 'r1', outcome: {type: 'success'}},
    ];
    vi.stubGlobal('fetch', async () => {
      const body = new ReadableStream<Uint8Array>({
        start(c) {
          for (const e of events) c.enqueue(enc.encode(`data: ${JSON.stringify(e)}\n\n`));
          c.close();
        },
      });
      return new Response(body, {status: 200, headers: {'content-type': 'text/event-stream'}});
    });
    const {result} = renderHook(() => {
      const [board, setRaw] = useState<BoardState>(base);
      const setBoard: Dispatch<SetStateAction<BoardState>> = useCallback((u) => setRaw((s) => applyUserUpdate(s, u)), []);
      const chat = useAgentChat({chartId: 'c1', threadId: 't', initial: emptyChat(), board, setBoard, dwellMs: 0});
      return {board, setBoard, chat};
    });
    act(() => result.current.chat.send('看財帛宮'));
    await vi.waitFor(() => expect(result.current.board.sanfang).toBe('caibo'));
    expect(result.current.board.move?.by).toBe('ai');
    expect(pointerLine(CHART, TIME_LAYERS, result.current.board)).toMatchObject({by: 'ai', kind: 'sanfang'});
    act(() => result.current.setBoard((s) => focusPalace(s, 'fuqi')));
    expect(result.current.board.move?.by).toBe('user');
  });

  it('上一輪還在排隊的指盤：下一輪送給後端的 state 已包含它（後端看到的是 AI 做完的樣子），畫面也立刻補上', async () => {
    const enc = new TextEncoder();
    const sse = (events: object[]) =>
      new Response(
        new ReadableStream<Uint8Array>({
          start(c) {
            for (const e of events) c.enqueue(enc.encode(`data: ${JSON.stringify(e)}\n\n`));
            c.close();
          },
        }),
        {status: 200, headers: {'content-type': 'text/event-stream'}},
      );
    const bodies: {state: WireState}[] = [];
    let call = 0;
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      call += 1;
      return call === 1
        ? sse([
            {type: 'RUN_STARTED', threadId: 't', runId: 'r1'},
            {type: 'STATE_DELTA', delta: [{op: 'replace', path: '/focusPalace', value: 'caibo'}]},
            {type: 'STATE_DELTA', delta: [{op: 'replace', path: '/sanfang', value: 'caibo'}]},
            {type: 'RUN_FINISHED', threadId: 't', runId: 'r1', outcome: {type: 'success'}},
          ])
        : sse([
            {type: 'RUN_STARTED', threadId: 't', runId: 'r2'},
            {type: 'RUN_FINISHED', threadId: 't', runId: 'r2', outcome: {type: 'success'}},
          ]);
    });
    const {result} = renderHook(() => {
      const [board, setRaw] = useState<BoardState>(base);
      const setBoard: Dispatch<SetStateAction<BoardState>> = useCallback((u) => setRaw((s) => applyUserUpdate(s, u)), []);
      // 停留時間設得很長：第二步（三方四正）在送下一則時一定還在排隊
      const chat = useAgentChat({chartId: 'c1', threadId: 't', initial: emptyChat(), board, setBoard, dwellMs: 60_000});
      return {board, chat};
    });
    act(() => result.current.chat.send('看財帛宮'));
    await vi.waitFor(() => expect(result.current.chat.state.phase).toBe('idle'));
    expect(result.current.board.focusPalace).toBe('caibo');
    expect(result.current.board.sanfang).toBeNull();
    act(() => result.current.chat.send('再說說'));
    await vi.waitFor(() => expect(bodies).toHaveLength(2));
    expect(bodies[1]!.state).toMatchObject({focusPalace: 'caibo', sanfang: 'caibo'});
    await vi.waitFor(() => expect(result.current.board.sanfang).toBe('caibo'));
  });
});

describe('註記層：AI 的花青外框與四化線起筆', () => {
  const CELL = 100;
  /** jsdom 沒有版面：宮格照 BRANCH_CELLS 放成 100px 的格子，星名是格子中央的小框 */
  function fakeLayout() {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const el = this as HTMLElement;
      const box = (x: number, y: number, w: number, h: number) => ({x, y, left: x, top: y, width: w, height: h, right: x + w, bottom: y + h, toJSON: () => ({})}) as DOMRect;
      const cellEl = el.closest<HTMLElement>('[data-branch]');
      if (el.dataset.testid === TID.palace && el.dataset.branch) {
        const c = BRANCH_CELLS[el.dataset.branch as BranchId];
        return box((c.col - 1) * CELL, (c.row - 1) * CELL, CELL, CELL);
      }
      if (el.dataset.testid === TID.starName && cellEl) {
        const c = BRANCH_CELLS[cellEl.dataset.branch as BranchId];
        return box((c.col - 1) * CELL + 40, (c.row - 1) * CELL + 45, 20, 10);
      }
      return box(0, 0, 4 * CELL, 4 * CELL);
    });
  }
  const view = layerView('natal', TIME_LAYERS);

  it('最近一步是 AI 動的：聚焦的宮有花青外框（data-visible），svg 標 data-mover＝ai；使用者動的就沒有', () => {
    fakeLayout();
    const ai = markMove(base, {...base, focusPalace: 'caibo'}, 'ai');
    const {container, rerender} = render(<ChartBoard chart={CHART} view={view} center={null} state={ai} />);
    const frame = container.querySelector<SVGElement>(tid(TID.aiFocusFrame))!;
    expect(frame.hasAttribute('data-visible')).toBe(true);
    expect(frame.ownerSVGElement?.getAttribute('data-mover')).toBe('ai');
    const caibo = CHART.palaces.find((p) => p.palace === 'caibo')!.branch;
    const c = BRANCH_CELLS[caibo];
    expect(parseFloat(frame.style.getPropertyValue('--x'))).toBeCloseTo((c.col - 1) * CELL + 5, 1);
    rerender(<ChartBoard chart={CHART} view={view} center={null} state={applyUserUpdate(ai, (s) => focusPalace(s, 'fuqi'))} />);
    expect(container.querySelector(tid(TID.aiFocusFrame))!.hasAttribute('data-visible')).toBe(false);
    expect(container.querySelector('svg[data-mover]')?.getAttribute('data-mover')).toBe('user');
  });

  it('四化線從起點宮的邊上起筆（不穿過起點宮自己的星名）；落在起點宮裡的那一化才從中心出發', () => {
    fakeLayout();
    const from = CHART.palaces.find((p) => p.isMing)!;
    const state = {...base, sihuaPath: {fromPalace: from.palace, sihua: SIHUA.map((h) => h.id)}};
    const {container} = render(<ChartBoard chart={CHART} view={view} center={null} state={state} />);
    const c = BRANCH_CELLS[from.branch];
    const [x0, y0] = [(c.col - 1) * CELL, (c.row - 1) * CELL];
    const lines = [...container.querySelectorAll<SVGElement>(tid(TID.sihuaLine))];
    expect(lines.length).toBeGreaterThan(0);
    let onEdge = 0;
    for (const l of lines) {
      const x = parseFloat(l.style.getPropertyValue('--x'));
      const y = parseFloat(l.style.getPropertyValue('--y'));
      const isCenter = Math.abs(x - (x0 + 50)) < 0.2 && Math.abs(y - (y0 + 50)) < 0.2;
      const edge = [Math.abs(x - x0), Math.abs(x - x0 - CELL), Math.abs(y - y0), Math.abs(y - y0 - CELL)].some((d) => d < 0.2);
      if (l.closest('[data-self]') === null && !isCenter) expect(edge, `起筆 (${x}, ${y}) 不在起點宮的邊上`).toBe(true);
      if (edge) onEdge++;
    }
    expect(onEdge).toBeGreaterThan(0);
  });
});
