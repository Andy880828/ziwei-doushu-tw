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

// ---- 用字一致（P8 W3-2c）：使用者看得到的字串裡，已統一掉的說法不可再出現 ----
// 統一方向：「收起」不用「收合」（與「展開」成對）、「保存」不用「儲存」、「重試」不用「再試一次」、
// /account 只叫「我的命盤」、讀取失敗寫「載入失敗」＋下一步（「查不到」只留給真的查無資料）、登入過期兩種、各一句：閘門過期 GATE_EXPIRED_TEXT（重新整理）、本站 session 401 SESSION_EXPIRED_TEXT（重新登入），
// 兩句都只住在 src/api/client.ts（SINGLE_HOME），其他檔一律引用常數。
// 只看得到字面值；註解先剝掉（註解裡談「收合」這個概念是正常的）。
const BANNED_COPY = ['收合', '儲存', '再試一次', '載不下來', '存不進去', '寫不出來', '我的帳號', '帳號與命盤', '暫時查不到', '暫時無法完成'];
/** 只准出現在一個檔案的句子（單一決定點） */
const SINGLE_HOME: Record<string, string> = {'登入已經失效': 'src/api/client.ts', '登入驗證已過期，請重新整理': 'src/api/client.ts'};

/** 粗略剝掉區塊註解、整行註解與行尾 ` // …`（字串裡不會有「空白＋//」的使用者文案） */
function stripComments(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/\s\/\/.*$/gm, '');
}

describe('使用者看得到的用字一致', () => {
  const files = listFiles(join(WEB_ROOT, 'src'), /\.(ts|tsx)$/).map((p) => relative(WEB_ROOT, p).replaceAll('\\', '/'));

  it('剝註解自身的正反例', () => {
    expect(stripComments("const a = '收合'; // 收合")).toContain("'收合'");
    expect(stripComments('const a = 1; // 收合')).not.toContain('收合');
    expect(stripComments('/* 收合 */\n{/* 儲存 */}')).not.toMatch(/收合|儲存/);
  });

  it('空跑防護：掃得到 src 的檔案', () => {
    expect(files.length).toBeGreaterThan(20);
  });

  it('src 沒有已統一掉的說法', () => {
    const bad = files.flatMap((f) =>
      stripComments(readFileSync(join(WEB_ROOT, f), 'utf8'))
        .split('\n')
        .flatMap((line, i) => BANNED_COPY.filter((w) => line.includes(w)).map((w) => `${f}:${i + 1}  「${w}」`)),
    );
    expect(bad, `改用統一說法（見本節開頭）：\n${bad.join('\n')}`).toEqual([]);
  });

  it('登入過期的兩句只住在 client.ts（其他檔引用常數）', () => {
    const hits = files.flatMap((f) => {
      const src = stripComments(readFileSync(join(WEB_ROOT, f), 'utf8'));
      return Object.entries(SINGLE_HOME).flatMap(([w, home]) => (src.includes(w) ? [{w, f, home}] : []));
    });
    // 空跑防護：兩句都要在它的家裡找得到
    for (const [w, home] of Object.entries(SINGLE_HOME)) expect(hits.some((h) => h.w === w && h.f === home), w).toBe(true);
    const stray = hits.filter((h) => h.f !== h.home).map((h) => `${h.f}  「${h.w}」`);
    expect(stray, `改成引用 src/api/client.ts 的常數：\n${stray.join('\n')}`).toEqual([]);
  });
});
