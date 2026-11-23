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
    // 提示（info）：用預報藍當種子。Astryx 預設的 info 是飽和的 #0074E2，info 提示框的藍底與冷灰藍的世界不協調（P4-1 記下）
    info: '#1D5FA3',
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
    // 停用的文字（停用的時間層分頁等）：產生值在暗色只有 2.0:1（#45535F 對面色），改成在面色上約 4:1，
    // 仍比次要文字淡，看得出停用但讀得到字。亮色 #6F7F8C 對白 4.1:1，暗色 #7A8B98 對 #11222F 4.6:1
    '--color-text-disabled': ['#6F7F8C', '#7A8B98'],
  },
  components: {
    // 停用的按鈕：Astryx 預設把整顆按鈕降到 opacity 0.5，停用的主要按鈕在亮暗兩色都只剩約 2.8:1（P4-1 記下）。
    // 改成不透明、用停用文字色；實心的主要／破壞性按鈕換成淡底加細框，一眼看得出「現在按不了」，字仍讀得到。
    // Astryx 的停用是 aria-disabled（不是原生 disabled），所以用 :is([aria-disabled]) 選；載入中（aria-busy）不算停用。
    button: {
      base: {
        ':is([aria-disabled="true"]):not([aria-busy="true"])': {opacity: '1', color: 'var(--color-text-disabled)'},
      },
      'variant:primary': {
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
