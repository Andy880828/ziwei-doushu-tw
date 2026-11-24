// 「水墨宣紙」主題：設計方向見 apps/web/.impeccable/surfaces/src-screens-chartviewscreen-tsx.md。
// 改完要跑 `pnpm --filter @ziwei/web theme:build` 再 `pnpm exec astryx theme add shuimo`；
// 產生的 src/astryx-themes.ts 與 shuimo.js／shuimo.css 不手改。升級 Astryx 後必須重建。
// 所有色值都是 [亮色, 暗色]。暗色是墨底（自己定的色票），不是把紙反相。
import {defineTheme} from '@astryxdesign/core/theme';
import {themePalette} from '@astryxdesign/core/palette';
import {neutralTheme} from '@astryxdesign/theme-neutral';

export const colorModes = ['light', 'dark'];

type Pair = [light: string, dark: string];

/**
 * 水墨色票的單一決定點。對比守門測試（test/theme-contrast.test.ts）直接 import 這份，
 * 所以色值只在這裡寫一次；改這裡，測試就會重算。
 * 墨五階由深到淺：焦、濃、重、淡、清（暗色是墨底，所以「焦」是最亮的灰白）。
 */
export const ziweiColors = {
  paper: ['#F1F1EC', '#131412'],
  ink1: ['#0C0C0C', '#F0F0EA'],
  ink2: ['#2B2B2B', '#D6D6CF'],
  ink3: ['#3E3E3C', '#BDBDB5'],
  // 淡、清只給大字（暗星、空宮）與線條，不給內文；亮色都壓到 3:1 以上，守住「線條 ≥ 3」
  ink4: ['#7C7C75', '#8F8F88'],
  ink5: ['#8A8A82', '#76766F'],
  // 次要文字（內文等級，≥ 4.5）
  secondary: ['#6C6C65', '#9A9A93'],
  // 花青：只給 AI 指盤
  huaqing: ['#2F5D8A', '#6FA3D6'],
  // 四化：祿、權、忌沿用草圖；科改藤黃（草圖的花青科與 AI 指盤撞色）
  sihuaLu: ['#4F8F6B', '#6DBE93'],
  sihuaQuan: ['#A5562B', '#D98B5E'],
  sihuaKe: ['#A67A1F', '#D4A93F'],
  sihuaJi: ['#B23A48', '#E27A86'],
  // 四化圓點裡的字：亮色用白，暗色圓點變亮，字改墨底色
  onFill: ['#FFFFFF', '#131412'],
  // 面（卡片、彈出層）：比紙略亮／略浮起一階，不加框
  surface: ['#F6F6F2', '#1A1B19'],
  popover: ['#FAFAF7', '#222320'],
} satisfies Record<string, Pair>;

const c = ziweiColors;

export const shuimoTheme = defineTheme({
  name: 'shuimo',
  extends: neutralTheme,
  palette: themePalette({
    // 主要動作與目前選取是墨，不是彩色：花青留給 AI 指盤
    accent: '#2B2B2B',
    neutral: '#77776F',
    danger: '#B23A48',
    info: '#2F5D8A',
    vibrancy: 20,
    recipe: 'astryx-oklch-v2',
  }),
  typography: {
    // 中文字級不可過小：本文 16px，級距 1.2
    scale: {base: 16, ratio: 1.2},
    // 黑體（介面與 AI 自己的話）：@fontsource-variable/noto-sans-tc 在 main.tsx 載入（SIL OFL 1.1）
    body: {family: 'Noto Sans TC Variable', fallbacks: '"Noto Sans TC", "PingFang TC", "Microsoft JhengHei", system-ui, sans-serif'},
    // 標題用楷體（霞鶩文楷 TC，SIL OFL 1.1，main.tsx 載入 400 與 700）
    heading: {family: 'LXGW WenKai TC', fallbacks: '"Noto Sans TC Variable", "Noto Sans TC", "PingFang TC", "Microsoft JhengHei", serif'},
  },
  // 筆畫收邊：圓角 0–2px
  radius: {base: 2, multiplier: 0.5},
  // 慢而柔：墨在紙上暈開，不是彈出
  motion: {tempo: 1.4, character: 'standard'},
  tokens: {
    '--color-background-body': c.paper,
    '--color-background-surface': c.surface,
    '--color-background-card': c.surface,
    '--color-background-popover': c.popover,
    '--color-text-primary': c.ink1,
    '--color-text-secondary': c.secondary,
    // 停用文字：比次要文字淡、仍讀得到（≥ 3:1）
    '--color-text-disabled': c.ink4,
  },
  components: {
    // 停用的按鈕：Astryx 預設把整顆按鈕降到 opacity 0.5，停用的主要按鈕只剩約 2.8:1。
    // 改成不透明、用停用文字色；實心按鈕換成淡底加細框。Astryx 的停用是 aria-disabled，載入中（aria-busy）不算停用。
    button: {
      base: {
        ':is([aria-disabled="true"]):not([aria-busy="true"])': {opacity: '1', color: 'var(--color-text-disabled)'},
      },
      // 主要動作（排盤、登入、註冊…）是一顆不規則的墨點，不是圓角矩形（草圖 r2-pick 的「送出」）。
      'variant:primary': {
        borderRadius: '40% 60% 55% 45% / 60% 50% 50% 40%',
        paddingInline: 'var(--spacing-5)',
        ':is([aria-disabled="true"]):not([aria-busy="true"])': {
          backgroundColor: 'var(--color-background-muted)',
          boxShadow: 'inset 0 0 0 1px var(--color-border-emphasized)',
        },
      },
      'variant:destructive': {
        ':is([aria-disabled="true"]):not([aria-busy="true"])': {
          backgroundColor: 'var(--color-background-muted)',
          boxShadow: 'inset 0 0 0 1px var(--color-border-emphasized)',
        },
      },
    },
  },
  localTokens: {
    '--ziwei-paper': c.paper,
    '--ziwei-ink-1': c.ink1,
    '--ziwei-ink-2': c.ink2,
    '--ziwei-ink-3': c.ink3,
    '--ziwei-ink-4': c.ink4,
    '--ziwei-ink-5': c.ink5,
    '--ziwei-huaqing': c.huaqing,
    '--ziwei-huaqing-wash': ['#2F5D8A47', '#6FA3D640'],
    '--ziwei-sihua-lu': c.sihuaLu,
    '--ziwei-sihua-quan': c.sihuaQuan,
    '--ziwei-sihua-ke': c.sihuaKe,
    '--ziwei-sihua-ji': c.sihuaJi,
    '--ziwei-on-fill': c.onFill,
    '--ziwei-font-kai': '"LXGW WenKai TC", "Noto Serif TC", serif',
    // 舊變數先對應到新值，讓舊樣式不壞；各包重寫自己的樣式檔時再拿掉
    '--ziwei-shell': c.paper,
    '--ziwei-on-shell': c.ink1,
    '--ziwei-on-shell-muted': c.secondary,
    '--ziwei-annotation': c.huaqing,
    '--ziwei-annotation-wash': ['#2F5D8A47', '#6FA3D640'],
    '--ziwei-trine-line': c.ink2,
    '--ziwei-grid-line': c.ink5,
  },
});
