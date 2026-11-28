// 命盤頁「兩欄 vs sheet」斷點的守門（P8 W2-2）。決定點只有 src/chart/layout-query.ts 的 TWO_COLUMN_MEDIA；
// CSS 讀不到 TS 常數，所以每個含 60rem 的 @media 必須逐字帶那一串。只改一邊（舊的 max-width: 60rem 留在某個檔）就紅，
// 紅的訊息指出是哪個檔、哪一條。
// 不在守門範圍（刻意不跟著版面斷點）：48rem 的觸控目標（`max-width: 48rem, pointer: coarse`，外殼／排盤／帳號頁）、
// board.css 的 @container（量的是盤自己的寬度，不是視窗）。
import {readFileSync, readdirSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {describe, expect, it} from 'vitest';
import {SHEET_QUERY, TWO_COLUMN_MEDIA} from '../src/chart/layout-query';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');

/** 每個 @media 的條件字串（註解先拿掉、空白正規化）。只認「@media 開頭到 {」，不管裡面的規則 */
function mediaQueries(css: string): string[] {
  const src = css.replace(/\/\*[\s\S]*?\*\//g, '');
  return [...src.matchAll(/@media\s+([^{]+)\{/g)].map((m) => m[1]!.trim().replace(/\s+/g, ' '));
}

/** 版面斷點的 @media：含 60rem（兩欄的寬度門檻）者，必須帶 TWO_COLUMN_MEDIA；回傳不合格的 */
function offendingBreakpoints(css: string): string[] {
  return mediaQueries(css).filter((q) => q.includes('60rem') && !q.includes(TWO_COLUMN_MEDIA));
}

function walk(dir: string): string[] {
  return readdirSync(dir, {withFileTypes: true}).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
}
const cssFiles = readdirSync(join(SRC, 'styles')).filter((f) => f.endsWith('.css'));

describe('版面斷點守門：偵測規則本身（正反例）', () => {
  it('抓得到舊寫法與只改一半的寫法，放行逐字相同的寫法', () => {
    expect(offendingBreakpoints('@media (max-width: 60rem) { .a { x: y } }')).toHaveLength(1);
    expect(offendingBreakpoints('@media (width > 60rem) and (height <= 56rem) { .a { x: y } }')).toHaveLength(1);
    expect(offendingBreakpoints('@media ((width > 60rem) or (width > 50rem)) { .a { x: y } }')).toHaveLength(1);
    expect(offendingBreakpoints(`@media ${TWO_COLUMN_MEDIA} { .a { x: y } }`)).toEqual([]);
    expect(offendingBreakpoints(`@media not ${TWO_COLUMN_MEDIA} {\n .a { x: y } }`)).toEqual([]);
    expect(offendingBreakpoints(`@media ${TWO_COLUMN_MEDIA} and (height <= 56rem) { .a { x: y } }`)).toEqual([]);
    expect(offendingBreakpoints('@media (max-width: 48rem), (pointer: coarse) { .a { x: y } }')).toEqual([]);
    expect(offendingBreakpoints('/* @media (max-width: 60rem) { */ .a { x: y }')).toEqual([]);
  });
});

describe('版面斷點守門：全 repo 只有一個決定點', () => {
  it('空跑防護：掃得到版面斷點（命盤頁、解讀欄、盤各至少一條）', () => {
    for (const f of ['chart-page.css', 'talk.css', 'board.css']) {
      const n = mediaQueries(readFileSync(join(SRC, 'styles', f), 'utf8')).filter((q) => q.includes(TWO_COLUMN_MEDIA)).length;
      expect(n, `${f} 帶版面斷點的 @media 數`).toBeGreaterThan(0);
    }
  });

  it.each(cssFiles)('src/styles/%s：含 60rem 的 @media 都逐字帶 TWO_COLUMN_MEDIA', (f) => {
    const bad = offendingBreakpoints(readFileSync(join(SRC, 'styles', f), 'utf8'));
    expect(bad, `${f} 的版面斷點與 src/chart/layout-query.ts 不一致：${bad.join('；')}`).toEqual([]);
  });

  it('TS 原始碼：layout-query.ts 以外不得再寫 60rem', () => {
    const offenders = walk(SRC)
      .filter((p) => /\.(ts|tsx)$/.test(p) && !p.endsWith('layout-query.ts'))
      .filter((p) => /60rem/.test(readFileSync(p, 'utf8')));
    expect(offenders, '這些檔又寫了 60rem，版面斷點只能從 chart/layout-query.ts 取').toEqual([]);
  });

  it('sheet 條件就是兩欄條件的反面（JS 用 SHEET_QUERY）', () => {
    expect(SHEET_QUERY).toBe(`not ${TWO_COLUMN_MEDIA}`);
  });
});
