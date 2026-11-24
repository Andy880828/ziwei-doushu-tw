// 時間軸（放在盤下）：左邊本命／大限／流年三態，右邊十二段大限（歲數＋宮名，標出目前大限），流年時可前後換年。
// 可選範圍只看 DTO 的 timeLayers（見 time-layers.ts、board-state.ts 的 tabAvailability）：前端不自己推算；
// 不能選的一律有原因：停用的段以 aria-describedby 指向原因，三態的原因直接寫在軸下一行。
import {useId, useRef} from 'react';
import type {KeyboardEvent, RefObject} from 'react';
import type {BranchId, PalaceId} from '@ziwei/domain';
import type {ChartDto, TimeLayersDto} from '@ziwei/contracts';
import {tabAvailability, tabOf, timeLayerForTab} from './board-state';
import type {BoardTimeLayer} from './board-state';
import {palaceFullName} from './labels';
import {TIME_LAYER_TABS} from './time-layers';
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

/** 十二宮的大限區間依起始歲數排成十二段；只有「今天所在的大限」有後端算好的資料，才選得了 */
export function decadalSegments(chart: ChartDto, layers: TimeLayersDto): DecadalSegment[] {
  const sorted = [...chart.palaces].sort((a, b) => a.decadal.startAge - b.decadal.startAge);
  const current = layers.kind === 'resolved' ? layers.decadal : null;
  const none = tabAvailability('decadal', layers);
  const noDataReason =
    layers.kind === 'resolved' && layers.decadal === null && layers.childhood !== null
      ? '今天在童限內，還沒進入第一個大限。'
      : none.ok
        ? '這一層沒有資料。'
        : none.reason;
  return sorted.map((p, index) => {
    const isCurrent = current !== null && current.index === index;
    return {
      index,
      startAge: p.decadal.startAge,
      endAge: p.decadal.endAge,
      branch: p.branch,
      palace: p.palace,
      isCurrent,
      availability: isCurrent ? {ok: true} : {ok: false, reason: current === null ? noDataReason : '排盤結果只帶今天所在的大限，其他大限還不能切換。'},
    };
  });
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

export function TimeAxis({chart, timeLayers, layer, onSelect}: TimeAxisProps) {
  const uid = useId();
  const tabsRef = useRef<HTMLDivElement>(null);
  const segsRef = useRef<HTMLDivElement>(null);
  const tabKeys = useRadioKeys(tabsRef);
  const segKeys = useRadioKeys(segsRef);
  const tab = tabOf(layer);
  const segments = decadalSegments(chart, timeLayers);
  const unavailable = TIME_LAYER_TABS.flatMap((t) => {
    const a = tabAvailability(t.id, timeLayers);
    return a.ok ? [] : [{t, reason: a.reason}];
  });
  const year = timeLayers.kind === 'resolved' ? timeLayers.yearly.year : null;
  const yearReason = year === null ? '這次排盤沒有帶入今天的日期，算不出流年。' : `排盤結果只帶今天所在的流年（農曆 ${year} 年），還不能換年。`;
  const pickTab = (id: TimeLayerTabId) => {
    const next = timeLayerForTab(id, timeLayers);
    if (next) onSelect(next);
  };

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
                onClick={() => ok && pickTab(t.id)}
              >
                {t.label}
              </button>
            );
          })}
        </div>
        <div className="time-segments" role="radiogroup" aria-label="大限" ref={segsRef} onKeyDown={segKeys}>
          {segments.map((s) => {
            const checked = tab === 'decadal' && s.isCurrent;
            const ok = s.availability.ok;
            const name = `${s.startAge}–${s.endAge} 歲　${palaceFullName(chart.palaceNaming, s.palace)}`;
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
                tabIndex={checked || (tab !== 'decadal' && s.isCurrent) ? 0 : -1}
                onClick={() => ok && onSelect({layer: 'decadal', decadalIndex: s.index})}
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
        <div className="year-step" role="group" aria-label="流年">
          <button type="button" className="year-step-btn" aria-disabled="true" aria-describedby={`${uid}-year`} aria-label="前一年">
            ‹
          </button>
          <span className="year-step-label">{year === null ? '流年' : `農曆 ${year} 年`}</span>
          <button type="button" className="year-step-btn" aria-disabled="true" aria-describedby={`${uid}-year`} aria-label="後一年">
            ›
          </button>
          <span id={`${uid}-year`} className="visually-hidden" data-testid={TID.timeReason}>
            {yearReason}
          </span>
        </div>
      )}
      <p id={`${uid}-reasons`} className="time-reasons" data-testid={TID.timeReason} hidden={unavailable.length === 0}>
        {unavailable.map(({t, reason}) => `「${t.label}」不能選：${reason}`).join('')}
      </p>
    </div>
  );
}
