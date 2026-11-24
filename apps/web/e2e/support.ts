// e2e 的共用工具：console／network 收集、axe 掃描、截圖、資料庫查詢、管理員 API、倪師層重起。
// 檔名不是 *.e2e.ts：Playwright 不會把它當成測試檔；vitest 也撿不到（只撿 test/**/*.test.*）。
import {spawnSync} from 'node:child_process';
import {readFileSync, writeFileSync, mkdirSync} from 'node:fs';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import AxeBuilder from '@axe-core/playwright';
import {expect, request as pwRequest} from '@playwright/test';
import type {APIRequestContext, Page, TestInfo} from '@playwright/test';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '../../..');
const COMPOSE = ['compose', '-f', resolve(REPO, 'deploy/compose.yml'), '--env-file', resolve(REPO, '.env')];

export const BASE_URL = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:8080';
export const OUTPUT_DIR = resolve(HERE, '..', process.env.E2E_OUTPUT_DIR ?? 'e2e-results');

/**
 * 來源標註在 /about（操作畫面與頁尾都不放聲明）：資料集名稱與 CC BY 4.0 的條款連結、倪師聲明、健康聲明
 * （apps/web/src/legal.ts）。另開一個分頁看，不動呼叫端目前所在的畫面與狀態。
 */
export async function expectAboutAttribution(page: Page): Promise<void> {
  const about = await page.context().newPage();
  try {
    await about.goto('/about');
    const main = about.getByRole('article');
    await expect(main.getByRole('link', {name: /紫微斗數開源解讀數據集 v4\.0/})).toHaveAttribute('href', 'https://github.com/Renhuai123/ziwei-doushu');
    await expect(main.getByRole('link', {name: /CC BY 4\.0/})).toHaveAttribute('href', /creativecommons\.org\/licenses\/by\/4\.0/);
    await expect(main).toContainText('禁止商用');
    await expect(main.getByRole('note')).toContainText('僅供參考、非醫療建議');
    // 上游的古籍全是改寫，沒有公有領域原文（packages/contracts/src/sources.ts）
    await expect(about.locator('body')).not.toContainText('古籍原文屬公有領域');
  } finally {
    await about.close();
  }
}

/** 操作畫面不放聲明（使用者 2026-11-24 決定）：目前畫面上查無健康聲明與頁尾 */
export async function expectNoDisclaimerOnScreen(page: Page): Promise<void> {
  await expect(page.getByRole('contentinfo')).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText('僅供參考、非醫療建議');
}

// ---- console 與 network ----

export interface Problem {
  kind: 'console' | 'pageerror' | 'response' | 'requestfailed';
  text: string;
}

/**
 * 收集未預期的 console error／warning、頁面例外、4xx/5xx 回應、失敗的請求。
 * allow：這個流程「預期會出現」的項目（例如未核可帳號問 AI 的 403）；每一項都要在呼叫端寫明理由。
 */
export class ProblemLog {
  readonly all: Problem[] = [];
  /** 不算問題、但要留紀錄的項目（見 requestfailed） */
  readonly benign: string[] = [];
  private pending: Promise<unknown>[] = [];
  private allowed: {re: RegExp; why: string}[] = [];

  constructor(page: Page) {
    // 2026-11-24 實測（本機 NVIDIA 驅動、headless Chromium 158）：只要頁面有 WebGL 畫布（fx 的紙紋與落墨），
    // Chromium 就會記一則 warning「GL Driver Message … GPU stall due to ReadPixels」。沒有截圖與錄影時也有（開 / 首載即出現），
    // 不是 e2e 工具造成；內容是驅動的效能提示，不是例外或失敗。只放行這一個固定句型，其餘 warning 照樣擋。
    this.allow(/console warning: \[\.WebGL-[0-9a-fx]+\]GL Driver Message \(OpenGL, Performance, GL_CLOSE_PATH_NV, High\): GPU stall due to ReadPixels/, 'Chromium 對 WebGL 畫布的驅動效能提示（fx 畫布存在就會有），非應用程式錯誤');
    page.on('console', (m) => {
      if (m.type() === 'error' || m.type() === 'warning') this.all.push({kind: 'console', text: `${m.type()}: ${m.text()} @ ${m.location().url}`});
    });
    page.on('pageerror', (e) => this.all.push({kind: 'pageerror', text: `${e.name}: ${e.message}`}));
    page.on('response', (r) => {
      if (r.status() >= 400) this.all.push({kind: 'response', text: `${r.status()} ${r.request().method()} ${new URL(r.url()).pathname}`});
    });
    page.on('requestfailed', (r) => {
      const text = `${r.failure()?.errorText ?? '?'} ${r.method()} ${new URL(r.url()).pathname}`;
      // Chromium 1234 對 204（沒有 body）的 fetch 一律回報 net::ERR_ABORTED，但回應已經完整收到（P5-2 用登出端點實測）。
      // 有收到 204 回應的不算失敗；另外記下來，報告看得到
      this.pending.push(
        r.response().then(
          (res) => (res?.status() === 204 ? this.benign.push(`${text}（已收到 204）`) : this.all.push({kind: 'requestfailed', text})),
          () => this.all.push({kind: 'requestfailed', text}),
        ),
      );
    });
  }

  allow(re: RegExp, why: string): void {
    this.allowed.push({re, why});
  }

  unexpected(): Problem[] {
    return this.all.filter((p) => !this.allowed.some((a) => a.re.test(`${p.kind} ${p.text}`)));
  }

  /** 寫進產物並斷言沒有未預期的項目 */
  async check(info: TestInfo): Promise<void> {
    await Promise.all(this.pending);
    const report = {all: this.all, benign: this.benign, allowed: this.allowed.map((a) => ({pattern: String(a.re), why: a.why})), unexpected: this.unexpected()};
    await info.attach('console-network.json', {body: JSON.stringify(report, null, 2), contentType: 'application/json'});
    writeArtifact(`console-network/${slug(info.title)}.json`, report);
    expect(report.unexpected, '未預期的 console／network 問題').toEqual([]);
  }
}

// ---- axe ----

/** 掃目前畫面：serious 與 critical 必須是 0。完整結果（含 moderate／minor）寫進產物。 */
export async function expectNoSeriousA11y(page: Page, info: TestInfo, screen: string): Promise<void> {
  // 等進場動畫（對話框淡入、安星順序）播完：半透明的中間畫格會被量成對比不足
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
  const result = await new AxeBuilder({page}).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
  const summary = result.violations.map((v) => ({id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.length, targets: v.nodes.slice(0, 5).map((n) => n.target.join(' ')), html: v.nodes.slice(0, 3).map((n) => n.html.slice(0, 200)), why: v.nodes.slice(0, 3).map((n) => n.failureSummary ?? '')}));
  const report = {screen, url: page.url(), violations: summary, passes: result.passes.length, incomplete: result.incomplete.length};
  writeArtifact(`axe/${screen}.json`, report);
  await info.attach(`axe-${screen}.json`, {body: JSON.stringify(report, null, 2), contentType: 'application/json'});
  const blocking = summary.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(blocking, `axe：「${screen}」的 serious／critical 違規`).toEqual([]);
}

// ---- 截圖與產物 ----

export function slug(s: string): string {
  return s.replace(/[\\/:*?"<>|\s]+/g, '-').slice(0, 80);
}

export function writeArtifact(rel: string, data: unknown): void {
  const file = resolve(OUTPUT_DIR, rel);
  mkdirSync(dirname(file), {recursive: true});
  writeFileSync(file, typeof data === 'string' ? data : JSON.stringify(data, null, 2));
}

export async function shot(page: Page, name: string): Promise<void> {
  const file = resolve(OUTPUT_DIR, 'screens', `${name}.png`);
  mkdirSync(dirname(file), {recursive: true});
  await page.screenshot({path: file, fullPage: true});
}

// ---- docker：資料庫、api log、重起 api ----

function docker(args: string[], opts: {input?: string; env?: NodeJS.ProcessEnv} = {}): string {
  const r = spawnSync('docker', [...COMPOSE, ...args], {encoding: 'utf8', input: opts.input, env: {...process.env, ...opts.env}, maxBuffer: 64 * 1024 * 1024});
  // 錯誤只帶 stderr 的末段：compose 的錯誤訊息不含 .env 的值
  if (r.status !== 0) throw new Error(`docker ${args.slice(0, 3).join(' ')} 失敗（exit ${r.status}）：${(r.stderr ?? '').slice(-500)}`);
  return r.stdout;
}

/**
 * 直接查部署的資料庫，回傳每列（tab 分隔）。密碼取自 postgres 容器自己的環境變數，不經過這個程序、不印出來。
 * SQL 從 stdin 送進去（不經過 shell 的引號）。
 */
export function sql(query: string): string[][] {
  const out = docker(['exec', '-T', 'postgres', 'sh', '-c', 'PGPASSWORD="$POSTGRES_PASSWORD" psql -h 127.0.0.1 -U ziwei -d ziwei -v ON_ERROR_STOP=1 -At -F "\t" -f -'], {input: query});
  return out
    .split(/\r?\n/)
    .filter((l) => l.length > 0)
    .map((l) => l.split('\t'));
}

/** api 容器從 since（ISO 時間）之後的 log，每行一個 JSON（apps/api 的 logger） */
export function apiLogs(since: string): Record<string, unknown>[] {
  return docker(['logs', '--no-color', '--no-log-prefix', '--since', since, 'api'])
    .split(/\r?\n/)
    .flatMap((l) => {
      try {
        const v: unknown = JSON.parse(l);
        return typeof v === 'object' && v !== null ? [v as Record<string, unknown>] : [];
      } catch {
        return [];
      }
    });
}

/** 以 compose 的環境變數覆寫 APP_NI_LAYER 重起 api（只重建 api 容器；.env 不動），等到 healthy */
export function restartApi(niLayer: 'on' | 'off'): void {
  docker(['up', '-d', '--no-deps', '--wait', 'api'], {env: {APP_NI_LAYER: niLayer === 'on' ? 'on' : ''}});
}

export async function health(): Promise<{status: string; knowledge: {status: string; niLayer?: string}}> {
  const r = await fetch(`${BASE_URL}/api/health`);
  return (await r.json()) as {status: string; knowledge: {status: string; niLayer?: string}};
}

// ---- 管理員 ----

export async function adminContext(): Promise<APIRequestContext> {
  const username = process.env.E2E_ADMIN_USER ?? 'e2eadmin';
  const file = process.env.E2E_ADMIN_PASSWORD_FILE;
  if (!file) throw new Error('沒有設定 E2E_ADMIN_PASSWORD_FILE（管理員密碼檔，第一行是密碼；管理員用 pnpm deploy:local:admin 建立）');
  const password = readFileSync(file, 'utf8').split(/\r?\n/)[0] ?? '';
  const login = await pwRequest.newContext({baseURL: BASE_URL});
  const r = await login.post('/api/auth/login', {data: {username, password}});
  expect(r.status(), '管理員登入').toBe(200);
  // session cookie 帶 Secure：APIRequestContext 對 http 不會自動送回（瀏覽器把 127.0.0.1 當安全來源，它不會），改成明確帶 Cookie 標頭
  const cookie = r.headersArray().find((h) => h.name.toLowerCase() === 'set-cookie')?.value.split(';')[0];
  await login.dispose();
  if (!cookie) throw new Error('管理員登入的回應沒有 Set-Cookie');
  return pwRequest.newContext({baseURL: BASE_URL, extraHTTPHeaders: {Cookie: cookie}});
}

/** e2e 每次跑都用新的使用者名稱（帳號最後會被刪除） */
export function uniqueName(prefix: string): string {
  return `${prefix}${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`;
}

// ---- 簡體殘留檢查 ----
import {toTraditionalUnprotected} from '../../../packages/zh/src/index';

/**
 * 「s2t 會改、但本身也是合法繁體」的字。用 toTraditionalUnprotected 逐字檢查簡體殘留時要排除，否則繁體文字會被誤判。
 * 前 15 個是 2026-11-24 對圖譜檔全部 textT 逐字掃出來的（凡 s2t 會改的字）；后、咸是 AGENTS.md「簡轉繁」列的易錯字。
 */
const VALID_TRADITIONAL = new Set([...'斗丑凶里云游采台干划于伙征占几后咸']);

/** 文字中仍是簡體的字（去重）。空陣列＝沒有簡體殘留。注意：OpenCC 不認得的簡體字抓不到（AGENTS.md「簡轉繁」） */
export function simplifiedResidue(text: string): string[] {
  const out = new Set<string>();
  for (const c of text) if (!VALID_TRADITIONAL.has(c) && toTraditionalUnprotected(c) !== c) out.add(c);
  return [...out];
}

/** 連結的「在新分頁中開啟」提示是 Astryx 加的無障礙文字（語系不同寫法不同），比對授權標示前先拿掉 */
export const withoutNewTabHint = (t: string): string => t.replace(/[（(](?:opens in new tab|在新分頁中開啟)[）)]/g, '').trim();
