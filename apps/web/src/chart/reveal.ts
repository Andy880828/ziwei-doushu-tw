// 安星順序：命盤第一次出現時，依安星的邏輯順序一步一步顯示，每一步說明正在安什麼星。
//
// 每顆星屬於哪一步，全部由 DTO 的分組（majorStars／auxStars／miscStars，引擎的分組）與 domain 的星曜分類
// （STARS[id].category）推得，不手寫星名清單：
//   命宮與身宮 → 十四主星 → 輔星（輔煞組裡不是煞的）→ 煞星（輔煞組裡 category 為 sha 的）→ 雜曜（雜曜組）
// 紫微系、天府系分不開：domain 沒有「哪一系」的欄位（引擎 majors.ts 的 ZIWEI_GROUP／TIANFU_GROUP 沒有匯出），
// 所以十四主星是同一步。要拆成兩步，先在 domain 補上分系欄位。
import {useCallback, useEffect, useRef, useState} from 'react';
import {STARS} from '@ziwei/domain';
import type {StarId} from '@ziwei/domain';
import type {ChartDto, ChartPalaceDto} from '@ziwei/contracts';
import {branchName, palaceFullName, starName} from './labels';

export const REVEAL_STEP_IDS = ['frame', 'major', 'aux', 'sha', 'misc'] as const;
export type RevealStepId = (typeof REVEAL_STEP_IDS)[number];
export type StarTier = 'major' | 'aux' | 'misc';

/** 一顆星在第幾步出現 */
export function starStep(tier: StarTier, star: StarId): RevealStepId {
  if (tier === 'major') return 'major';
  if (tier === 'misc') return 'misc';
  return STARS[star].category === 'sha' ? 'sha' : 'aux';
}

export interface RevealStep {
  id: RevealStepId;
  /** 說明列的標題 */
  title: string;
  /** 這一步安的星（frame 這一步是空的） */
  stars: StarId[];
  /** 說明列的內文 */
  detail: string;
}

const uniq = <T,>(xs: readonly T[]): T[] => [...new Set(xs)];

/** 這張盤的安星步驟；沒有任何星的步驟略過（例如沒有雜曜的設定組）。 */
export function revealSteps(chart: ChartDto): RevealStep[] {
  const ming = chart.palaces.find((p) => p.isMing);
  const shen = chart.palaces.find((p) => p.isShen);
  const pick = (id: RevealStepId, groupOf: (p: ChartPalaceDto) => {tier: StarTier; stars: readonly {id: StarId}[]}[]): StarId[] =>
    uniq(chart.palaces.flatMap((p) => groupOf(p).flatMap((g) => g.stars.filter((s) => starStep(g.tier, s.id) === id).map((s) => s.id))));
  const groups = (p: ChartPalaceDto) => [
    {tier: 'major' as const, stars: p.majorStars},
    {tier: 'aux' as const, stars: p.auxStars},
    {tier: 'misc' as const, stars: p.miscStars},
  ];
  const names = (ids: readonly StarId[]) => ids.map(starName).join('、');
  const frame: RevealStep = {
    id: 'frame',
    title: '定命宮與身宮',
    stars: [],
    detail: `${ming ? `命宮在${branchName(ming.branch)}` : '命宮'}${shen ? `，身宮在${branchName(shen.branch)}（${palaceFullName(chart.palaceNaming, shen.palace)}）` : ''}；其餘十一宮由命宮起逆排。`,
  };
  const starSteps: RevealStep[] = (
    [
      ['major', '安十四主星', '紫微系與天府系，'],
      ['aux', '安輔星', ''],
      ['sha', '安煞星', ''],
      ['misc', '安雜曜', ''],
    ] as const
  ).map(([id, title, family]) => {
    const stars = pick(id, groups);
    return {id, title, stars, detail: `${family}共 ${stars.length} 顆：${names(stars)}。`};
  });
  return [frame, ...starSteps.filter((s) => s.stars.length > 0)];
}

/** 同一張盤的識別（只放在記憶體，用來判斷「第二次看這張盤」；不寫進任何儲存空間） */
export const chartRevealKey = (chart: ChartDto): string => JSON.stringify([chart.profile, chart.birth, chart.yinyangGender]);

// ---- 播放狀態（純函式，測試用） ----

export interface RevealState {
  /** 目前顯示到第幾步（含）；-1＝還沒開始 */
  step: number;
  playing: boolean;
}

export const revealStart = (): RevealState => ({step: -1, playing: true});
export const revealDone = (total: number): RevealState => ({step: total - 1, playing: false});
/** 往下一步；最後一步也要停留一段時間讓人讀說明，再前進一次才結束 */
export function revealAdvance(s: RevealState, total: number): RevealState {
  if (!s.playing) return s;
  return s.step >= total - 1 ? revealDone(total) : {step: s.step + 1, playing: true};
}

/** 某一步的元素現在要不要藏起來 */
export const isPending = (s: RevealState, steps: readonly RevealStep[], id: RevealStepId): boolean => {
  const i = steps.findIndex((x) => x.id === id);
  return i > s.step;
};

/**
 * 每一步停留多久：Astryx 的 --duration-slow 乘上這個倍數。
 * 一步要讓人讀完說明列（約 20–40 字）並看到星落下，實測 4 倍（約 2.8 秒）剛好讀得完；時間本身仍來自主題變數。
 */
export const REVEAL_DWELL_FACTOR = 4;

/** 讀主題的時間變數（毫秒）；讀不到就回 null，呼叫端直接跳到完成，不猜數值 */
export function readDurationMs(name: string): number | null {
  const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const m = /^([\d.]+)(ms|s)$/.exec(raw);
  if (!m) return null;
  return m[2] === 's' ? Number(m[1]) * 1000 : Number(m[1]);
}

/** 安星順序的播放：第一次看這張盤自動播，看過的直接顯示完成狀態；可跳過、可重播。 */
export function useReveal(chart: ChartDto, alreadySeen: boolean, markSeen: () => void) {
  const steps = useRef<RevealStep[]>([]);
  steps.current = revealSteps(chart);
  const total = steps.current.length;
  const [state, setState] = useState<RevealState>(() => (alreadySeen ? revealDone(total) : revealStart()));

  useEffect(() => {
    if (!state.playing) return;
    const slow = readDurationMs('--duration-slow');
    if (slow === null) {
      setState(revealDone(total));
      return;
    }
    // 第一步只等一個短時間（讓藏起來的狀態先畫出來，過渡才看得到），之後每步停留 dwell
    const fast = readDurationMs('--duration-fast') ?? 0;
    const t = window.setTimeout(() => setState((s) => revealAdvance(s, total)), state.step < 0 ? fast : slow * REVEAL_DWELL_FACTOR);
    return () => window.clearTimeout(t);
  }, [state, total]);

  useEffect(() => {
    if (!state.playing) markSeen();
  }, [state.playing, markSeen]);

  const skip = useCallback(() => setState(revealDone(total)), [total]);
  const replay = useCallback(() => setState(revealStart()), []);
  return {steps: steps.current, state, skip, replay};
}
