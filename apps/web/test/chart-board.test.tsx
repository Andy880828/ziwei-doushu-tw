import {cleanup, fireEvent, render} from '@testing-library/react';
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
