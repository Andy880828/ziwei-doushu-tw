// @vitest-environment node
// 守門：測試（vitest 與 e2e）不可用 CSS class 當選擇器。
// 契約見 src/testids.ts：role＋name ＞ data-testid ＞ 其他都不行。視覺翻修會整批改 class，靠 class 的測試會跟著壞。
// 偵測範圍：querySelector(All)／closest／matches／locator／waitForSelector／page.$／page.$$ 的第一個字串引數，
// 以及名稱帶 selector／sel 的字串常數。只看得到字面值，看不到執行期組出來的選擇器；`${…}` 內的運算式視為不透明（tid() 組的不含 class）。
import {readdirSync, readFileSync, statSync} from 'node:fs';
import {join, relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import {describe, expect, it} from 'vitest';

const WEB_ROOT = fileURLToPath(new URL('..', import.meta.url));
const SELF = 'test/selector-contract.test.ts';

interface Hit {
  line: number;
  selector: string;
}

/** 從 src 的 start 位置讀一個字串字面值（'…"…`…`），回傳內容與結尾位置；`${…}` 以 \u0000 取代。不是字串開頭回傳 null。 */
function readLiteral(src: string, start: number): {text: string; end: number} | null {
  const quote = src[start];
  if (quote !== "'" && quote !== '"' && quote !== '`') return null;
  let text = '';
  let i = start + 1;
  while (i < src.length) {
    const c = src[i]!;
    if (c === '\\') {
      text += src[i + 1] ?? '';
      i += 2;
      continue;
    }
    if (c === quote) return {text, end: i + 1};
    if (quote === '`' && c === '$' && src[i + 1] === '{') {
      let depth = 1;
      i += 2;
      while (i < src.length && depth > 0) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}') depth--;
        i++;
      }
      text += '\u0000';
      continue;
    }
    text += c;
    i++;
  }
  return null;
}

const CALL = /(?:\b(?:querySelectorAll|querySelector|closest|matches|locator|waitForSelector)|\.\$\$?)\s*(?:<[^()]*?>)?\(\s*/g;
const SELECTOR_CONST = /\b(?:const|let)\s+\w*(?:[Ss]elector|[Ss]el)\w*\s*(?::\s*string\s*)?=\s*/g;

/** 找出一份原始碼裡「拿去當選擇器的字串字面值」與它所在的行號 */
export function extractSelectorStrings(src: string): Hit[] {
  const hits: Hit[] = [];
  for (const re of [CALL, SELECTOR_CONST]) {
    re.lastIndex = 0;
    for (let m = re.exec(src); m; m = re.exec(src)) {
      const lit = readLiteral(src, m.index + m[0].length);
      if (lit) hits.push({line: src.slice(0, m.index).split('\n').length, selector: lit.text});
    }
  }
  return hits;
}

/** 選擇器字串裡有沒有 class 選擇器：`[class…]` 或 `.name`（先剔掉屬性值，避免 [href$=".pdf"] 誤判） */
export function hasClassSelector(selector: string): boolean {
  if (/\[\s*class\b/i.test(selector)) return true;
  const withoutAttrs = selector.replace(/\[[^\]]*\]/g, '[]');
  return /\.[A-Za-z_-]/.test(withoutAttrs);
}

function listFiles(dir: string, ext: RegExp): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? listFiles(p, ext) : ext.test(name) ? [p] : [];
  });
}

describe('偵測規則本身（正反例）', () => {
  it('抓得到 class 選擇器', () => {
    for (const s of ['.palace', '.palace[data-branch="x"]', 'div.foo', '.a .b', '[class*="banner"]', '[class="x"]', '.astryx-chat-composer-input [contenteditable]', 'section > .x', '\u0000.palace']) {
      expect(hasClassSelector(s), s).toBe(true);
    }
  });

  it('不誤判：testid、屬性、role、小數、檔名、屬性值裡的點', () => {
    for (const s of ['[data-testid="palace"]', '[data-testid="palace"][data-branch="ming"]', '[contenteditable]', '[role="alert"]', 'a', '\u0000[data-branch]', '[href$=".pdf"]', 'xpath=following-sibling::dd[1]', 'li:not([data-borrowed])']) {
      expect(hasClassSelector(s), s).toBe(false);
    }
    // 小數與檔名不是選擇器字串，本來就不會被當成選擇器抽出來
    expect(extractSelectorStrings("const n = 0.5; const f = 'foo.ts'; x.toBe(1.25)")).toEqual([]);
  });

  it('抽得到各種呼叫形式的字串引數，並帶出行號', () => {
    const src = [
      "a.querySelector('.x');",
      'b.querySelectorAll<HTMLElement>(`.y[data-k="${v}"]`);',
      "page.locator('.z').filter({hasText: 'q'});",
      "el.closest('.w');",
      "await page.$('.v');",
      "const rowSelector = '.row';",
      "page.getByTestId('palace');",
    ].join('\n');
    const hits = extractSelectorStrings(src);
    expect(hits.map((h) => h.line).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(hits.every((h) => hasClassSelector(h.selector))).toBe(true);
  });

  it('`${…}` 內的運算式視為不透明，不被當成 class', () => {
    const [hit] = extractSelectorStrings('x.locator(`${tid(TID.palace)}[data-sanfang]`)');
    expect(hit!.selector).toBe('\u0000[data-sanfang]');
    expect(hasClassSelector(hit!.selector)).toBe(false);
  });
});

describe('測試不可用 CSS class 當選擇器', () => {
  const files = [...listFiles(join(WEB_ROOT, 'test'), /\.(ts|tsx)$/), ...listFiles(join(WEB_ROOT, 'e2e'), /\.ts$/)]
    .map((p) => relative(WEB_ROOT, p).replaceAll('\\', '/'))
    .filter((p) => p !== SELF);
  const scanned = files.map((f) => ({file: f, hits: extractSelectorStrings(readFileSync(join(WEB_ROOT, f), 'utf8'))}));

  it('空跑防護：掃得到檔案，也掃得到選擇器字串', () => {
    expect(files.length).toBeGreaterThan(0);
    expect(files.some((f) => f.startsWith('e2e/'))).toBe(true);
    expect(files.some((f) => f.startsWith('test/'))).toBe(true);
    expect(scanned.reduce((n, s) => n + s.hits.length, 0)).toBeGreaterThan(0);
  });

  it('沒有 class 選擇器', () => {
    const bad = scanned.flatMap((s) => s.hits.filter((h) => hasClassSelector(h.selector)).map((h) => `${s.file}:${h.line}  ${JSON.stringify(h.selector)}`));
    expect(bad, `改用 role 或 data-testid（src/testids.ts）：\n${bad.join('\n')}`).toEqual([]);
  });
});
