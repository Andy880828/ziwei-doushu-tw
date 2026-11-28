// 手寫樣式的結構守門（P7-W11c）：兩種在 jsdom 裡看不到、只有真瀏覽器才會壞的寫法，用掃 src/styles/*.css 擋下。
//   ① 捲動容器（overflow 是 auto／scroll）一定要是定位元素。否則裡面 position: absolute 的東西（.visually-hidden）
//      包含塊在它外面、不被它裁切，停在內容的靜態位置把整頁撐長（1440 實測：對話一長，文件往下多出約 5000px 空白）。
//   ② 不替 Astryx 元件（.astryx-*）寫 ::after／::before。觸控裝置上 Astryx 用 ::after 畫 44px 觸控熱區，
//      我們的樣式疊上去會被它的置中 translate 帶走（390 實測：分段選單的選中底線跑到欄名下面）。
import {readFileSync, readdirSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {describe, expect, it} from 'vitest';

const STYLES = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'styles');

interface Rule {
  selectors: string[];
  body: string;
}

/** 只取最內層的「選擇器 { 宣告 }」（@media 包著的也算）；註解先拿掉 */
function rulesOf(css: string): Rule[] {
  const src = css.replace(/\/\*[\s\S]*?\*\//g, '');
  return [...src.matchAll(/([^{};]+)\{([^{}]*)\}/g)].map((m) => ({
    selectors: m[1]!.trim().split(',').map((s) => s.trim().replace(/\s+/g, ' ')).filter(Boolean),
    body: m[2]!,
  }));
}

const SCROLLS = /(^|;|\s)overflow(-x|-y|-block|-inline)?\s*:\s*[^;]*\b(auto|scroll)\b/;
const POSITIONED = /(^|;|\s)position\s*:\s*(relative|absolute|fixed|sticky)\b/;

/** ① 有捲動、但同一個選擇器（同檔任何一條規則）從沒設定成定位元素的 */
function unpositionedScrollers(css: string): string[] {
  const rules = rulesOf(css);
  const positioned = new Set(rules.filter((r) => POSITIONED.test(r.body)).flatMap((r) => r.selectors));
  return rules.filter((r) => SCROLLS.test(r.body)).flatMap((r) => r.selectors.filter((s) => !positioned.has(s)));
}

/** ② 替 .astryx-* 寫偽元素的選擇器 */
const ASTRYX_PSEUDO = /\.astryx-[\w-]+(\[[^\]]*\]|:[\w-]+(\([^)]*\))?)*::?(after|before)\b/;
function astryxPseudo(css: string): string[] {
  return rulesOf(css).flatMap((r) => r.selectors.filter((s) => ASTRYX_PSEUDO.test(s)));
}

/**
 * ③ 解讀欄內捲動的規則：欄內唯一的捲動容器是 .talk-panel（P8 W1-2）。欄、對話紀錄、總覽、卡片自己再捲動，
 * 就會出現兩條捲動條、或輸入框被捲走（舊的 .chart-talk 與 .talk-log 就是）。
 * 靠選擇器的名字認「欄內」：.chart-talk、.talk-*、.ov-*、.card-*、.summary-card、.palace-detail 開頭的 class。
 */
const COLUMN_SELECTOR = /\.(chart-talk|talk-[\w-]+|ov-[\w-]+|card-[\w-]+|summary-card|palace-detail)\b/;
function columnScrollers(css: string): string[] {
  return rulesOf(css)
    .filter((r) => SCROLLS.test(r.body))
    .flatMap((r) => r.selectors.filter((sel) => COLUMN_SELECTOR.test(sel) && !/\.talk-panel\b/.test(sel)));
}

const files = readdirSync(STYLES).filter((f) => f.endsWith('.css'));

describe('CSS 守門：偵測規則本身（正反例）', () => {
  it('① 抓得到沒定位的捲動容器（含 @media 裡、overflow-x、簡寫），定位過的不報', () => {
    const bad = '.a { overflow-y: auto; }\n@media (x) { .b { overflow: hidden scroll; } }\n.c { overflow-x: auto }';
    expect(unpositionedScrollers(bad)).toEqual(['.a', '.b', '.c']);
    const ok = '.a { position: relative; }\n@media (x) { .a { overflow-y: auto; } }\n.d { overflow: hidden; }\n.e { overflow: auto; position: sticky; }';
    expect(unpositionedScrollers(ok)).toEqual([]);
    // 註解裡的字不算
    expect(unpositionedScrollers('/* .z { overflow: auto } */ .y { color: red; }')).toEqual([]);
  });

  it('② 抓得到 .astryx-* 的 ::after／::before（含屬性與狀態），自己的 class 不報', () => {
    const bad = '.astryx-segmented-control-item[data-selected]::after { content: ""; }\n.astryx-button:hover::before{}\n.x, .astryx-chip:not(.y)::after {}';
    expect(astryxPseudo(bad)).toEqual(['.astryx-segmented-control-item[data-selected]::after', '.astryx-button:hover::before', '.astryx-chip:not(.y)::after']);
    expect(astryxPseudo('.ink-switch::after {} .astryx-segmented-control-item > span {}')).toEqual([]);
  });
});

describe('CSS 守門：解讀欄單一捲動容器（偵測規則的正反例）', () => {
  it('③ 抓得到欄內其他元素的捲動（含 @media 裡、簡寫），.talk-panel 與欄外的不報', () => {
    expect(columnScrollers('.chart-page .chart-talk { overflow-y: auto; }\n.talk-log { max-block-size: 60vh; overflow-y: auto; }\n@media (x) { .ov-sections { overflow: hidden auto; } }')).toEqual(['.chart-page .chart-talk', '.talk-log', '.ov-sections']);
    expect(columnScrollers('@media (x) { .talk-panel { overflow-y: auto; } }\n.shell-nav { overflow-x: auto; }\n.talk-log { overflow: hidden; }')).toEqual([]);
  });
});

describe('CSS 守門：apps/web/src/styles', () => {
  it('掃得到檔案與捲動容器（空跑防護）', () => {
    expect(files.length).toBeGreaterThanOrEqual(8);
    const scrollers = files.flatMap((f) => rulesOf(readFileSync(join(STYLES, f), 'utf8')).filter((r) => SCROLLS.test(r.body)));
    expect(scrollers.length).toBeGreaterThanOrEqual(3);
  });

  it('① 捲動容器都是定位元素', () => {
    const found = files.flatMap((f) => unpositionedScrollers(readFileSync(join(STYLES, f), 'utf8')).map((s) => `${f}: ${s}`));
    expect(found).toEqual([]);
  });

  it('③ 解讀欄裡只有 .talk-panel 會捲動（欄、對話紀錄、總覽、卡片都不捲）', () => {
    const found = files.flatMap((f) => columnScrollers(readFileSync(join(STYLES, f), 'utf8')).map((sel) => `${f}: ${sel}`));
    expect(found).toEqual([]);
    // 空跑防護：.talk-panel 的捲動規則真的在（改名或搬走時這條會紅，而不是 ③ 靜默變成什麼都沒掃）
    const panel = files.flatMap((f) => rulesOf(readFileSync(join(STYLES, f), 'utf8'))).filter((r) => r.selectors.includes('.talk-panel') && SCROLLS.test(r.body));
    expect(panel.length).toBe(1);
  });

  it('② 沒有替 Astryx 元件寫 ::after／::before', () => {
    const found = files.flatMap((f) => astryxPseudo(readFileSync(join(STYLES, f), 'utf8')).map((s) => `${f}: ${s}`));
    expect(found).toEqual([]);
  });
});
