import {useState} from 'react';
import {cleanup, fireEvent, render, screen} from '@testing-library/react';
import {afterEach, describe, expect, it, vi} from 'vitest';
import type {TimeLayersDto} from '@ziwei/contracts';
import {NO_AS_OF_TEXT} from '../src/chart/time-layers';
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

  it('童限期間：「大限」分頁顯示童限（帶年份），十二段大限仍全可選', () => {
    const c = {palaceBranch: 'yin' as const, stem: 'jia' as const, transforms: resolved.decadal!.transforms};
    const childhood: TimeLayersDto = {...resolved, decadal: null, childhood: c, years: resolved.years.map((y) => ({...y, childhood: c}))};
    const onSelect = renderAxis(childhood);
    fireEvent.click(screen.getByRole('radio', {name: '大限'}));
    expect(onSelect).toHaveBeenLastCalledWith({layer: 'childhood', year: resolved.yearly.year});
    expect(segments().every((s) => s.getAttribute('aria-disabled') !== 'true')).toBe(true);
    const child = screen.getByTestId(TID.timeChildhood);
    expect(child.getAttribute('aria-label')).toContain('童限，1 至 3 歲，目前');
  });

  it('第一限起始歲數 > 1 時多一段童限（在十二段之前）；點了帶年份', () => {
    const c = {palaceBranch: 'yin' as const, stem: 'jia' as const, transforms: resolved.decadal!.transforms};
    const withChild: TimeLayersDto = {...resolved, years: resolved.years.map((y) => ({...y, childhood: y.year === resolved.yearly.year ? c : null}))};
    const onSelect = renderAxis(withChild);
    const child = screen.getByTestId(TID.timeChildhood);
    expect(child.compareDocumentPosition(segments()[0]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(segments()).toHaveLength(12);
    fireEvent.click(child);
    expect(onSelect).toHaveBeenLastCalledWith({layer: 'childhood', year: resolved.yearly.year});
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
    expect(reasons).toContain(`「大限」不能選：${NO_AS_OF_TEXT}`);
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
    expect(current[0]!.getAttribute('aria-label')).toContain(`${resolved.decadal!.startAge} 至 ${resolved.decadal!.endAge} 歲`);
  });

  it('無障礙名稱以可見文字開頭（WCAG 2.5.3 label in name）：十二段與童限都是', () => {
    renderAxis(TIME_LAYERS);
    const radios = segments();
    expect(radios).toHaveLength(12);
    for (const r of radios) {
      const visible = r.querySelector('b')!.textContent! + r.querySelector('i')!.textContent!;
      expect(r.getAttribute('aria-label')!.startsWith(visible), visible).toBe(true);
    }
  });

  it('十二段全部可選，點哪段就帶那段的序號', () => {
    const onSelect = renderAxis(TIME_LAYERS);
    for (const s of segments()) {
      expect(s.getAttribute('aria-disabled')).toBeNull();
      fireEvent.click(s);
      expect(onSelect).toHaveBeenLastCalledWith({layer: 'decadal', decadalIndex: Number(s.getAttribute('data-index'))});
    }
    expect(onSelect).toHaveBeenCalledTimes(12);
  });

  it('被選取的那段 aria-checked，也是唯一的 Tab 停駐點；在本命分頁時停駐在目前大限', () => {
    renderAxis(TIME_LAYERS, {layer: 'decadal', decadalIndex: 3});
    expect(segments().filter((s) => s.getAttribute('aria-checked') === 'true').map((s) => s.getAttribute('data-index'))).toEqual(['3']);
    expect(segments().filter((s) => s.tabIndex === 0).map((s) => s.getAttribute('data-index'))).toEqual(['3']);
    cleanup();
    renderAxis(TIME_LAYERS, NATAL);
    expect(segments().every((s) => s.getAttribute('aria-checked') === 'false')).toBe(true);
    expect(segments().filter((s) => s.tabIndex === 0).map((s) => s.getAttribute('data-index'))).toEqual([String(CURRENT)]);
  });

  // 探針（AGENTS.md 第 4 條）：夾具拿掉某一段大限資料，該段必須停用並說明原因；此測試在「段仍可選」時會紅。
  it('探針：decadals 缺一筆時，那一段停用並寫原因，其餘照常可選', () => {
    const hole: TimeLayersDto = {...resolved, decadals: resolved.decadals.filter((d) => d.index !== 5)};
    const onSelect = renderAxis(hole);
    const seg = segments().find((s) => s.getAttribute('data-index') === '5')!;
    expect(seg.getAttribute('aria-disabled')).toBe('true');
    expect(document.getElementById(seg.getAttribute('aria-describedby')!)!.textContent).toBe('這一段大限沒有資料，看不了。');
    fireEvent.click(seg);
    expect(onSelect).not.toHaveBeenCalled();
    // 看得見的一行（不只 aria-describedby）
    expect(screen.getByTestId(TID.timeNote).textContent).toBe('這一段大限沒有資料，看不了。');
    expect(screen.getByTestId(TID.timeNote).hidden).toBe(false);
    expect(decadalSegments(CHART, hole).filter((s) => !s.availability.ok)).toHaveLength(1);
  });
});

describe('時間軸：流年與鍵盤', () => {
  it('流年分頁：‹ › 換年、下拉直接選年；年份來自 DTO 的 years', () => {
    const y = resolved.yearly.year;
    const onSelect = renderAxis(TIME_LAYERS, {layer: 'yearly', year: y});
    const group = screen.getByRole('group', {name: '流年'});
    fireEvent.click(screen.getByRole('button', {name: '前一年'}));
    expect(onSelect).toHaveBeenLastCalledWith({layer: 'yearly', year: y - 1});
    fireEvent.click(screen.getByRole('button', {name: '後一年'}));
    expect(onSelect).toHaveBeenLastCalledWith({layer: 'yearly', year: y + 1});
    const sel = screen.getByRole('combobox', {name: '流年（農曆年）'}) as HTMLSelectElement;
    expect(sel.value).toBe(String(y));
    expect(sel.options).toHaveLength(resolved.yearRange.max - resolved.yearRange.min + 1);
    fireEvent.change(sel, {target: {value: String(y + 7)}});
    expect(onSelect).toHaveBeenLastCalledWith({layer: 'yearly', year: y + 7});
    expect(group.textContent).toContain(`農曆 ${y} 年`);
  });

  it('到 yearRange 邊界：‹ 或 › 停用並寫原因，點了不會選', () => {
    const {min, max} = resolved.yearRange;
    let onSelect = renderAxis(TIME_LAYERS, {layer: 'yearly', year: min});
    const prev = screen.getByRole('button', {name: '前一年'});
    expect(prev.getAttribute('aria-disabled')).toBe('true');
    expect(document.getElementById(prev.getAttribute('aria-describedby')!)!.textContent).toContain('在出生之前');
    fireEvent.click(prev);
    expect(onSelect).not.toHaveBeenCalled();
    cleanup();
    onSelect = renderAxis(TIME_LAYERS, {layer: 'yearly', year: max});
    const next = screen.getByRole('button', {name: '後一年'});
    expect(next.getAttribute('aria-disabled')).toBe('true');
    expect(document.getElementById(next.getAttribute('aria-describedby')!)!.textContent).toMatch(/再後面看不了|以後超出曆法表/);
    fireEvent.click(next);
    expect(onSelect).not.toHaveBeenCalled();
  });

  // 探針：夾具拿掉某一年 → 該年停用並顯示原因
  it('探針：years 缺一年時，下拉的那一年停用，相鄰年的 › 停用並說明超出曆法表', () => {
    const y = resolved.yearly.year;
    const hole: TimeLayersDto = {...resolved, years: resolved.years.filter((x) => x.year !== y + 1)};
    const onSelect = renderAxis(hole, {layer: 'yearly', year: y});
    const opt = [...(screen.getByRole('combobox', {name: '流年（農曆年）'}) as HTMLSelectElement).options].find((o) => o.value === String(y + 1))!;
    expect(opt.disabled).toBe(true);
    const next = screen.getByRole('button', {name: '後一年'});
    expect(next.getAttribute('aria-disabled')).toBe('true');
    expect(document.getElementById(next.getAttribute('aria-describedby')!)!.textContent).toContain('超出曆法表');
    fireEvent.click(next);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('P7-W11c：點「流年」後把年份控制捲進可視範圍（手機上它在收起的 sheet 底下）；換大限不捲', () => {
    const scroll = vi.fn();
    const orig = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scroll;
    try {
      function Stateful() {
        const [layer, setLayer] = useState<BoardTimeLayer>(NATAL);
        return <TimeAxis chart={CHART} timeLayers={TIME_LAYERS} layer={layer} onSelect={setLayer} />;
      }
      render(<Stateful />);
      fireEvent.click(screen.getByRole('radio', {name: '大限'}));
      expect(scroll).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('radio', {name: '流年'}));
      expect(scroll).toHaveBeenCalledTimes(1);
      expect(scroll.mock.contexts[0]).toBe(screen.getByRole('group', {name: '流年'}));
      expect(scroll.mock.calls[0]![0]).toMatchObject({block: 'nearest'});
    } finally {
      Element.prototype.scrollIntoView = orig;
    }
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
