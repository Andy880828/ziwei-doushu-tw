import {cleanup, fireEvent, render, screen} from '@testing-library/react';
import {afterEach, describe, expect, it, vi} from 'vitest';
import type {TimeLayersDto} from '@ziwei/contracts';
import {TimeAxis, decadalSegments} from '../src/chart/TimeAxis';
import type {BoardTimeLayer} from '../src/chart/board-state';
import {TID} from '../src/testids';
import {CHART, TIME_LAYERS} from './fixture';

afterEach(cleanup);

const NATAL: BoardTimeLayer = {layer: 'natal'};
if (TIME_LAYERS.kind !== 'resolved' || TIME_LAYERS.decadal === null) throw new Error('fixture 應該落在某個大限內');
const CURRENT = TIME_LAYERS.decadal.index;
const resolved = TIME_LAYERS;

const renderAxis = (layers: TimeLayersDto, layer: BoardTimeLayer = NATAL, onSelect = vi.fn()) => {
  render(<TimeAxis chart={CHART} timeLayers={layers} layer={layer} onSelect={onSelect} />);
  return onSelect;
};
const segments = () => screen.getAllByTestId(TID.timeSegment);

describe('時間軸：三態', () => {
  it('本命、大限、流年三個 radio；目前的時間層是被選取的那個', () => {
    renderAxis(TIME_LAYERS, {layer: 'yearly', year: resolved.yearly.year});
    const group = screen.getByRole('radiogroup', {name: '時間層'});
    expect(group.querySelectorAll('[role="radio"]')).toHaveLength(3);
    expect(screen.getByRole('radio', {name: '流年'}).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('radio', {name: '本命'}).getAttribute('aria-checked')).toBe('false');
  });

  it('點「大限」選到今天所在的大限、點「本命」回本命', () => {
    const onSelect = renderAxis(TIME_LAYERS);
    fireEvent.click(screen.getByRole('radio', {name: '大限'}));
    expect(onSelect).toHaveBeenLastCalledWith({layer: 'decadal', decadalIndex: CURRENT});
    fireEvent.click(screen.getByRole('radio', {name: '本命'}));
    expect(onSelect).toHaveBeenLastCalledWith({layer: 'natal'});
  });

  it('童限期間：「大限」分頁顯示童限（維持現有行為），十二段都不能選並說明原因', () => {
    const childhood: TimeLayersDto = {
      ...resolved,
      decadal: null,
      childhood: {palaceBranch: 'yin', stem: 'jia', transforms: resolved.decadal!.transforms},
    };
    const onSelect = renderAxis(childhood);
    fireEvent.click(screen.getByRole('radio', {name: '大限'}));
    expect(onSelect).toHaveBeenLastCalledWith({layer: 'childhood'});
    expect(segments().every((s) => s.getAttribute('aria-disabled') === 'true')).toBe(true);
    expect(screen.getAllByTestId(TID.timeReason)[0]!.textContent).toBe('今天在童限內，還沒進入第一個大限。');
  });

  it('沒帶 asOf：大限、流年停用，原因寫在軸下；點了不會選', () => {
    const onSelect = renderAxis({kind: 'needs-as-of', field: 'asOf'});
    for (const name of ['大限', '流年']) {
      const r = screen.getByRole('radio', {name});
      expect(r.getAttribute('aria-disabled')).toBe('true');
      fireEvent.click(r);
    }
    expect(onSelect).not.toHaveBeenCalled();
    const reasons = screen.getAllByTestId(TID.timeReason).map((e) => e.textContent).join('');
    expect(reasons).toContain('「大限」不能選：這次排盤沒有帶入今天的日期');
    expect(reasons).toContain('「流年」不能選');
  });
});

describe('時間軸：十二段大限', () => {
  it('十二段依起始歲數排列，標籤是歲數加宮名；只有一段是目前大限（序號與 DTO 一致）', () => {
    renderAxis(TIME_LAYERS);
    expect(segments()).toHaveLength(12);
    const ages = segments().map((s) => Number(s.querySelector('b')!.textContent!.split('–')[0]));
    expect(ages).toEqual([...ages].sort((a, b) => a - b));
    const current = segments().filter((s) => s.hasAttribute('data-current'));
    expect(current).toHaveLength(1);
    expect(current[0]!.getAttribute('data-index')).toBe(String(CURRENT));
    expect(current[0]!.getAttribute('aria-label')).toContain('目前大限');
    expect(current[0]!.getAttribute('aria-label')).toContain(`${resolved.decadal!.startAge}–${resolved.decadal!.endAge} 歲`);
  });

  it('只有目前大限選得了；其餘停用，且每一段都有描述原因的元素', () => {
    const onSelect = renderAxis(TIME_LAYERS);
    for (const s of segments()) {
      const isCurrent = s.hasAttribute('data-current');
      expect(s.getAttribute('aria-disabled') === 'true').toBe(!isCurrent);
      if (isCurrent) continue;
      const reason = document.getElementById(s.getAttribute('aria-describedby')!)!;
      expect(reason.textContent).toContain('只帶今天所在的大限');
      fireEvent.click(s);
    }
    expect(onSelect).not.toHaveBeenCalled();
    fireEvent.click(segments().find((s) => s.hasAttribute('data-current'))!);
    expect(onSelect).toHaveBeenCalledWith({layer: 'decadal', decadalIndex: CURRENT});
  });

  it('在大限分頁時目前大限是被選取的；在本命分頁時它不被選取但仍是唯一的 Tab 停駐點', () => {
    renderAxis(TIME_LAYERS, {layer: 'decadal', decadalIndex: CURRENT});
    expect(segments().filter((s) => s.getAttribute('aria-checked') === 'true')).toHaveLength(1);
    cleanup();
    renderAxis(TIME_LAYERS, NATAL);
    expect(segments().every((s) => s.getAttribute('aria-checked') === 'false')).toBe(true);
    expect(segments().filter((s) => s.tabIndex === 0)).toHaveLength(1);
  });

  // 探針（AGENTS.md 第 4 條）：拿掉大限資料，對應的段必須停用並說明原因；此測試在「段仍可選」時會紅。
  it('探針：DTO 沒有大限資料時，沒有任何一段可選，原因照 tabAvailability 的說法', () => {
    const none: TimeLayersDto = {...resolved, decadal: null, childhood: null, nominalAge: 130};
    const onSelect = renderAxis(none);
    expect(segments().filter((s) => s.getAttribute('aria-disabled') !== 'true')).toHaveLength(0);
    expect(decadalSegments(CHART, none).every((s) => !s.availability.ok)).toBe(true);
    for (const s of segments()) {
      expect(document.getElementById(s.getAttribute('aria-describedby')!)!.textContent).toBe('虛歲 130 已超過最後一個大限。');
      fireEvent.click(s);
    }
    expect(onSelect).not.toHaveBeenCalled();
  });
});

describe('時間軸：流年與鍵盤', () => {
  it('流年分頁有前一年／後一年，但 DTO 只帶今天的流年，兩顆都停用並說明原因', () => {
    renderAxis(TIME_LAYERS, {layer: 'yearly', year: resolved.yearly.year});
    const group = screen.getByRole('group', {name: '流年'});
    for (const name of ['前一年', '後一年']) {
      const btn = screen.getByRole('button', {name});
      expect(btn.getAttribute('aria-disabled')).toBe('true');
      expect(document.getElementById(btn.getAttribute('aria-describedby')!)!.textContent).toContain(`農曆 ${resolved.yearly.year} 年`);
    }
    expect(group.textContent).toContain(`農曆 ${resolved.yearly.year} 年`);
  });

  it('不在流年分頁時不顯示年份切換', () => {
    renderAxis(TIME_LAYERS);
    expect(screen.queryByRole('group', {name: '流年'})).toBeNull();
  });

  it('方向鍵在能選的分頁間移動並選取；停用的分頁被跳過', () => {
    const onSelect = renderAxis(TIME_LAYERS);
    const natal = screen.getByRole('radio', {name: '本命'});
    natal.focus();
    fireEvent.keyDown(natal, {key: 'ArrowDown'});
    expect(onSelect).toHaveBeenLastCalledWith({layer: 'decadal', decadalIndex: CURRENT});
    expect(document.activeElement).toBe(screen.getByRole('radio', {name: '大限'}));
  });
});
