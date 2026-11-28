// 流程 f：倪師層。預設 off → 改成 APP_NI_LAYER=on 重起 api（compose 的環境變數覆寫，.env 不動）→ 最後一定改回 off。
// off 時「服務可以正常解讀、小結卡沒有倪師單元」由 account-ai.e2e.ts 的 c 用真閘道驗；這裡驗同一組查詢在兩種設定下輸出確實不同。
//
// 單元鍵是用圖譜檔（sha256 4ac31193…）對下面這張盤、健康主題、asOf 2026-01-01 實際查出來的（P5-2 報告附查法）：
//   NC_KEYS   倪師層開啟時在讀本裡、關閉時被移除的單元（nc 分別是 mixed、pure、pure）
//   PLAIN_KEY 兩種設定都在讀本裡的一般單元（nc none）
// 圖譜重編後這些鍵可能對不上；那時這個測試會紅在「off 時 PLAIN_KEY 應該 200」或「on 時 NC_KEYS 應該 200」，照報告的查法重查即可。
import {expect, test} from '@playwright/test';
import type {Page} from '@playwright/test';
import {licenseLabelText} from '@ziwei/contracts';
import {skipReveal} from './forms';
import {ProblemLog, adminContext, expectAboutAttribution, simplifiedResidue, sql, withoutNewTabHint, health, restartApi, shot, uniqueName, writeArtifact} from './support';
import {TID, tid} from '../src/testids';

const BIRTH = {year: {calendar: 'minguo', era: 'minguo', year: 79}, date: {calendar: 'solar', month: 6, day: 15}, time: {kind: 'taiwan-clock', hour: 8, minute: 30, cityId: 'taipei'}, gender: 'male'};
const QUERY = {topic: 'health', asOf: '2026-01-01'};
const NC_KEYS = ['content:11177', 'content:1284688', 'render:1163'];
const PLAIN_KEY = 'content:10929';

interface Cards {
  status: number;
  body: {cards?: {key: string; status: 'ok' | 'unavailable'; nc: string; niContent: boolean; ncFree: boolean; license: string}[]; error?: {code: string; fields?: {path: string; code: string}[]}};
}

/** 在頁面裡打出處卡端點（session cookie 是 Secure，要由瀏覽器送） */
async function sources(page: Page, chartId: string, units: string[]): Promise<Cards> {
  const q = new URLSearchParams({...QUERY, units: units.join(',')}).toString();
  return page.evaluate(async (url) => {
    const r = await fetch(url);
    return {status: r.status, body: await r.json()};
  }, `/api/charts/${chartId}/sources?${q}`);
}

test('f 倪師層：off 時倪師單元被移除；on 時同一組查詢有倪師單元與 nc 標示；最後改回 off', async ({page}, info) => {
  const log = new ProblemLog(page);
  const result: Record<string, unknown> = {};
  expect((await health()).knowledge).toEqual({status: 'ready', niLayer: 'off'});

  // 使用者與命盤（這個流程不用 AI，不必核可）
  const name = uniqueName('e2eni');
  const password = `pw-${uniqueName('n')}-長密碼`;
  await page.goto('/account');
  const reg = await page.evaluate(
    async ({name, password, birth}) => {
      const r1 = await fetch('/api/auth/register', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({username: name, password})});
      const r2 = await fetch('/api/charts', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({name: '倪師層', profile: 'taiwan', birth})});
      return {register: r1.status, chart: r2.status, chartId: ((await r2.json()) as {chart: {id: string}}).chart.id};
    },
    {name, password, birth: BIRTH},
  );
  expect(reg).toMatchObject({register: 201, chart: 201});

  try {
    // off：一般單元查得到，沒有倪師標示；倪師單元被移除（200，每一個鍵都是 unavailable）
    const offPlain = await sources(page, reg.chartId, [PLAIN_KEY]);
    expect(offPlain.status).toBe(200);
    expect(offPlain.body.cards!.map((c) => [c.nc, c.niContent])).toEqual([['none', false]]);
    const offNc = await sources(page, reg.chartId, NC_KEYS);
    // 自 W7 起單一單元取不到只壞那一則：整體 200，每個倪師單元是 status unavailable，且不帶任何內容欄位
    expect(offNc.status).toBe(200);
    expect(offNc.body.cards!.map((c) => [c.key, c.status])).toEqual(NC_KEYS.map((k) => [k, 'unavailable']));
    expect(offNc.body.cards!.flatMap((c) => Object.keys(c).filter((k) => k !== 'key' && k !== 'status'))).toEqual([]);
    result.off = {plain: offPlain, nc: offNc};

    restartApi('on');
    expect((await health()).knowledge).toEqual({status: 'ready', niLayer: 'on'});
    const onNc = await sources(page, reg.chartId, NC_KEYS);
    expect(onNc.status).toBe(200);
    expect(onNc.body.cards!.map((c) => [c.key, c.nc, c.niContent])).toEqual([
      ['content:11177', 'mixed', true],
      ['content:1284688', 'pure', true],
      ['render:1163', 'pure', true],
    ]);
    const onPlain = await sources(page, reg.chartId, [PLAIN_KEY]);
    expect(onPlain.body.cards!.map((c) => [c.nc, c.niContent])).toEqual([['none', false]]);
    result.on = {plain: onPlain, nc: onNc};
    // 倪師單元的授權標示不自相矛盾：用 API 實際查到的 license／nc 餵 contracts 的 licenseLabel（出處卡只用它；畫面渲染由 web 單元測試守）
    for (const c of onNc.body.cards!) {
      const t = licenseLabelText(c.license, c.nc as 'none' | 'pure' | 'mixed');
      expect(t, `${c.key} 的授權標示`).toContain('CC BY-NC-SA 4.0');
      expect(t).toContain('禁止商用');
      expect(t, `${c.key} 不可是單獨的「授權 CC BY 4.0」`).not.toMatch(/^授權 CC BY 4\.0/);
    }
    // 真的讓 AI 在 on 時用小結卡整理：有倪師單元的卡，畫面上的授權標示不是單獨的 CC BY 4.0，也沒有簡體字
    const userId = sql(`SELECT id FROM users WHERE username = '${name}';`)[0]![0]!;
    const admin = await adminContext();
    expect((await admin.post(`/api/admin/users/${userId}/ai-approval`, {data: {grantUsd: '1'}})).status()).toBe(200);
    await admin.dispose();
    // 核可後第一次打開已保存的盤會自動生成總覽（約 US$0.12，與倪師層無關；總覽由 account-ai 的 c 驗）。
    // 這裡攔下那一次 run、回後端「已經生成過」的 409（前端把 409 當成不用處理、重讀一次），省下這筆花費
    log.allow(/response 409 POST \/api\/charts\/[^/]+\/overview\/run/, '本測試攔下總覽自動生成（route.fulfill 409），不是後端錯誤');
    log.allow(/console error: Failed to load resource: the server responded with a status of 409/, '同上：瀏覽器對 409 一定會在 console 記一筆');
    await page.route(/\/api\/charts\/[^/]+\/overview\/run$/, (route) =>
      route.request().method() === 'POST' ? route.fulfill({status: 409, contentType: 'application/json', body: JSON.stringify({error: {code: 'overview_exists'}})}) : route.fallback(),
    );
    await page.goto(`/chart?id=${reg.chartId}`);
    await skipReveal(page);
    const input = page.getByTestId(TID.talkComposer).locator('[contenteditable]');
    await input.click();
    await page.keyboard.type('查詢健康主題的斷語，用小結卡整理，請優先挑選標示「倪師內容」的單元，一句話回答。');
    await page.keyboard.press('Enter');
    const answer = page.getByTestId(TID.talkAnswer).last();
    await expect(answer).toHaveAttribute('data-status', 'done', {timeout: 200_000});
    const cards = page.getByTestId(TID.summaryCard);
    await expect(cards.first(), '模型沒有出小結卡（機率事件；重跑）').toBeVisible({timeout: 30_000});
    await expect(page.getByTestId(TID.cardQuote).first()).toBeVisible({timeout: 30_000});
    const niCards = page.locator(`${tid(TID.cardQuote)}[data-ni]`);
    expect(await niCards.count(), 'AI 沒有選到倪師單元，無法驗畫面上的授權標示（重跑或調整問法）').toBeGreaterThan(0);
    const niLicenses = (await niCards.getByTestId(TID.cardLicense).allTextContents()).map(withoutNewTabHint);
    for (const t of niLicenses) {
      expect(t).toContain('禁止商用');
      expect(t).toContain('CC BY-NC-SA 4.0');
      expect(t).not.toMatch(/^授權 CC BY 4\.0/);
    }
    expect(simplifiedResidue((await cards.allTextContents()).join(''))).toEqual([]);
    result.onCards = {niLicenses};
    // 花費（帳號刪除後帳本跟著刪，先記下來；報告用）
    await expect(answer).toHaveAttribute('data-status', 'done');
    const [usage] = sql(`SELECT count(*), coalesce(-sum(amount_usd), 0)::text FROM ai_quota_ledger WHERE user_id = '${userId}' AND kind = 'usage';`);
    result.cost = {ledgerCalls: Number(usage![0]), usd: usage![1]};
    writeArtifact('f-cost.json', result.cost);
    await shot(page, 'f-ni-on-summary-card');
    // /about 在 on 時照樣有來源標註與倪師聲明（倪師聲明在 off 時也顯示，見 PROGRESS 待審 ⑨）
    await page.goto('/');
    await expectAboutAttribution(page);
    await shot(page, 'f-ni-on-footer');
  } finally {
    restartApi('off');
    writeArtifact('f-ni-layer.json', result);
  }
  expect((await health()).knowledge).toEqual({status: 'ready', niLayer: 'off'});
  // 重起之後 session 仍有效（存在資料庫）：清掉這個測試帳號
  await page.goto('/account');
  // 先等帳號頁自己的 GET /charts 回來（清單出現這張盤）再刪帳號：不等的話那筆請求會在 DELETE 之後才到，
  // 帳號已不存在而回 401（P7 與 P8 W0-4 各出現一次，api log 實測 DELETE 204 之後 5 ms 才到）
  await expect(page.getByRole('region', {name: '已保存的命盤'}).getByRole('link', {name: '倪師層'})).toBeVisible();
  const del = await page.evaluate(async (password) => (await fetch('/api/me', {method: 'DELETE', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({password})})).status, password);
  expect(del).toBe(204);
  await log.check(info);
});
