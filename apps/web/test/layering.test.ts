// 分層守門（ARCHITECTURE「分層」第 3 條）：前端不可以依賴 engine、knowledge、agent 與 pipelines。
// 時間換算與排盤規則只能在後端；前端需要的關係（例如三方四正）要由 DTO 帶來。
// 掃兩處：apps/web/package.json 的 dependencies／devDependencies，以及 apps/web/src 底下所有檔案的 import。
import {readFileSync, readdirSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {describe, expect, it} from 'vitest';

const WEB = join(dirname(fileURLToPath(import.meta.url)), '..');

/** 禁止的模組：套件名，或用相對路徑直接摸進對應的目錄 */
const FORBIDDEN: readonly {name: string; pattern: RegExp}[] = [
  {name: '@ziwei/engine', pattern: /^@ziwei\/engine(\/|$)|(^|\/)packages\/engine(\/|$)/},
  {name: '@ziwei/knowledge', pattern: /^@ziwei\/knowledge(\/|$)|(^|\/)packages\/knowledge(\/|$)/},
  {name: '@ziwei/agent', pattern: /^@ziwei\/agent(\/|$)|(^|\/)packages\/agent(\/|$)/},
  {name: 'pipelines', pattern: /(^|\/)pipelines(\/|$)|^@ziwei\/(ontology|pipeline)/},
];

const forbiddenOf = (specifier: string): string | null => FORBIDDEN.find((f) => f.pattern.test(specifier))?.name ?? null;

/** 抓出所有模組字串：import … from、export … from、副作用 import、動態 import()、require() */
const IMPORT_RE = /(?:\bimport\s+(?:[^'"`;]*?\sfrom\s*)?|\bexport\s+[^'"`;]*?\sfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*)(['"`])([^'"`]+)\1/g;
const specifiersOf = (source: string): string[] => [...source.matchAll(IMPORT_RE)].map((m) => m[2]!);

function walk(dir: string): string[] {
  return readdirSync(dir, {withFileTypes: true}).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return walk(p);
    return /\.(tsx?|jsx?|mjs|cjs|mts|cts)$/.test(e.name) ? [p] : [];
  });
}

describe('分層守門：偵測規則本身（正反例）', () => {
  it('抓得到各種 import 寫法', () => {
    const src = [
      "import {a} from '@ziwei/engine';",
      'import "@ziwei/knowledge";',
      "import type {B} from '@ziwei/agent/src/x';",
      "export * from '../../../pipelines/ontology/src/cli';",
      "const m = await import('@ziwei/engine');",
      "const r = require(\"../../packages/engine/src/index.ts\");",
      "import {\n  x,\n  y,\n} from '@ziwei/engine';",
    ].join('\n');
    expect(specifiersOf(src).map(forbiddenOf)).toEqual(['@ziwei/engine', '@ziwei/knowledge', '@ziwei/agent', 'pipelines', '@ziwei/engine', '@ziwei/engine', '@ziwei/engine']);
  });

  it('允許的模組不會誤報', () => {
    const ok = ['@ziwei/domain', '@ziwei/contracts', '@astryxdesign/core/Button', 'react', './chart/relations', '../engine-notes', '@ziwei/engineering'];
    expect(ok.map(forbiddenOf)).toEqual(ok.map(() => null));
  });
});

describe('分層守門：apps/web 不依賴 engine、knowledge、agent、pipelines', () => {
  it('package.json 的 dependencies／devDependencies', () => {
    const pkg = JSON.parse(readFileSync(join(WEB, 'package.json'), 'utf8')) as Record<string, Record<string, string> | undefined>;
    const deps = [...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.devDependencies ?? {})];
    // 空跑防護：確定真的讀到了相依清單
    expect(deps).toContain('@ziwei/contracts');
    expect(deps.filter((d) => forbiddenOf(d) !== null)).toEqual([]);
  });

  it('src 底下所有 import', () => {
    const files = walk(join(WEB, 'src'));
    const hits: string[] = [];
    let total = 0;
    for (const f of files) {
      for (const s of specifiersOf(readFileSync(f, 'utf8'))) {
        total++;
        const bad = forbiddenOf(s);
        if (bad) hits.push(`${f.slice(WEB.length + 1)}: ${s}`);
      }
    }
    // 空跑防護：掃得到檔案、也抓得到 import（數字只是下限，不是基準）
    expect(files.length).toBeGreaterThan(20);
    expect(total).toBeGreaterThan(100);
    expect(hits).toEqual([]);
  });
});
