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
import {noteRevealSkipped} from '../fx/bus';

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
 * A0 審計 O6：原本 4 倍（主題 tempo 1.4 下 slow 是 975ms，每步約 3.9 秒），整段要約 15 秒才落定，右欄早就能讀了、盤還在一步一步來。
 * 現在 0.6 倍（約 585ms）：五步從掛上到最後一顆星落定約 3.4 秒（fast 175ms＋4×585ms＋淡入 medium 410ms＋宮序錯開最多 11×fast/4≈481ms），
 * fx 的落墨再晚約 0.8 秒收完；加上排盤請求與換頁，送出到全部落定 ≤ 5 秒。
 * 說明列只給報讀器（畫面上看的是星落下的順序），所以不必停到讀完。
 * 重評觸發：步驟數變多（例如紫微系、天府系拆成兩步）或主題 tempo 變慢，讓總長超過 5 秒；或報讀器使用者反映步驟說明被下一步蓋掉。
 */
export const REVEAL_DWELL_FACTOR = 0.6;

/** 讀主題的時間變數（毫秒）；讀不到就回 null，呼叫端直接跳到完成，不猜數值 */
export function readDurationMs(name: string): number | null {
  const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const m = /^([\d.]+)(ms|s)$/.exec(raw);
  if (!m) return null;
  return m[2] === 's' ? Number(m[1]) * 1000 : Number(m[1]);
}

/**
 * 「這個分頁已經自動播過一次安星順序」（A0 審計 O6：同一分頁第二次起不播）。
 * 只存一個旗標、不含任何命盤資料，所以可以放 sessionStorage（重新整理後仍在同一分頁就不再播；開新分頁會再播一次）。
 * 讀寫失敗（私密視窗、封鎖網站資料）退回記憶體，這次瀏覽仍然只播一次。
 */
const TAB_PLAYED_KEY = 'ziwei.reveal-played';
let tabPlayedMemory = false;
export function revealPlayedInTab(): boolean {
  if (tabPlayedMemory) return true;
  try {
    return window.sessionStorage.getItem(TAB_PLAYED_KEY) === '1';
  } catch {
    return false;
  }
}
export function markRevealPlayedInTab(): void {
  tabPlayedMemory = true;
  try {
    window.sessionStorage.setItem(TAB_PLAYED_KEY, '1');
  } catch {
    // 寫不進去只是重新整理後會再播一次
  }
}
/** 測試用：清掉旗標 */
export function resetRevealPlayedInTab(): void {
  tabPlayedMemory = false;
  try {
    window.sessionStorage.removeItem(TAB_PLAYED_KEY);
  } catch {
    // 同上
  }
}

const prefersReducedMotion = (): boolean => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * 安星順序的播放：這個分頁第一次看盤時自動播；看過這張盤、這個分頁播過、或開了「減少動態效果」就直接顯示完成狀態。
 * 可跳過、可重播（重播是使用者自己要的說明，減少動態時也照步驟走，只是每一步直接出現）。
 */
export function useReveal(chart: ChartDto, alreadySeen: boolean, markSeen: () => void) {
  const steps = useRef<RevealStep[]>([]);
  steps.current = revealSteps(chart);
  const total = steps.current.length;
  const [state, setState] = useState<RevealState>(() => (alreadySeen || revealPlayedInTab() || prefersReducedMotion() ? revealDone(total) : revealStart()));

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
    if (state.playing) return;
    markSeen();
    markRevealPlayedInTab();
  }, [state.playing, markSeen]);

  const skip = useCallback(() => {
    // 跳過是一次把剩下的星全部放出來：通知 fx 這一批不要每顆都落一滴墨
    noteRevealSkipped();
    setState(revealDone(total));
  }, [total]);
  const replay = useCallback(() => setState(revealStart()), []);
  return {steps: steps.current, state, skip, replay};
}
