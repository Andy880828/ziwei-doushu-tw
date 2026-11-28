// 時間軸（放在盤下）：左邊本命／大限／流年三態，右邊十二段大限（歲數＋宮名，標出目前大限），流年時可 ‹ › 換年或直接選年；第一限前有童限段。
// 可選範圍只看 DTO 的 timeLayers（decadals、years、yearRange；見 board-state.ts 的 tabAvailability、yearAvailability）：前端不自己推算；
// 不能選的一律有原因：停用的段以 aria-describedby 指向原因，三態的原因直接寫在軸下一行。
import {useEffect, useId, useRef, useState} from 'react';
import {Icon} from '@astryxdesign/core/Icon';
import type {KeyboardEvent, RefObject} from 'react';
import type {BranchId, PalaceId} from '@ziwei/domain';
import type {ChartDto, TimeLayersDto} from '@ziwei/contracts';
import {childhoodYear, tabAvailability, tabOf, timeLayerForTab, yearAvailability} from './board-state';
import type {BoardTimeLayer} from './board-state';
import {palaceFullName} from './labels';
import {NO_AS_OF_TEXT, TIME_LAYER_TABS} from './time-layers';
import type {TimeLayerTabId} from './time-layers';
import {TID} from '../testids';

export interface DecadalSegment {
  /** 第幾個大限（依起始歲數排序，0 起；與 DTO timeLayers.decadal.index 同一個編號） */
  index: number;
  startAge: number;
  endAge: number;
  branch: BranchId;
  palace: PalaceId;
  /** 今天所在的大限 */
  isCurrent: boolean;
  /** 能不能選；不能選時給原因 */
  availability: {ok: true} | {ok: false; reason: string};
}

/** 十二宮的大限區間依起始歲數排成十二段；12 段的資料都在 DTO 的 decadals，resolved 時全部可選 */
export function decadalSegments(chart: ChartDto, layers: TimeLayersDto): DecadalSegment[] {
  const sorted = [...chart.palaces].sort((a, b) => a.decadal.startAge - b.decadal.startAge);
  const current = layers.kind === 'resolved' ? layers.decadal : null;
  const none = tabAvailability('decadal', layers);
  const noDataReason = none.ok ? '這一段大限沒有資料，看不了。' : none.reason;
  return sorted.map((p, index) => {
    const ok = layers.kind === 'resolved' && layers.decadals.some((d) => d.index === index);
    return {
      index,
      startAge: p.decadal.startAge,
      endAge: p.decadal.endAge,
      branch: p.branch,
      palace: p.palace,
      isCurrent: current !== null && current.index === index,
      availability: ok ? {ok: true} : {ok: false, reason: noDataReason},
    };
  });
}

export interface ChildhoodSegment {
  startAge: 1;
  endAge: number;
  isCurrent: boolean;
  availability: {ok: true} | {ok: false; reason: string};
}

/** 第一限起始歲數 > 1 時，時間軸前多一段童限（虛歲 1 到第一限之前）；其餘回 null */
export function childhoodSegment(chart: ChartDto, layers: TimeLayersDto): ChildhoodSegment | null {
  const first = Math.min(...chart.palaces.map((p) => p.decadal.startAge));
  if (first <= 1) return null;
  const ok = childhoodYear(layers) !== null;
  return {
    startAge: 1,
    endAge: first - 1,
    isCurrent: layers.kind === 'resolved' && layers.childhood !== null,
    availability: ok
      ? {ok: true}
      : {ok: false, reason: layers.kind === 'resolved' ? '這張盤沒有童限可看。' : NO_AS_OF_TEXT},
  };
}

interface TimeAxisProps {
  chart: ChartDto;
  timeLayers: TimeLayersDto;
  /** 目前的時間層（board.timeLayer） */
  layer: BoardTimeLayer;
  onSelect: (layer: BoardTimeLayer) => void;
}

/** radiogroup 的方向鍵：在能選的項目間移動，選取跟著焦點走（radio 的慣例） */
function useRadioKeys(group: RefObject<HTMLElement | null>) {
  return (e: KeyboardEvent) => {
    const keys: Record<string, number> = {ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1};
    const step = keys[e.key];
    if (step === undefined || group.current === null) return;
    const radios = [...group.current.querySelectorAll<HTMLElement>('[role="radio"]:not([aria-disabled="true"])')];
    const at = radios.indexOf(e.target as HTMLElement);
    if (at < 0 || radios.length < 2) return;
    e.preventDefault();
    const next = radios[(at + step + radios.length) % radios.length]!;
    next.focus();
    next.click();
  };
}

export function TimeAxis({chart, timeLayers, layer, onSelect: select}: TimeAxisProps) {
  const uid = useId();
  // 點了停用的項目時，在軸下一行用白話說「現在能看哪個、為什麼不行」（aria-describedby 只給報讀器，看得見的人要看得到）
  const [note, setNote] = useState<string | null>(null);
  const onSelect = (l: BoardTimeLayer) => {
    setNote(null);
    select(l);
  };
  const tabsRef = useRef<HTMLDivElement>(null);
  const segsRef = useRef<HTMLDivElement>(null);
  const tabKeys = useRadioKeys(tabsRef);
  const segKeys = useRadioKeys(segsRef);
  const tab = tabOf(layer);
  const segments = decadalSegments(chart, timeLayers);
  const child = childhoodSegment(chart, timeLayers);
  const unavailable = TIME_LAYER_TABS.flatMap((t) => {
    const a = tabAvailability(t.id, timeLayers);
    return a.ok ? [] : [{t, reason: a.reason}];
  });
  const resolved = timeLayers.kind === 'resolved' ? timeLayers : null;
  const year = layer.layer === 'yearly' ? layer.year : resolved?.yearly.year ?? null;
  const step = (delta: number): {to: number | null; a: {ok: true} | {ok: false; reason: string}} => {
    if (resolved === null || year === null) return {to: null, a: {ok: false, reason: NO_AS_OF_TEXT}};
    const to = year + delta;
    return {to, a: yearAvailability(resolved, to)};
  };
  const prev = step(-1);
  const next = step(1);
  // 流年走到頭時，這一行常駐說明為什麼不能再走；其餘停用項目點了才出現
  const edgeNote = tab === 'yearly' ? [prev, next].flatMap((x) => (x.a.ok ? [] : [x.a.reason])).join('') : '';
  const visibleNote = note ?? (edgeNote === '' ? null : edgeNote);
  // 使用者切到流年時，把年份控制捲進可視範圍（P7-W11c）：手機上它在時間軸下面，正好被收起的解讀 sheet 蓋住。
  // sheet 的高度由 chart-page.css 的 scroll-margin 讓開；桌機本來就看得到，block: 'nearest' 不會動。
  const yearStepRef = useRef<HTMLDivElement>(null);
  const [revealYear, setRevealYear] = useState(0);
  useEffect(() => {
    if (revealYear === 0) return;
    const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    yearStepRef.current?.scrollIntoView({block: 'nearest', behavior: reduce ? 'auto' : 'smooth'});
  }, [revealYear]);
  const pickTab = (id: TimeLayerTabId) => {
    const target = timeLayerForTab(id, timeLayers);
    if (!target) return;
    onSelect(target);
    if (id === 'yearly') setRevealYear((n) => n + 1);
  };
  // roving tabindex 的停駐點：被選取的那段；沒有就停在目前大限（童限期間停童限），再沒有就第一段
  const selectedDecadal = layer.layer === 'decadal' ? layer.decadalIndex : null;
  const stop: number | 'child' = layer.layer === 'childhood' ? 'child' : selectedDecadal ?? (child?.isCurrent ? 'child' : segments.find((s) => s.isCurrent)?.index ?? (child ? 'child' : 0));

  return (
    <div className="time-axis" data-testid={TID.timeAxis}>
      <div className="time-axis-main">
        <div className="time-tabs" role="radiogroup" aria-label="時間層" ref={tabsRef} onKeyDown={tabKeys}>
          {TIME_LAYER_TABS.map((t) => {
            const ok = tabAvailability(t.id, timeLayers).ok;
            const checked = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="radio"
                className="time-tab"
                aria-checked={checked}
                aria-disabled={!ok || undefined}
                aria-describedby={ok ? undefined : `${uid}-reasons`}
                tabIndex={checked ? 0 : -1}
                onClick={() => {
                  if (ok) pickTab(t.id);
                  else setNote(tabAvailability(t.id, timeLayers).ok ? null : `「${t.label}」現在看不了：${(tabAvailability(t.id, timeLayers) as {reason: string}).reason}`);
                }}
              >
                {t.label}
              </button>
            );
          })}
        </div>
        <div className="time-segments" role="radiogroup" aria-label="大限" ref={segsRef} onKeyDown={segKeys}>
          {child && (
            <button
              type="button"
              role="radio"
              className="time-segment"
              data-testid={TID.timeChildhood}
              data-current={child.isCurrent || undefined}
              aria-checked={layer.layer === 'childhood'}
              aria-disabled={!child.availability.ok || undefined}
              aria-label={`${child.startAge}–${child.endAge}童限，${child.startAge} 至 ${child.endAge} 歲${child.isCurrent ? '，目前' : ''}`}
              aria-describedby={child.availability.ok ? undefined : `${uid}-child`}
              tabIndex={stop === 'child' ? 0 : -1}
              onClick={() => {
                const y = childhoodYear(timeLayers);
                if (child.availability.ok && y !== null) onSelect({layer: 'childhood', year: y});
                else if (!child.availability.ok) setNote(child.availability.reason);
              }}
            >
              <b>
                {child.startAge}–{child.endAge}
              </b>
              <i>童限</i>
              {!child.availability.ok && (
                <span id={`${uid}-child`} className="visually-hidden" data-testid={TID.timeReason}>
                  {child.availability.reason}
                </span>
              )}
            </button>
          )}
          {segments.map((s) => {
            const checked = selectedDecadal === s.index;
            const ok = s.availability.ok;
            // 無障礙名稱要以可見文字（歲數＋宮名，無空白相連）開頭，語音控制說出畫面上的字才點得到（WCAG 2.5.3）；歲數的單位接在後面
            const name = `${s.startAge}–${s.endAge}${palaceFullName(chart.palaceNaming, s.palace)}，${s.startAge} 至 ${s.endAge} 歲`;
            const reasonId = `${uid}-seg-${s.index}`;
            return (
              <button
                key={s.index}
                type="button"
                role="radio"
                className="time-segment"
                data-testid={TID.timeSegment}
                data-index={s.index}
                data-current={s.isCurrent || undefined}
                aria-checked={checked}
                aria-disabled={!ok || undefined}
                aria-label={s.isCurrent ? `${name}，目前大限` : name}
                aria-describedby={s.availability.ok ? undefined : reasonId}
                tabIndex={stop === s.index ? 0 : -1}
                onClick={() => {
                  if (ok) onSelect({layer: 'decadal', decadalIndex: s.index});
                  else if (!s.availability.ok) setNote(s.availability.reason);
                }}
              >
                <b>
                  {s.startAge}–{s.endAge}
                </b>
                <i>{palaceFullName(chart.palaceNaming, s.palace)}</i>
                {!s.availability.ok && (
                  <span id={reasonId} className="visually-hidden" data-testid={TID.timeReason}>
                    {s.availability.reason}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
      {tab === 'yearly' && (
        <div className="year-step" role="group" aria-label="流年" ref={yearStepRef}>
          <button
            type="button"
            className="year-step-btn"
            aria-disabled={!prev.a.ok || undefined}
            aria-describedby={prev.a.ok ? undefined : `${uid}-year-prev`}
            aria-label="前一年"
            onClick={() => (prev.a.ok && prev.to !== null ? onSelect({layer: 'yearly', year: prev.to}) : !prev.a.ok && setNote(prev.a.reason))}
          >
            <Icon icon="chevronLeft" size="sm" />
          </button>
          {resolved === null || year === null ? (
            <span className="year-step-label">流年</span>
          ) : (
            <span className="year-select-wrap">
              <select
                className="year-select"
                data-testid={TID.yearSelect}
                aria-label="流年（農曆年）"
                value={year}
                onChange={(e) => onSelect({layer: 'yearly', year: Number(e.target.value)})}
              >
                {Array.from({length: resolved.yearRange.max - resolved.yearRange.min + 1}, (_, i) => resolved.yearRange.min + i).map((y) => (
                  <option key={y} value={y} disabled={!yearAvailability(resolved, y).ok}>
                    農曆 {y} 年{yearAvailability(resolved, y).ok ? '' : '（無資料）'}
                  </option>
                ))}
              </select>
              <Icon icon="chevronDown" size="sm" className="year-select-chevron" />
            </span>
          )}
          <button
            type="button"
            className="year-step-btn"
            aria-disabled={!next.a.ok || undefined}
            aria-describedby={next.a.ok ? undefined : `${uid}-year-next`}
            aria-label="後一年"
            onClick={() => (next.a.ok && next.to !== null ? onSelect({layer: 'yearly', year: next.to}) : !next.a.ok && setNote(next.a.reason))}
          >
            <Icon icon="chevronRight" size="sm" />
          </button>
          {!prev.a.ok && (
            <span id={`${uid}-year-prev`} className="visually-hidden" data-testid={TID.timeReason}>
              {prev.a.reason}
            </span>
          )}
          {!next.a.ok && (
            <span id={`${uid}-year-next`} className="visually-hidden" data-testid={TID.timeReason}>
              {next.a.reason}
            </span>
          )}
        </div>
      )}
      <p className="time-note" role="status" data-testid={TID.timeNote} hidden={visibleNote === null}>
        {visibleNote}
      </p>
      <p id={`${uid}-reasons`} className="time-reasons" data-testid={TID.timeReason} hidden={unavailable.length === 0}>
        {unavailable.map(({t, reason}) => `「${t.label}」不能選：${reason}`).join('')}
      </p>
    </div>
  );
}
