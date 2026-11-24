// @vitest-environment node
// 守門：聲明常數只准 AboutScreen 取用（使用者 2026-11-24 決定：操作畫面不放聲明，全部集中在 /about）。
// 靜態稽核 src/screens/ 與 src/agent/ 的原始碼。它只看得到「字面 import／使用常數名」；
// 把聲明文字手寫成字串貼進畫面，它抓不到——那一段由瀏覽器巡檢（查無聲明文字）補。
import {readFileSync, readdirSync} from 'node:fs';
import {dirname, join, relative, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {describe, expect, it} from 'vitest';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const GUARDED = ['screens', 'agent'] as const;
const DISCLAIMER_NAMES = ['HEALTH_DISCLAIMER', 'GENERAL_DISCLAIMER', 'NI_CONTENT_NOTICE'] as const;

/** 豁免：檔案 → 允許的常數與理由。每筆都要附理由，且必須真的用到（死條目會紅）。 */
const EXEMPT: Record<string, {names: readonly string[]; reason: string}> = {
  'screens/AboutScreen.tsx': {names: DISCLAIMER_NAMES, reason: '聲明的唯一歸屬'},
  'agent/ChatPanel.tsx': {
    names: ['NI_CONTENT_NOTICE'],
    reason: '出處卡腳註的倪師授權標示（每則引文旁的授權標註，AGENTS.md「授權」）；W7 重做出處卡時重評是否搬到 /about',
  },
};

function walk(dir: string): string[] {
  return readdirSync(dir, {withFileTypes: true}).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return walk(p);
    return /\.tsx?$/.test(e.name) ? [p] : [];
  });
}

/** 去掉註解再比對：註解提到常數名不算使用 */
const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

const FILES = GUARDED.flatMap((d) => walk(join(SRC, d)));
const usage = (file: string): string[] => {
  const code = stripComments(readFileSync(file, 'utf8'));
  return DISCLAIMER_NAMES.filter((n) => new RegExp(`(?<![A-Za-z_])${n}(?![A-Za-z_])`).test(code));
};
const rel = (f: string) => relative(SRC, f).split(sep).join('/');

describe('聲明常數只在 AboutScreen', () => {
  it('空跑防護：掃得到畫面與 agent 檔案，且 AboutScreen 真的在其中', () => {
    expect(FILES.length).toBeGreaterThan(5);
    expect(FILES.map(rel)).toContain('screens/AboutScreen.tsx');
  });

  it('其餘檔案不使用聲明常數（豁免除外）', () => {
    const violations = FILES.flatMap((f) => {
      const allowed = EXEMPT[rel(f)]?.names ?? [];
      return usage(f).filter((n) => !allowed.includes(n)).map((n) => `${rel(f)} 使用了 ${n}`);
    });
    expect(violations).toEqual([]);
  });

  it('豁免清單沒有死條目、每筆有理由', () => {
    for (const [file, {names, reason}] of Object.entries(EXEMPT)) {
      expect(reason.length, file).toBeGreaterThan(5);
      const used = usage(join(SRC, file));
      for (const n of names) expect(used, `${file} 豁免了 ${n} 卻沒用到`).toContain(n);
    }
  });

  it('偵測規則自身：註解裡的常數名不算、真的 import 才算', () => {
    expect(stripComments('// HEALTH_DISCLAIMER\nconst a = 1;')).not.toContain('HEALTH_DISCLAIMER');
    expect(stripComments("import {HEALTH_DISCLAIMER} from '../legal';")).toContain('HEALTH_DISCLAIMER');
  });
});
