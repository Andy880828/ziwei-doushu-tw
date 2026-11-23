// 「預報圖」主題：設計方向見 apps/web/DESIGN.md。
// 改完要跑 `pnpm --filter @ziwei/web theme:build` 再 `pnpm exec astryx theme add yubao`；
// 產生的 src/astryx-themes.ts 與 yubao.js／yubao.css 不手改。升級 Astryx 後必須重建。
// 所有色值都是 [亮色, 暗色]。
import {defineTheme} from '@astryxdesign/core/theme';
import {themePalette} from '@astryxdesign/core/palette';
import {neutralTheme} from '@astryxdesign/theme-neutral';

export const colorModes = ['light', 'dark'];

export const yubaoTheme = defineTheme({
  name: 'yubao',
  extends: neutralTheme,
  palette: themePalette({
    // 預報藍：主要動作、目前選取
    accent: '#1D5FA3',
    // 冷灰藍：預報圖海面與底圖的中性色
    neutral: '#5A6B78',
    danger: '#B3261E',
    vibrancy: 45,
    recipe: 'astryx-oklch-v2',
  }),
  typography: {
    // 中文字級不可過小：本文 16px，級距 1.2（Operate 介面用固定 rem 級距，不用流體字級）
    scale: {base: 16, ratio: 1.2},
    // 字型檔由 @fontsource-variable/noto-sans-tc 在 main.tsx 載入（SIL OFL 1.1）
    body: {family: 'Noto Sans TC Variable', fallbacks: '"Noto Sans TC", "PingFang TC", "Microsoft JhengHei", system-ui, sans-serif'},
    heading: {family: 'Noto Sans TC Variable', fallbacks: '"Noto Sans TC", "PingFang TC", "Microsoft JhengHei", system-ui, sans-serif'},
  },
  // 預報圖的圖框接近直角：圓角收小
  radius: {base: 4, multiplier: 0.75},
  // 介面在任務中：動作要快、不表演
  motion: {tempo: 1, character: 'crisp'},
  tokens: {
    // 底：亮色是預報圖的淡海面，暗色是夜間雷達回波圖的深海軍藍
    '--color-background-body': ['#EDF2F5', '#0B1823'],
    '--color-background-surface': ['#FFFFFF', '#11222F'],
    '--color-background-card': ['#FFFFFF', '#132736'],
    '--color-background-popover': ['#FFFFFF', '#1A3144'],
  },
  localTokens: {
    // 外框色帶（頁首）：氣象署式的海軍藍，整條頁首都是它
    '--ziwei-shell': ['#0E3A5B', '#163D5A'],
    '--ziwei-on-shell': ['#FFFFFF', '#E3EDF4'],
    '--ziwei-on-shell-muted': ['#B9CFE0', '#8FA9BD'],
    // 預報註記橘：只給 AI 指盤（聚焦宮位、註記編號）。註記畫在宮格上方一層，不改宮格本身的顏色
    '--ziwei-annotation': ['#B85A00', '#F2A65A'],
    '--ziwei-annotation-wash': ['#B85A001F', '#F2A65A29'],
    // 三方四正連線：等壓線式的虛線
    '--ziwei-trine-line': ['#5A6B78', '#8FA3B3'],
    // 四化（資料系列色）：祿綠、權紫、科藍、忌紅
    '--ziwei-sihua-lu': ['#1F7A45', '#5FC88A'],
    '--ziwei-sihua-quan': ['#6B3FA0', '#B595E8'],
    '--ziwei-sihua-ke': ['#1D5FA3', '#7DB3EC'],
    '--ziwei-sihua-ji': ['#B3261E', '#F2837B'],
    // 命盤格線
    '--ziwei-grid-line': ['#C9D5DE', '#294257'],
  },
});
