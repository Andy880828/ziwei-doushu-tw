// 手寫樣式的結構守門（P7-W11c）：兩種在 jsdom 裡看不到、只有真瀏覽器才會壞的寫法，用掃 src/styles/*.css 擋下。
//   ① 捲動容器（overflow 是 auto／scroll）一定要是定位元素。否則裡面 position: absolute 的東西（.visually-hidden）
//      包含塊在它外面、不被它裁切，停在內容的靜態位置把整頁撐長（1440 實測：對話一長，文件往下多出約 5000px 空白）。
//   ② 不替 Astryx 元件（.astryx-*）寫 ::after／::before。觸控裝置上 Astryx 用 ::after 畫 44px 觸控熱區，
//      我們的樣式疊上去會被它的置中 translate 帶走（390 實測：分段選單的選中底線跑到欄名下面）。
import {readFileSync, readdirSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {createRequire} from 'node:module';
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

/**
 * ④ 解讀欄字級（P8 W1-5）：.talk-scale 的每一階都要把 Astryx 的字級 token 整組重新指派。
 * 漏一個 --font-size-* 那一級字不會變；漏一個 --text-*-size 用到它的元件（supporting、label…）不會變——
 * 畫面上只是「有些字沒放大」，不會壞，所以只有靜態掃得到。清單取自 Astryx 自己的 astryx.css：升級後多了 token 這條會紅。
 */
const ASTRYX_CSS = join(dirname(createRequire(import.meta.url).resolve('@astryxdesign/core/Collapsible')), '..', 'astryx.css');
function tokensOf(css: string, pattern: RegExp): string[] {
  return [...new Set(css.match(pattern) ?? [])].sort();
}
function declared(body: string): Set<string> {
  return new Set([...body.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]!));
}

describe('CSS 守門：解讀欄字級整組重新指派', () => {
  const astryx = readFileSync(ASTRYX_CSS, 'utf8');
  const fontSizes = tokensOf(astryx, /--font-size-[\w-]+(?=\s*:)/g);
  const textSizes = tokensOf(astryx, /--text-[\w-]+-size(?=\s*:)/g);
  const talk = rulesOf(readFileSync(join(STYLES, 'talk.css'), 'utf8'));

  it('掃得到 Astryx 的字級 token 與兩個放大階（空跑防護）', () => {
    expect(fontSizes.length).toBeGreaterThanOrEqual(12);
    expect(textSizes.length).toBeGreaterThanOrEqual(14);
    for (const size of ['lg', 'xl']) expect(talk.filter((r) => r.selectors.includes(`.talk-scale[data-text-size='${size}']`))).toHaveLength(1);
  });

  it('.talk-column 存了每個 --font-size-* 的別名；lg、xl 兩階各自宣告全部 --font-size-* 與 --text-*-size', () => {
    const column = talk.find((r) => r.selectors.includes('.talk-column') && /--fs0-/.test(r.body))!;
    expect(fontSizes.filter((t) => !declared(column.body).has(t.replace('--font-size-', '--fs0-')))).toEqual([]);
    for (const size of ['lg', 'xl']) {
      const body = declared(talk.find((r) => r.selectors.includes(`.talk-scale[data-text-size='${size}']`))!.body);
      expect({size, missing: [...fontSizes, ...textSizes].filter((t) => !body.has(t))}).toEqual({size, missing: []});
    }
  });
});

/**
 * ⑤ W3-2a 的兩條樣式契約（後果只有真瀏覽器量得到，所以掃靜態規則）：
 *   a. 輸入框要跟解讀欄字級：不可替 .talk-composer 釘 font-size（釘成標準字級＝假旋鈕，特大時輸入字與送出鈕大小不一）。
 *   b. 狀態點（問 AI 墨點 .talk-ask-dot、段落格 .ov-tab 的 ::after）一律絕對定位：出現與消失時字不位移（原本在行內，字會移 5–8px）。
 */
const POSITION_ABSOLUTE = /(^|;|\s)position\s*:\s*absolute\b/;
function composerFontSize(css: string): string[] {
  return rulesOf(css)
    .filter((r) => /(^|;|\s)font-size\s*:/.test(r.body))
    .flatMap((r) => r.selectors.filter((s) => /\.talk-composer(?![\w-])/.test(s)));
}
/** 狀態點的「共用外觀」規則（有 content 的 ::after，或 .talk-ask-dot 本身）裡沒有絕對定位的 */
function inFlowDots(css: string): string[] {
  return rulesOf(css)
    .filter((r) => r.selectors.some((s) => s === '.talk-ask-dot' || /^\.ov-tab\[data-state='\w+'\]::after$/.test(s)))
    .filter((r) => r.selectors.includes('.talk-ask-dot') || /(^|;|\s)content\s*:/.test(r.body))
    .filter((r) => !POSITION_ABSOLUTE.test(r.body))
    .map((r) => r.selectors.join(', '));
}

describe('CSS 守門：W3-2a 輸入框字級與狀態點', () => {
  const talk = readFileSync(join(STYLES, 'talk.css'), 'utf8');
  const overview = readFileSync(join(STYLES, 'overview.css'), 'utf8');

  it('偵測規則自身的正反例', () => {
    expect(composerFontSize('.talk-composer-bar .talk-composer { font-size: 1rem; }')).toHaveLength(1);
    expect(composerFontSize('.talk-composer-bar .talk-composer > div { border: 0; }\n.talk-composer-bar { font-size: 1rem }\n.talk-composer-x { font-size: 1px }')).toEqual([]);
    expect(inFlowDots('.talk-ask-dot { display: inline-block; }')).toHaveLength(1);
    expect(inFlowDots(".ov-tab[data-state='pending']::after,\n.ov-tab[data-state='failed']::after { content: ''; display: inline-block; }")).toHaveLength(1);
    expect(inFlowDots(".talk-ask-dot { position: absolute; }\n.ov-tab[data-state='pending']::after,\n.ov-tab[data-state='failed']::after { content: ''; position: absolute; }")).toEqual([]);
    expect(inFlowDots(".ov-tab[data-state='failed']::after { inline-size: 1px; }")).toEqual([]);
  });

  it('輸入框沒有釘字級；問 AI 墨點與 .ov-tab 狀態點都是絕對定位（空跑防護：規則掃得到）', () => {
    expect(rulesOf(talk).some((r) => r.selectors.includes('.talk-ask-dot'))).toBe(true);
    expect(rulesOf(overview).some((r) => r.selectors.some((s) => /^\.ov-tab\[data-state='\w+'\]::after$/.test(s)) && /content\s*:/.test(r.body))).toBe(true);
    expect(composerFontSize(talk)).toEqual([]);
    expect(inFlowDots(talk)).toEqual([]);
    expect(inFlowDots(overview)).toEqual([]);
  });
});
