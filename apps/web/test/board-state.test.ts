// 命盤視覺狀態的轉換（board-state）、三方四正（relations）、四化路徑（sihua-path）、安星順序（reveal）。
import {describe, expect, it} from 'vitest';
import {SIHUA, STARS} from '@ziwei/domain';
import type {TimeLayersDto} from '@ziwei/contracts';
import {
  defaultBoardState,
  focusPalace,
  resolveLayerView,
  selectTimeLayer,
  tabAvailability,
  tabOf,
  timeLayerForTab,
  toggleSanfang,
  toggleSihuaPath,
  yearAvailability,
  setAnnotations,
  annotationNumber,
} from '../src/chart/board-state';
import {toWire} from '../src/agent/ui-state';
import {ALL_BRIGHTNESSES, BRIGHTNESSES, BRIGHTNESS_TONES} from '@ziwei/domain';
import {INK_BY_LEVEL, INK_BY_TIER, INK_BY_TONE, INK_DARK_BY_TIER, INK_UNKNOWN, majorInk, starInk, starInkDark} from '../src/chart/brightness';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import type {BoardState} from '../src/chart/board-state';
import {sanfangOf} from '../src/chart/relations';
import {chartRevealKey, isPending, revealAdvance, revealDone, revealStart, revealSteps, starStep} from '../src/chart/reveal';
import {laneOf, lineBetween, sihuaPathView, stopOutside, unwrapAngle} from '../src/chart/sihua-path';
import {CHART, TIME_LAYERS} from './fixture';
import {NO_AS_OF_TEXT} from '../src/chart/time-layers';

if (TIME_LAYERS.kind !== 'resolved' || TIME_LAYERS.decadal === null) throw new Error('fixture 應該落在大限內');
const RESOLVED = TIME_LAYERS;
const DECADAL = TIME_LAYERS.decadal;
const palaceAtBranch = (b: string) => CHART.palaces.find((p) => p.branch === b)!.palace;
const ming = CHART.palaces.find((p) => p.isMing)!;

describe('視覺狀態：形狀同 AG-UI 共享狀態', () => {
  it('預設：本命、聚焦命宮、沒有三方四正與四化路徑', () => {
    expect(defaultBoardState(CHART)).toEqual({timeLayer: {layer: 'natal'}, focusPalace: ming.palace, sihuaPath: null, sanfang: null, annotations: []});
  });

  it('欄位與 ui-state 的 UiState（扣掉 chartId）一致；多出來的只有純前端的 annotations，而且不進 wire', () => {
    // apps/api/src/agent/ui-state.ts 的 UI_STATE_KEYS 是 chartId、timeLayer、focusPalace、sihuaPath、sanfang
    const s = setAnnotations(defaultBoardState(CHART), ['ming', 'caibo']);
    expect(Object.keys(s).sort()).toEqual(['annotations', 'focusPalace', 'sanfang', 'sihuaPath', 'timeLayer']);
    expect(Object.keys(toWire(s, 'c1'))).not.toContain('annotations');
  });

  it('AI 註記：順序就是編號（從 1 起），重複的宮只留第一次；內容相同回傳原物件', () => {
    const s = setAnnotations(defaultBoardState(CHART), ['guanlu', 'ming', 'guanlu', 'caibo']);
    expect(s.annotations).toEqual(['guanlu', 'ming', 'caibo']);
    expect(annotationNumber(s, 'guanlu')).toBe(1);
    expect(annotationNumber(s, 'caibo')).toBe(3);
    expect(annotationNumber(s, 'fuqi')).toBeNull();
    expect(setAnnotations(s, ['guanlu', 'ming', 'caibo'])).toBe(s);
    expect(setAnnotations(s, []).annotations).toEqual([]);
  });
});

describe('視覺狀態：轉換', () => {
  it('打開三方四正與四化路徑後，聚焦換宮時兩者跟著換', () => {
    let s = defaultBoardState(CHART);
    s = toggleSanfang(s, CHART);
    s = toggleSihuaPath(s, CHART);
    expect(s.sanfang).toBe(ming.palace);
    expect(s.sihuaPath).toEqual({fromPalace: ming.palace, sihua: SIHUA.map((h) => h.id)});
    s = focusPalace(s, 'caibo');
    expect(s).toMatchObject({focusPalace: 'caibo', sanfang: 'caibo', sihuaPath: {fromPalace: 'caibo'}});
  });

  it('沒打開時，聚焦換宮不會冒出三方四正或四化路徑', () => {
    const s = focusPalace(defaultBoardState(CHART), 'caibo');
    expect(s.sanfang).toBeNull();
    expect(s.sihuaPath).toBeNull();
  });

  it('同一宮再聚焦一次回傳同一個物件（不觸發重畫）', () => {
    const s = defaultBoardState(CHART);
    expect(focusPalace(s, ming.palace)).toBe(s);
  });

  it('再按一次是關掉', () => {
    const s = toggleSanfang(toggleSanfang(defaultBoardState(CHART), CHART), CHART);
    expect(s.sanfang).toBeNull();
    expect(toggleSihuaPath(toggleSihuaPath(s, CHART), CHART).sihuaPath).toBeNull();
  });

  it('切到大限：時間層帶今天所在的大限序號，聚焦與打開中的標示移到大限命宮', () => {
    let s = toggleSanfang(defaultBoardState(CHART), CHART);
    s = selectTimeLayer(s, timeLayerForTab('decadal', TIME_LAYERS)!, CHART, TIME_LAYERS);
    expect(s.timeLayer).toEqual({layer: 'decadal', decadalIndex: DECADAL.index});
    expect(s.focusPalace).toBe(palaceAtBranch(DECADAL.palaceBranch));
    expect(s.sanfang).toBe(palaceAtBranch(DECADAL.palaceBranch));
    expect(tabOf(s.timeLayer)).toBe('decadal');
  });

  it('切到流年、再切回本命：聚焦移到流年命宮、再回到本命命宮', () => {
    let s = selectTimeLayer(defaultBoardState(CHART), timeLayerForTab('yearly', TIME_LAYERS)!, CHART, TIME_LAYERS);
    expect(s.timeLayer).toEqual({layer: 'yearly', year: RESOLVED.yearly.year});
    expect(s.focusPalace).toBe(palaceAtBranch(RESOLVED.yearly.branch));
    s = selectTimeLayer(s, {layer: 'natal'}, CHART, TIME_LAYERS);
    expect(s.focusPalace).toBe(ming.palace);
  });

  it('任一大限、任一年都畫得出來：查 DTO 的 decadals 與 years，不拿今天的資料冒充，聚焦跟著該層命宮', () => {
    const other = (DECADAL.index + 1) % 12;
    const od = RESOLVED.decadals[other]!;
    const v = resolveLayerView({layer: 'decadal', decadalIndex: other}, TIME_LAYERS);
    expect(v.kind === 'active' && v.layer === 'decadal' && v.palaceBranch === od.palaceBranch && v.stem === od.stem).toBe(true);
    const oy = RESOLVED.years[RESOLVED.years.length - 1]!;
    const yv = resolveLayerView({layer: 'yearly', year: oy.year}, TIME_LAYERS);
    expect(yv.kind === 'active' && yv.layer === 'yearly' && yv.palaceBranch === oy.branch && yv.stem === oy.stem).toBe(true);
    const s0: BoardState = {...defaultBoardState(CHART), focusPalace: 'caibo'};
    expect(selectTimeLayer(s0, {layer: 'decadal', decadalIndex: other}, CHART, TIME_LAYERS).focusPalace).toBe(palaceAtBranch(od.palaceBranch));
  });

  it('範圍外的年份、不存在的大限：kind none 並寫原因，不移動聚焦；yearAvailability 分得出出生前／上限／缺資料', () => {
    const {min, max} = RESOLVED.yearRange;
    const before = resolveLayerView({layer: 'yearly', year: min - 1}, TIME_LAYERS);
    expect(before.kind === 'none' && before.message).toContain('在出生之前');
    expect(resolveLayerView({layer: 'yearly', year: max + 1}, TIME_LAYERS).kind).toBe('none');
    expect(resolveLayerView({layer: 'decadal', decadalIndex: 12}, TIME_LAYERS).kind).toBe('none');
    const s0: BoardState = {...defaultBoardState(CHART), focusPalace: 'caibo'};
    expect(selectTimeLayer(s0, {layer: 'yearly', year: max + 1}, CHART, TIME_LAYERS).focusPalace).toBe('caibo');
    // 範圍內但 years 缺一年（探針）：該年不可選、原因講曆法表
    const hole = {...RESOLVED, years: RESOLVED.years.filter((y) => y.year !== min + 3)};
    const a = yearAvailability(hole, min + 3);
    expect(a.ok).toBe(false);
    if (!a.ok) expect(a.reason).toContain('超出曆法表');
    expect(yearAvailability(RESOLVED, min + 4).ok).toBe(true);
  });

  it('yearRange 內每一年、每一個大限都選得到且畫得出來（防止誤停用某一年）', () => {
    const {min, max} = RESOLVED.yearRange;
    for (let y = min; y <= max; y++) {
      expect(yearAvailability(RESOLVED, y).ok, `農曆 ${y} 年被停用`).toBe(true);
      expect(resolveLayerView({layer: 'yearly', year: y}, TIME_LAYERS).kind, `農曆 ${y} 年畫不出來`).not.toBe('none');
    }
    for (let i = 0; i < 12; i++) {
      expect(resolveLayerView({layer: 'decadal', decadalIndex: i}, TIME_LAYERS).kind, `第 ${i} 個大限畫不出來`).not.toBe('none');
    }
  });

  it('沒帶 asOf：大限、流年分頁不能選，並給出原因', () => {
    const none: TimeLayersDto = {kind: 'needs-as-of', field: 'asOf'};
    expect(timeLayerForTab('decadal', none)).toBeNull();
    expect(timeLayerForTab('natal', none)).toEqual({layer: 'natal'});
    const a = tabAvailability('yearly', none);
    expect(a.ok).toBe(false);
    if (!a.ok) expect(a.reason).toBe(NO_AS_OF_TEXT);
  });

  it('童限期間「大限」分頁顯示童限（ui-state 沒有童限，見 board-state.ts 檔頭）', () => {
    const c = {palaceBranch: ming.branch, stem: ming.stem, transforms: DECADAL.transforms};
    const child: TimeLayersDto = {...RESOLVED, decadal: null, childhood: c, years: RESOLVED.years.map((y) => ({...y, childhood: c}))};
    const layer = timeLayerForTab('decadal', child)!;
    expect(layer).toEqual({layer: 'childhood', year: RESOLVED.yearly.year});
    expect(tabOf(layer)).toBe('decadal');
    const v = resolveLayerView(layer, child);
    expect(v.kind === 'active' && v.layer).toBe('childhood');
  });
});

describe('三方四正：讀 DTO 的 sanfang（規則在後端，apps/api 的 chart-dto 測試以 1,000 張盤守住）', () => {
  it('每一格回傳的就是 DTO 那一宮的 sanfang，本宮是自己', () => {
    for (const p of CHART.palaces) {
      expect(sanfangOf(CHART, p.branch)).toEqual({self: p.branch, trines: p.sanfang.trines, opposite: p.sanfang.opposite});
    }
  });

  it('fixture 的正例：寅午戌三合、申為寅的對宮', () => {
    const s = sanfangOf(CHART, 'yin');
    expect([...s.trines].sort()).toEqual(['wu', 'xu']);
    expect(s.opposite).toBe('shen');
  });
});

describe('四化路徑', () => {
  it('本命：生年四化依祿權科忌，落點是星所在的格（不算空宮借來的副本）', () => {
    const v = sihuaPathView(CHART, {kind: 'natal'}, {fromPalace: ming.palace, sihua: SIHUA.map((h) => h.id)})!;
    expect(v.segments.map((s) => s.sihua)).toEqual(SIHUA.map((h) => h.id));
    for (const seg of v.segments) {
      const p = CHART.palaces.find((x) => x.branch === seg.to)!;
      expect([...p.majorStars, ...p.auxStars, ...p.miscStars].find((s) => s.id === seg.star)?.natalSihua).toBe(seg.sihua);
    }
    expect(v.isPalaceStemFlight).toBe(false);
  });

  it('大限：用 DTO 的大限四化；起點是大限命宮且宮干等於大限干時，標成宮干飛化', () => {
    const view = resolveLayerView({layer: 'decadal', decadalIndex: DECADAL.index}, TIME_LAYERS);
    const v = sihuaPathView(CHART, view, {fromPalace: palaceAtBranch(DECADAL.palaceBranch), sihua: ['lu', 'ji']})!;
    expect(v.segments.map((s) => [s.sihua, s.star, s.to])).toEqual(
      DECADAL.transforms.filter((t) => t.sihua === 'lu' || t.sihua === 'ji').map((t) => [t.sihua, t.star, t.palaceBranch]),
    );
    const stem = CHART.palaces.find((p) => p.branch === DECADAL.palaceBranch)!.stem;
    expect(v.isPalaceStemFlight).toBe(stem === DECADAL.stem);
    // 起點換到宮干不同的宮：仍是大限四化的落點，但不能說是那一宮的宮干飛化
    const other = CHART.palaces.find((p) => p.stem !== DECADAL.stem)!;
    expect(sihuaPathView(CHART, view, {fromPalace: other.palace, sihua: ['lu']})!.isPalaceStemFlight).toBe(false);
  });

  it('資料缺的層畫不出路徑（回 null，不畫假的線）', () => {
    expect(sihuaPathView(CHART, {kind: 'none', message: 'x'}, {fromPalace: 'ming', sihua: ['lu']})).toBeNull();
  });

  it('角度展開：從 170° 換到 −170° 只轉 20°', () => {
    expect(unwrapAngle(170, -170)).toBe(190);
    expect(unwrapAngle(-170, 170)).toBe(-190);
    expect(unwrapAngle(10, 30)).toBe(30);
    expect(unwrapAngle(undefined, -90)).toBe(-90);
    expect(unwrapAngle(720, 0)).toBe(720);
  });

  it('線段幾何與車道', () => {
    expect(lineBetween({x: 0, y: 0}, {x: 3, y: 4})).toEqual({x: 0, y: 0, length: 5, angle: (Math.atan2(4, 3) * 180) / Math.PI});
    // 落點就在起點：長度 0，角度沿用前一次
    expect(lineBetween({x: 1, y: 1}, {x: 1, y: 1}, 42)).toEqual({x: 1, y: 1, length: 0, angle: 42});
    expect([0, 1, 2, 3].map((i) => laneOf(i, 4))).toEqual([-1.5, -0.5, 0.5, 1.5]);
    // 落點停在星名外框（加 gap）上，不壓字：從左邊水平過來停在左緣外 gap，從正上方來停在上緣外 gap
    expect(stopOutside({x: 0, y: 50}, {x: 100, y: 50, hw: 20, hh: 8}, 4)).toEqual({x: 76, y: 50});
    expect(stopOutside({x: 100, y: 0}, {x: 100, y: 50, hw: 20, hh: 8}, 4)).toEqual({x: 100, y: 38});
    // 起點在外框內（同一宮）時不裁
    expect(stopOutside({x: 101, y: 51}, {x: 100, y: 50, hw: 20, hh: 8}, 4)).toEqual({x: 100, y: 50});
  });
});

describe('安星順序', () => {
  const steps = revealSteps(CHART);

  it('步驟依序：命宮與身宮 → 十四主星 → 輔星 → 煞星 → 雜曜', () => {
    expect(steps.map((s) => s.id)).toEqual(['frame', 'major', 'aux', 'sha', 'misc']);
  });

  it('每顆盤上的星恰好屬於一步；步驟由 DTO 的分組與 domain 的分類推得', () => {
    const all = CHART.palaces.flatMap((p) => [...p.majorStars, ...p.auxStars, ...p.miscStars].map((s) => s.id));
    const listed = steps.flatMap((s) => s.stars);
    expect([...listed].sort()).toEqual([...new Set(all)].sort());
    expect(listed.length).toBe(new Set(listed).size);
    const major = steps.find((s) => s.id === 'major')!.stars;
    expect(major.every((id) => STARS[id].category === 'major')).toBe(true);
    expect(major).toHaveLength(14);
    expect(steps.find((s) => s.id === 'sha')!.stars.every((id) => STARS[id].category === 'sha')).toBe(true);
  });

  it('輔煞組的星：category 為 sha 歸煞星，其餘歸輔星；雜曜組一律歸雜曜', () => {
    expect(starStep('aux', 'qingyang')).toBe('sha');
    expect(starStep('aux', 'zuofu')).toBe('aux');
    expect(starStep('misc', 'tianxing')).toBe('misc');
    expect(starStep('major', 'ziwei')).toBe('major');
  });

  it('每一步的說明列出正在安的星名', () => {
    const aux = steps.find((s) => s.id === 'aux')!;
    for (const id of aux.stars) expect(aux.detail).toContain(STARS[id].name);
    expect(steps[0]!.detail).toContain('命宮在');
  });

  it('播放：從頭開始所有步驟都藏著，一步一步顯示，最後一步後停下', () => {
    let s = revealStart();
    expect(steps.every((x) => isPending(s, steps, x.id))).toBe(true);
    for (let i = 0; i < steps.length; i++) s = revealAdvance(s, steps.length);
    // 最後一步（雜曜）也要播：此時還在播，說明列顯示最後一步
    expect(s).toEqual({step: steps.length - 1, playing: true});
    s = revealAdvance(s, steps.length);
    expect(s).toEqual({step: steps.length - 1, playing: false});
    expect(steps.some((x) => isPending(s, steps, x.id))).toBe(false);
    expect(revealAdvance(s, steps.length)).toBe(s);
  });

  it('跳過＝直接到完成；看過的盤一開始就是完成狀態', () => {
    expect(revealDone(steps.length)).toEqual({step: steps.length - 1, playing: false});
  });

  it('同一張盤的鍵相同；換出生資料就不同', () => {
    expect(chartRevealKey(CHART)).toBe(chartRevealKey({...CHART}));
    expect(chartRevealKey({...CHART, birth: {...CHART.birth, hourBranch: 'zi'}})).not.toBe(chartRevealKey(CHART));
  });
});

describe('墨分五色：亮度 → 墨階對應表', () => {
  const steps = [1, 2, 3, 4, 5];

  it('每一級亮度（含 v4 專有的「閒」）、每一種粗分都有墨階，而且沒有多出的鍵', () => {
    expect(ALL_BRIGHTNESSES.length).toBeGreaterThan(7); // 空跑防護：七級＋閒
    expect(Object.keys(INK_BY_LEVEL).sort()).toEqual(ALL_BRIGHTNESSES.map((b) => b.id).sort());
    expect(Object.keys(INK_BY_TONE).sort()).toEqual(BRIGHTNESS_TONES.map((t) => t.id).sort());
    for (const b of ALL_BRIGHTNESSES) expect(steps, b.id).toContain(INK_BY_LEVEL[b.id]);
    for (const t of BRIGHTNESS_TONES) expect(steps, t.id).toContain(INK_BY_TONE[t.id]);
  });

  it('陷與平同階（P7-W9b）：落陷靠「陷」字標示，不靠整顆淡墨', () => {
    expect(INK_BY_LEVEL.xian).toBe(INK_BY_LEVEL.ping);
    expect(majorInk({brightnessUpstream: 'xian', brightnessV4: null}, 'upstream')).toBe(INK_BY_LEVEL.ping);
  });

  it('越亮越濃（七級除了陷，依 domain 的順序單調不減），級別的墨階與它的粗分最多差一階', () => {
    const inks = BRIGHTNESSES.filter((b) => b.id !== 'xian').map((b) => INK_BY_LEVEL[b.id]);
    expect(inks.length).toBe(BRIGHTNESSES.length - 1); // 空跑防護：只排除陷一級
    for (let i = 1; i < inks.length; i++) expect(inks[i]!).toBeGreaterThanOrEqual(inks[i - 1]!);
    for (const b of ALL_BRIGHTNESSES) expect(Math.abs(INK_BY_LEVEL[b.id] - INK_BY_TONE[b.tone]), b.id).toBeLessThanOrEqual(1);
  });

  it('清墨（5）只給格線，不給任何星；查不到亮度不畫成暗星', () => {
    expect(Object.values(INK_BY_LEVEL)).not.toContain(5);
    expect(Object.values(INK_BY_TONE)).not.toContain(5);
    expect(Object.values(INK_BY_TIER)).not.toContain(5);
    expect(INK_UNKNOWN).toBeLessThan(INK_BY_TONE.dim);
    expect(majorInk({brightnessUpstream: null, brightnessV4: null})).toBe(INK_UNKNOWN);
    expect(majorInk({brightnessUpstream: null, brightnessV4: {tone: 'unobserved', level: 'unobserved'}})).toBe(INK_UNKNOWN);
    expect(majorInk({brightnessUpstream: null, brightnessV4: {tone: 'dim', level: 'unmarked'}})).toBe(INK_BY_TONE.dim);
    expect(majorInk({brightnessUpstream: 'miao', brightnessV4: null}, 'upstream')).toBe(INK_BY_LEVEL.miao);
  });

  it('實盤：每顆主星的墨階由 v4 亮度決定；輔煞、雜曜、借星固定', () => {
    const majors = CHART.palaces.flatMap((p) => p.majorStars);
    expect(majors.length).toBe(14);
    for (const s of majors) {
      const lv = s.brightnessV4?.level;
      if (lv && lv !== 'unmarked' && lv !== 'unobserved') expect(starInk(s, 'major', false), s.id).toBe(INK_BY_LEVEL[lv]);
      expect(starInk(s, 'major', true)).toBe(INK_BY_TIER.borrowed);
    }
    const aux = CHART.palaces.flatMap((p) => p.auxStars)[0]!;
    expect(starInk(aux, 'aux', false)).toBe(INK_BY_TIER.aux);
  });
});

describe('暗色墨階（P6-W9b：墨底上輔煞星降一階）', () => {
  // 這個檔在 jsdom 環境，import.meta.url 不是 file:，改用 vitest 提供的 __dirname
  const css = readFileSync(resolve(__dirname, '../src/styles/board.css'), 'utf8');

  it('空跑防護：暗色對應表不是空的，而且只比亮色淡（數字大），不會反過來變搶眼', () => {
    const entries = Object.entries(INK_DARK_BY_TIER) as [keyof typeof INK_BY_TIER, number][];
    expect(entries.length).toBeGreaterThan(0);
    for (const [tier, dark] of entries) expect(dark, tier).toBeGreaterThan(INK_BY_TIER[tier]);
    expect(Object.values(INK_DARK_BY_TIER)).not.toContain(5);
  });

  it('每一組（亮色階, 暗色階）在 board.css 都有對應的規則：表改了、樣式沒跟上會紅', () => {
    for (const [tier, dark] of Object.entries(INK_DARK_BY_TIER) as [keyof typeof INK_BY_TIER, number][]) {
      const light = INK_BY_TIER[tier];
      const rule = new RegExp(
        String.raw`\.star\[data-ink='${light}'\]\[data-ink-dark='${dark}'\]\s*\{\s*color:\s*light-dark\(var\(--ziwei-ink-${light}\),\s*var\(--ziwei-ink-${dark}\)\)`,
      );
      expect(css, `${tier} ${light}→${dark}`).toMatch(rule);
    }
  });

  it('starInkDark：輔煞星有暗色階；主星、雜曜、借星與亮色相同（null）', () => {
    expect(starInkDark('aux', false)).toBe(INK_DARK_BY_TIER.aux);
    expect(starInkDark('major', false)).toBeNull();
    expect(starInkDark('misc', false)).toBeNull();
    expect(starInkDark('aux', true)).toBeNull();
  });
});
