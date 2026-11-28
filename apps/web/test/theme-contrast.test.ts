// @vitest-environment node
// 守門：水墨主題的色票對比（WCAG 2.x 相對亮度），亮、暗各一組。
// 色值只有一個決定點：src/themes/shuimo/shuimoTheme.ts 的 ziweiColors；本檔不寫第二份色碼。
// 門檻：內文 ≥ 4.5；大字、線條、圖形 ≥ 3。
// 只算「宣告好的前景／背景配對」：新增一個用法就要在 PAIRS 加一列，否則不會被檢查（這是它看不到的地方）。
// 另外檢查：產生的 shuimo.css 含每個色值（防止改了主題檔卻沒重跑 theme:build）。
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {describe, expect, it} from 'vitest';
import {ziweiColors} from '../src/themes/shuimo/shuimoTheme';

type ColorKey = keyof typeof ziweiColors;
type Mode = 'light' | 'dark';
const MODES: readonly Mode[] = ['light', 'dark'];

function channel(v: number): number {
  const s = v / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string): number {
  if (!/^#[0-9a-fA-F]{6}$/.test(hex)) throw new Error(`不是 #RRGGBB 色碼：${hex}`);
  const ch = (i: number): number => channel(parseInt(hex.slice(i, i + 2), 16));
  return 0.2126 * ch(1) + 0.7152 * ch(3) + 0.0722 * ch(5);
}

export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

const pick = (key: ColorKey, mode: Mode): string => ziweiColors[key][mode === 'light' ? 0 : 1];

interface Pair {
  fg: ColorKey;
  bg: ColorKey;
  min: number;
  use: string;
}

const TEXT = 4.5;
const GRAPHIC = 3;
const PAIRS: readonly Pair[] = [
  {fg: 'ink1', bg: 'paper', min: TEXT, use: '焦墨：內文、亮星'},
  {fg: 'ink2', bg: 'paper', min: TEXT, use: '濃墨：宮名、盤框'},
  {fg: 'ink3', bg: 'paper', min: TEXT, use: '重墨：輔星'},
  {fg: 'ink4', bg: 'paper', min: GRAPHIC, use: '淡墨：暗星、空宮（大字）'},
  {fg: 'ink5', bg: 'paper', min: GRAPHIC, use: '清墨：格線'},
  {fg: 'secondary', bg: 'paper', min: TEXT, use: '次要文字'},
  {fg: 'ink1', bg: 'surface', min: TEXT, use: '卡片面上的內文'},
  {fg: 'secondary', bg: 'surface', min: TEXT, use: '卡片面上的次要文字'},
  {fg: 'ink1', bg: 'popover', min: TEXT, use: '彈出層內文'},
  {fg: 'ink4', bg: 'surface', min: GRAPHIC, use: '停用文字'},
  {fg: 'huaqing', bg: 'paper', min: TEXT, use: '花青：AI 指盤的文字與線'},
  {fg: 'sihuaLu', bg: 'paper', min: TEXT, use: '祿（星曜小字 .star-sihua，11px 粗體）'},
  {fg: 'sihuaQuan', bg: 'paper', min: TEXT, use: '權（星曜小字）'},
  {fg: 'sihuaKe', bg: 'paper', min: TEXT, use: '科（星曜小字）'},
  {fg: 'sihuaJi', bg: 'paper', min: TEXT, use: '忌（星曜小字）'},
  {fg: 'onFill', bg: 'sihuaLu', min: TEXT, use: '祿圓點裡的字（11px 粗體）'},
  {fg: 'onFill', bg: 'sihuaQuan', min: TEXT, use: '權圓點裡的字（11px 粗體）'},
  {fg: 'onFill', bg: 'sihuaKe', min: TEXT, use: '科圓點裡的字（11px 粗體）'},
  {fg: 'onFill', bg: 'sihuaJi', min: TEXT, use: '忌圓點裡的字（11px 粗體）'},
  {fg: 'onFill', bg: 'huaqing', min: TEXT, use: 'AI 註記編號圓點裡的字'},
  // P6-W9b 控制件（base.css、chart-page.css）：沒有底色塊之後，狀態全靠字色、墨線、墨點與底線
  {fg: 'secondary', bg: 'paper', min: TEXT, use: '開關（關）、分段控制未選中的字'},
  {fg: 'ink1', bg: 'paper', min: GRAPHIC, use: '開關（開）的墨線、分段控制的選中墨點、聚焦的輸入框底線'},
  {fg: 'ink4', bg: 'paper', min: GRAPHIC, use: '輸入框底線、文字鈕底線'},
];

describe('水墨主題對比守門', () => {
  it('空跑防護：配對表不是空的，且對比函式算得對（黑白 21:1、同色 1:1）', () => {
    expect(PAIRS.length).toBeGreaterThan(10);
    expect(contrast('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrast('#F1F1EC', '#F1F1EC')).toBe(1);
  });

  it('PAIRS 引用的色名都存在於 ziweiColors', () => {
    for (const p of PAIRS) {
      expect(ziweiColors, p.fg).toHaveProperty(p.fg);
      expect(ziweiColors, p.bg).toHaveProperty(p.bg);
    }
  });

  for (const mode of MODES) {
    describe(mode === 'light' ? '亮色（宣紙）' : '暗色（墨底）', () => {
      for (const p of PAIRS) {
        it(`${p.use}：${p.fg} 對 ${p.bg} ≥ ${p.min}`, () => {
          const fg = pick(p.fg, mode);
          const bg = pick(p.bg, mode);
          const ratio = contrast(fg, bg);
          expect(ratio, `${p.fg} ${fg} 對 ${p.bg} ${bg} = ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(p.min);
        });
      }
    });
  }

  it('墨五階由深到淺單調（亮色越來越亮、暗色越來越暗），不會有兩階糊成一階', () => {
    const keys: ColorKey[] = ['ink1', 'ink2', 'ink3', 'ink4', 'ink5'];
    for (const mode of MODES) {
      const l = keys.map((k) => luminance(pick(k, mode)));
      for (let i = 1; i < l.length; i += 1) {
        const [cur, prev] = [l[i] ?? NaN, l[i - 1] ?? NaN];
        if (mode === 'light') expect(cur, `${keys[i]} 亮色`).toBeGreaterThan(prev);
        else expect(cur, `${keys[i]} 暗色`).toBeLessThan(prev);
      }
    }
  });

  it('產生的 shuimo.css 含每個色值（改了主題檔卻沒重跑 theme:build 會紅）', () => {
    const css = readFileSync(fileURLToPath(new URL('../src/themes/shuimo/shuimo.css', import.meta.url)), 'utf8').toLowerCase();
    for (const [name, [light, dark]] of Object.entries(ziweiColors)) {
      expect(css, `${name} 亮色 ${light}`).toContain(light.toLowerCase());
      expect(css, `${name} 暗色 ${dark}`).toContain(dark.toLowerCase());
    }
  });

  // 主題變數寫成 [亮, 暗] 陣列時，產生器會輸出 light-dark(亮, 暗)。值本身含逗號（字型清單）
  // 就會變成多引數的 light-dark()，整個宣告失效、var() 靜默退回繼承值（P6-W3a 實測 --ziwei-font-kai）。
  // 亮暗相同的值要寫成單一字串。
  it('產生的 shuimo.css 裡每個 light-dark() 都恰好兩個引數', () => {
    const css = readFileSync(fileURLToPath(new URL('../src/themes/shuimo/shuimo.css', import.meta.url)), 'utf8');
    const calls: string[] = [];
    for (let i = css.indexOf('light-dark('); i !== -1; i = css.indexOf('light-dark(', i + 1)) {
      let depth = 0;
      let j = i + 'light-dark('.length;
      const start = j;
      for (; j < css.length; j++) {
        if (css[j] === '(') depth++;
        else if (css[j] === ')') {
          if (depth === 0) break;
          depth--;
        }
      }
      calls.push(css.slice(start, j));
    }
    expect(calls.length, '空跑防護：產生檔裡應該有 light-dark()').toBeGreaterThan(10);
    const topLevelArgs = (s: string) => {
      let depth = 0;
      let n = 1;
      for (const ch of s) {
        if (ch === '(') depth++;
        else if (ch === ')') depth--;
        else if (ch === ',' && depth === 0) n++;
      }
      return n;
    };
    expect(topLevelArgs('#fff, rgb(0, 0, 0)'), '正例：函式內的逗號不算').toBe(2);
    expect(topLevelArgs('"A", serif, "A", serif'), '反例：字型清單').toBe(4);
    const bad = calls.filter((c) => topLevelArgs(c) !== 2);
    expect(bad, '多引數的 light-dark()').toEqual([]);
  });
});

// 宣紙底紋（P7-W5）：纖維是疊在紙上的淡墨（ink-3 × 濃度），紙面最暗處就是濃度峰值那一點。
// 濃度只有一個決定點：base.css 的 --paper-grain-*（三組預設，三組都驗，挑哪組都不會掉到門檻下）。
// 遮罩峰值以 1 計（shader 輸出夾在 0..1，實測 1 倍貼圖最大 252/255），所以這是上界。
describe('宣紙底紋：紙面最暗處的對比', () => {
  const css = readFileSync(fileURLToPath(new URL('../src/styles/base.css', import.meta.url)), 'utf8');
  const num = (name: string): number => {
    const m = new RegExp(`${name}\\s*:\\s*([\\d.]+)\\s*;`).exec(css);
    if (!m) throw new Error(`base.css 找不到 ${name}`);
    return Number(m[1]);
  };
  const PRESETS = ['weak', 'medium', 'strong'] as const;

  const mix = (bg: string, fg: string, a: number): string => {
    const ch = (hex: string, i: number) => parseInt(hex.slice(i, i + 2), 16);
    const out = [1, 3, 5].map((i) => Math.round(ch(bg, i) * (1 - a) + ch(fg, i) * a));
    return `#${out.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  };

  it('三組預設由弱到強、--paper-grain 選的是其中一組', () => {
    const v = PRESETS.map((p) => num(`--paper-grain-${p}`));
    expect(v[0]).toBeGreaterThan(0);
    expect(v[0]).toBeLessThan(v[1]!);
    expect(v[1]).toBeLessThan(v[2]!);
    expect(css).toMatch(/--paper-grain\s*:\s*var\(--paper-grain-(weak|medium|strong)\)\s*;/);
    expect(mix('#000000', '#FFFFFF', 0.5), '混色函式自身').toBe('#808080');
  });

  for (const preset of PRESETS) {
    for (const mode of MODES) {
      it(`${preset}／${mode === 'light' ? '亮' : '暗'}：最暗處對 ink-4 ≥ ${GRAPHIC}、對內文 ≥ ${TEXT}`, () => {
        const a = num(`--paper-grain-${preset}`) * (mode === 'dark' ? num('--paper-grain-dark-ratio') : 1);
        const darkest = mix(pick('paper', mode), pick('ink3', mode), a);
        const r4 = contrast(pick('ink4', mode), darkest);
        const r1 = contrast(pick('ink1', mode), darkest);
        expect(r4, `ink4 對 ${darkest}（alpha ${a.toFixed(3)}）= ${r4.toFixed(2)}`).toBeGreaterThanOrEqual(GRAPHIC);
        expect(r1, `ink1 對 ${darkest} = ${r1.toFixed(2)}`).toBeGreaterThanOrEqual(TEXT);
      });
    }
  }
});
