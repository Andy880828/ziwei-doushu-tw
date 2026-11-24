import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {act, cleanup, fireEvent, render} from '@testing-library/react';
import {afterEach, describe, expect, it} from 'vitest';
import {PALACE_NAMES, PALACES, SIHUA, STARS} from '@ziwei/domain';
import type {ChartDto} from '@ziwei/contracts';
import {TID, tid} from '../src/testids';
import {ChartBoard} from '../src/chart/ChartBoard';
import {layerView} from '../src/chart/time-layers';
import {CHART, CHART_CLASSIC, TIME_LAYERS} from './fixture';

afterEach(cleanup);

const renderBoard = (chart: ChartDto, tab: 'natal' | 'decadal' | 'yearly' = 'natal') =>
  render(<ChartBoard chart={chart} view={layerView(tab, TIME_LAYERS)} center={<p>中宮</p>} />);

const cellOf = (container: HTMLElement, branch: string) => container.querySelector<HTMLElement>(`${tid(TID.palace)}[data-branch="${branch}"]`)!;

describe('十二宮命盤：宮名', () => {
  // 守門：宮名必須等於 domain 的 PALACE_NAMES[palaceNaming][palace]。元件裡寫死宮名或改用別的來源，這條會紅。
  for (const chart of [CHART, CHART_CLASSIC]) {
    it(`${chart.palaceNaming} 慣用語：每一格的宮名等於 PALACE_NAMES`, () => {
      const {container} = renderBoard(chart);
      expect(container.querySelectorAll(tid(TID.palace))).toHaveLength(12);
      for (const p of chart.palaces) {
        expect(cellOf(container, p.branch).querySelector(tid(TID.palaceName))!.textContent).toBe(PALACE_NAMES[chart.palaceNaming][p.palace]);
      }
    });
  }

  it('兩種慣用語只差在 domain 定義不同的那幾宮（台灣：交友、事業）', () => {
    const differing = PALACES.filter((p) => PALACE_NAMES.taiwan[p.id] !== PALACE_NAMES.classic[p.id]).map((p) => p.id);
    expect(differing.sort()).toEqual(['guanlu', 'puyi']);
    const tw = renderBoard(CHART).container;
    const names = [...tw.querySelectorAll(tid(TID.palaceName))].map((e) => e.textContent);
    expect(names).toContain(PALACE_NAMES.taiwan.puyi);
    expect(names).not.toContain(PALACE_NAMES.classic.puyi);
  });
});

describe('十二宮命盤：內容與可及性', () => {
  it('每宮可聚焦，aria-label 說出宮名與主星；整張盤只有一個 Tab 停駐點（聚焦的宮）', () => {
    const {container} = renderBoard(CHART);
    const stops = CHART.palaces.filter((p) => cellOf(container, p.branch).tabIndex === 0);
    expect(stops).toHaveLength(1);
    for (const p of CHART.palaces) {
      const cell = cellOf(container, p.branch);
      expect(cell.tabIndex).toBe(stops[0] === p ? 0 : -1);
      const label = cell.getAttribute('aria-label')!;
      expect(label.startsWith(PALACE_NAMES.taiwan[p.palace])).toBe(true);
      for (const s of p.majorStars) expect(label).toContain(STARS[s.id].name);
    }
  });

  it('空宮借對宮主星，畫面與 aria-label 都標出是借來的', () => {
    const empty = CHART.palaces.find((p) => p.isEmpty)!;
    const from = CHART.palaces.find((p) => p.branch === empty.borrowedFromBranch)!;
    expect(from.majorStars.length).toBeGreaterThan(0);
    const {container} = renderBoard(CHART);
    const cell = cellOf(container, empty.branch);
    expect(cell.querySelector(tid(TID.borrowedTag))!.textContent).toContain('空宮');
    const borrowed = [...cell.querySelectorAll(`${tid(TID.star)}[data-borrowed] ${tid(TID.starName)}`)].map((e) => e.textContent);
    expect(borrowed).toEqual(from.majorStars.map((s) => STARS[s.id].name));
    expect(cell.getAttribute('aria-label')).toContain('空宮，借對宮');
  });

  it('生年四化除了顏色還有文字（不算空宮借來的副本，每一化恰好一個）', () => {
    const {container} = renderBoard(CHART);
    const tags = [...container.querySelectorAll(`${tid(TID.star)}:not([data-borrowed]) ${tid(TID.starSihua)}`)].map((e) => e.textContent!);
    expect(tags.sort()).toEqual(SIHUA.map((h) => h.name).sort());
  });

  it('命宮、身宮有標記；大限、流年的命宮標出且四化帶前綴', () => {
    const {container, rerender} = renderBoard(CHART);
    const shen = CHART.palaces.find((p) => p.isShen)!;
    expect(cellOf(container, shen.branch).querySelector(tid(TID.palaceTag))!.textContent).toBe('身宮');
    expect(container.querySelectorAll(`${tid(TID.palace)}[data-ming]`)).toHaveLength(1);

    rerender(<ChartBoard chart={CHART} view={layerView('decadal', TIME_LAYERS)} center={null} />);
    if (TIME_LAYERS.kind !== 'resolved' || TIME_LAYERS.decadal === null) throw new Error('fixture 應該落在大限內');
    const dCell = cellOf(container, TIME_LAYERS.decadal.palaceBranch);
    expect(dCell.hasAttribute('data-layer-ming')).toBe(true);
    expect(dCell.getAttribute('aria-label')).toContain('大限命宮');
    const layerTags = [...container.querySelectorAll(`${tid(TID.star)}:not([data-borrowed]) ${tid(TID.starLayerSihua)}`)].map((e) => e.textContent);
    expect(layerTags.every((t) => t!.startsWith('限'))).toBe(true);
    expect(layerTags.length).toBe(TIME_LAYERS.decadal.transforms.filter((t) => t.palaceBranch !== null).length);
  });

  it('方向鍵在宮位間移動焦點（跳過中宮）', () => {
    const {container} = renderBoard(CHART);
    const chen = cellOf(container, 'chen'); // 左欄第 2 列
    chen.focus();
    fireEvent.keyDown(chen, {key: 'ArrowRight'});
    expect(document.activeElement).toBe(cellOf(container, 'you')); // 跳過中宮到右欄
    // Tab 停駐點跟著移過去：之後 Shift+Tab／Tab 回到盤面時落在剛才看的那一宮
    expect(cellOf(container, 'you').tabIndex).toBe(0);
    expect(cellOf(container, 'chen').tabIndex).toBe(-1);
  });
});

describe('十二宮命盤：視覺狀態由同一組 props 驅動', () => {
  it('三方四正：恰好四格帶 data-sanfang，角色與 relations 一致', async () => {
    const {defaultBoardState} = await import('../src/chart/board-state');
    const {sanfangOf} = await import('../src/chart/relations');
    const ming = CHART.palaces.find((p) => p.isMing)!;
    const state = {...defaultBoardState(CHART), sanfang: ming.palace};
    const {container} = render(<ChartBoard chart={CHART} view={layerView('natal', TIME_LAYERS)} center={null} state={state} />);
    const lit = [...container.querySelectorAll<HTMLElement>(`${tid(TID.palace)}[data-sanfang]`)];
    expect(lit).toHaveLength(4);
    const sf = sanfangOf(CHART, ming.branch);
    expect(cellOf(container, sf.opposite).dataset.sanfang).toBe('opposite');
    expect(cellOf(container, ming.branch).dataset.sanfang).toBe('self');
    expect(container.querySelector(tid(TID.board))!.hasAttribute('data-sanfang-on')).toBe(true);
  });

  it('安星順序：還沒輪到的步驟標成 pending，主星與宮名分屬不同步', () => {
    const {container} = render(
      <ChartBoard chart={CHART} view={layerView('natal', TIME_LAYERS)} center={null} isPending={(id) => id !== 'frame'} />,
    );
    expect(container.querySelectorAll(`${tid(TID.palaceHead)}[data-reveal="pending"]`)).toHaveLength(0);
    const majors = container.querySelectorAll(`${tid(TID.star)}[data-tier="major"]`);
    expect(majors.length).toBeGreaterThan(0);
    expect([...majors].every((e) => e.getAttribute('data-reveal') === 'pending')).toBe(true);
  });
});

describe('十二宮命盤：註記層（SVG）', () => {
  const stateWith = async (patch: Record<string, unknown>) => {
    const {defaultBoardState} = await import('../src/chart/board-state');
    return {...defaultBoardState(CHART), ...patch};
  };
  const renderState = (state: import('../src/chart/board-state').BoardState) =>
    render(<ChartBoard chart={CHART} view={layerView('natal', TIME_LAYERS)} center={null} state={state} />);

  it('三方四正：註記層是一個 aria-hidden 的 svg，畫恰好 4 條線（3 條三合、1 條對宮）；關掉就一條都沒有', async () => {
    const ming = CHART.palaces.find((p) => p.isMing)!;
    const {container, rerender} = renderState(await stateWith({sanfang: ming.palace}));
    const lines = [...container.querySelectorAll<SVGElement>(tid(TID.sanfangLine))];
    expect(lines).toHaveLength(4);
    expect(lines.every((l) => l.ownerSVGElement?.getAttribute('aria-hidden') === 'true')).toBe(true);
    expect(lines.map((l) => l.dataset.kind).sort()).toEqual(['opposite', 'trine', 'trine', 'trine']);
    rerender(<ChartBoard chart={CHART} view={layerView('natal', TIME_LAYERS)} center={null} state={await stateWith({sanfang: null})} />);
    expect(container.querySelectorAll(tid(TID.sanfangLine))).toHaveLength(0);
  });

  it('四化路徑：每一化一條線，畫在 svg 裡', async () => {
    const ming = CHART.palaces.find((p) => p.isMing)!;
    const {container} = renderState(await stateWith({sihuaPath: {fromPalace: ming.palace, sihua: SIHUA.map((h) => h.id)}}));
    const lines = [...container.querySelectorAll<SVGElement>(tid(TID.sihuaLine))];
    expect(lines).toHaveLength(SIHUA.length);
    expect(lines.every((l) => l.ownerSVGElement !== null)).toBe(true);
  });

  it('AI 註記：編號依 annotations 的順序從 1 起，墨點與暈染都在對的宮', async () => {
    const order = ['guanlu', 'ming', 'caibo'] as const;
    const {container} = renderState(await stateWith({annotations: order}));
    const marks = [...container.querySelectorAll<HTMLElement>(tid(TID.annotationMark))];
    expect(marks).toHaveLength(3);
    order.forEach((palace, i) => {
      const branch = CHART.palaces.find((p) => p.palace === palace)!.branch;
      const cell = cellOf(container, branch);
      expect(cell.dataset.annotation).toBe(String(i + 1));
      expect(cell.querySelector(tid(TID.annotationMark))!.textContent).toBe(String(i + 1));
      // 給輔助技術：aria-label 不動，註記用 aria-describedby 補
      expect(document.getElementById(cell.getAttribute('aria-describedby')!)!.textContent).toContain(`第 ${i + 1} 處`);
      expect(container.querySelector(`${tid(TID.annotationWash)}[data-branch="${branch}"]`)).not.toBeNull();
    });
    expect(container.querySelectorAll(tid(TID.annotationWash))).toHaveLength(3);
    // 沒有註記的宮沒有編號、沒有 describedby
    const plain = CHART.palaces.find((p) => !(order as readonly string[]).includes(p.palace))!;
    expect(cellOf(container, plain.branch).hasAttribute('data-annotation')).toBe(false);
    expect(cellOf(container, plain.branch).hasAttribute('aria-describedby')).toBe(false);
  });

  it('AI 註記與使用者聚焦在 DOM 上分得出來：聚焦是 aria-current，註記是 data-annotation＋編號墨點；同一宮可以兩者都有', async () => {
    const {container} = renderState(await stateWith({focusPalace: 'fuqi', annotations: ['ming']}));
    const focused = cellOf(container, CHART.palaces.find((p) => p.palace === 'fuqi')!.branch);
    const annotated = cellOf(container, CHART.palaces.find((p) => p.palace === 'ming')!.branch);
    expect(focused.getAttribute('aria-current')).toBe('true');
    expect(focused.hasAttribute('data-annotation')).toBe(false);
    expect(focused.querySelector(tid(TID.annotationMark))).toBeNull();
    expect(annotated.hasAttribute('aria-current')).toBe(false);
    expect(annotated.dataset.annotation).toBe('1');
    expect(container.querySelectorAll('[aria-current="true"]')).toHaveLength(1);
  });

  it('新落的註記是濕的（data-fresh），使用者滑過或聚焦那一宮後才乾；換一組註記時，新加入的宮又是濕的', async () => {
    const {defaultBoardState} = await import('../src/chart/board-state');
    const base = defaultBoardState(CHART);
    const branchOf = (palace: string) => CHART.palaces.find((p) => p.palace === palace)!.branch;
    const {container, rerender} = render(
      <ChartBoard chart={CHART} view={layerView('natal', TIME_LAYERS)} center={null} state={{...base, annotations: ['guanlu', 'caibo']}} />,
    );
    const guanlu = () => cellOf(container, branchOf('guanlu'));
    const caibo = () => cellOf(container, branchOf('caibo'));
    expect(guanlu().hasAttribute('data-fresh')).toBe(true);
    expect(container.querySelector(`${tid(TID.annotationWash)}[data-branch="${branchOf('guanlu')}"]`)!.hasAttribute('data-fresh')).toBe(true);

    fireEvent.pointerOver(guanlu()); // React 的 onPointerEnter 由 pointerover 模擬
    expect(guanlu().hasAttribute('data-fresh')).toBe(false);
    expect(guanlu().querySelector(tid(TID.annotationMark))!.hasAttribute('data-fresh')).toBe(false);
    expect(container.querySelector(`${tid(TID.annotationWash)}[data-branch="${branchOf('guanlu')}"]`)!.hasAttribute('data-fresh')).toBe(false);
    expect(caibo().hasAttribute('data-fresh')).toBe(true);
    act(() => caibo().focus()); // .focus() 不經 fireEvent，要自己包 act 才會把狀態更新刷出來
    expect(caibo().hasAttribute('data-fresh')).toBe(false);

    // 換一組：財帛留著（維持乾），命宮新加入（濕）
    rerender(<ChartBoard chart={CHART} view={layerView('natal', TIME_LAYERS)} center={null} state={{...base, annotations: ['caibo', 'ming']}} />);
    expect(caibo().dataset.annotation).toBe('1');
    expect(caibo().hasAttribute('data-fresh')).toBe(false);
    expect(cellOf(container, branchOf('ming')).hasAttribute('data-fresh')).toBe(true);
    expect(guanlu().hasAttribute('data-annotation')).toBe(false);
  });

  it('沒有註記時，盤上沒有任何編號與暈染（也沒有舊的 data-annotated）', () => {
    const {container} = renderBoard(CHART);
    expect(container.querySelectorAll(tid(TID.annotationMark))).toHaveLength(0);
    expect(container.querySelectorAll(tid(TID.annotationWash))).toHaveLength(0);
    expect(container.querySelectorAll('[data-annotated]')).toHaveLength(0);
  });

  it('墨分五色：主星的 data-ink 來自 brightness.ts 的對應表', async () => {
    const {starInk} = await import('../src/chart/brightness');
    const {container} = renderBoard(CHART);
    for (const p of CHART.palaces) {
      for (const s of p.majorStars) {
        const el = cellOf(container, p.branch).querySelector<HTMLElement>(`${tid(TID.star)}[data-star="${s.id}"]:not([data-borrowed])`)!;
        expect(el.dataset.ink, s.id).toBe(String(starInk(s, 'major', false)));
      }
    }
    const inks = new Set([...container.querySelectorAll<HTMLElement>(`${tid(TID.star)}[data-tier="major"]`)].map((e) => e.dataset.ink));
    expect(inks.size).toBeGreaterThan(1); // 這張盤的主星有亮有暗，墨色不只一階
  });
});

// 寬盤字級下限（P7-W4，A0 審計 O8）：jsdom 不排版、量不到 px，所以守 board.css 裡 clamp() 的下限。
// 下限是 rem，以 16px 換算；改倍率沒關係，下限掉到規格以下會紅。
describe('十二宮命盤：寬盤字級下限', () => {
  const css = readFileSync(resolve(__dirname, '../src/styles/board.css'), 'utf8');
  const FLOOR_PX = {major: 22, aux: 14, misc: 12, small: 11} as const;
  const floorPx = (name: string): number | null => {
    const m = new RegExp(String.raw`--fs-${name}:\s*clamp\(\s*([\d.]+)rem`).exec(css);
    return m ? Number(m[1]) * 16 : null;
  };

  it('空跑防護：四個字級變數都找得到，而且宮格真的用了它們', () => {
    for (const name of Object.keys(FLOOR_PX)) {
      expect(floorPx(name), name).not.toBeNull();
      expect(css, name).toMatch(new RegExp(String.raw`font-size:\s*var\(--fs-${name}\)`));
    }
  });

  for (const [name, min] of Object.entries(FLOOR_PX)) {
    it(`--fs-${name} 的下限 ≥ ${min}px`, () => {
      expect(floorPx(name)).toBeGreaterThanOrEqual(min);
    });
  }

  it('三方四正淡化不用半透明（小字會掉到 AA 以下），改用次要字色', () => {
    const rule = /\.board\[data-sanfang-on\][^{]*\{([^}]*)\}/.exec(css);
    expect(rule).not.toBeNull();
    expect(rule![1]).not.toMatch(/opacity/);
    expect(rule![1]).toMatch(/color:\s*var\(--color-text-secondary\)/);
  });
});

