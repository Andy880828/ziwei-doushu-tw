// 流程 f：倪師層。預設 off → 改成 APP_NI_LAYER=on 重起 api（compose 的環境變數覆寫，.env 不動）→ 最後一定改回 off。
// off 時「服務可以正常解讀、出處卡沒有倪師單元」由 account-ai.e2e.ts 的 c 用真閘道驗；這裡驗同一組查詢在兩種設定下輸出確實不同。
//
// 單元鍵是用圖譜檔（sha256 4ac31193…）對下面這張盤、健康主題、asOf 2026-01-01 實際查出來的（P5-2 報告附查法）：
//   NC_KEYS   倪師層開啟時在讀本裡、關閉時被移除的單元（nc 分別是 mixed、pure、pure）
//   PLAIN_KEY 兩種設定都在讀本裡的一般單元（nc none）
// 圖譜重編後這些鍵可能對不上；那時這個測試會紅在「off 時 PLAIN_KEY 應該 200」或「on 時 NC_KEYS 應該 200」，照報告的查法重查即可。
import {expect, test} from '@playwright/test';
import type {Page} from '@playwright/test';
import {licenseLabelText} from '@ziwei/contracts';
import {skipReveal} from './forms';
import {ProblemLog, adminContext, expectFooterAttribution, simplifiedResidue, sql, withoutNewTabHint, health, restartApi, shot, uniqueName, writeArtifact} from './support';
import {TID, tid} from '../src/testids';

const BIRTH = {year: {calendar: 'minguo', era: 'minguo', year: 79}, date: {calendar: 'solar', month: 6, day: 15}, time: {kind: 'taiwan-clock', hour: 8, minute: 30, cityId: 'taipei'}, gender: 'male'};
const QUERY = {topic: 'health', asOf: '2026-01-01'};
const NC_KEYS = ['content:11177', 'content:1284688', 'render:1163'];
const PLAIN_KEY = 'content:10929';

interface Cards {
  status: number;
  body: {cards?: {key: string; nc: string; niContent: boolean; ncFree: boolean; license: string}[]; error?: {code: string; fields?: {path: string; code: string}[]}};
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
  log.allow(/response 400 GET \/api\/charts\/[0-9a-f-]+\/sources/, '倪師層 off 時查倪師單元，400 not_in_reading 是這個流程要驗的結果');
  log.allow(/console error: Failed to load resource: the server responded with a status of 400/, '同上：瀏覽器對 400 一定會在 console 記一筆');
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
    // off：一般單元查得到，沒有倪師標示；倪師單元被移除（400 not_in_reading，每一個鍵都被指出來）
    const offPlain = await sources(page, reg.chartId, [PLAIN_KEY]);
    expect(offPlain.status).toBe(200);
    expect(offPlain.body.cards!.map((c) => [c.nc, c.niContent])).toEqual([['none', false]]);
    const offNc = await sources(page, reg.chartId, NC_KEYS);
    expect(offNc.status).toBe(400);
    expect(offNc.body.error!.fields!.map((f) => f.code)).toEqual(['not_in_reading', 'not_in_reading', 'not_in_reading']);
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
    // 真的讓 AI 在 on 時打開出處卡：有倪師單元的卡，畫面上的授權標示不是單獨的 CC BY 4.0，也沒有簡體字
    const userId = sql(`SELECT id FROM users WHERE username = '${name}';`)[0]![0]!;
    const admin = await adminContext();
    expect((await admin.post(`/api/admin/users/${userId}/ai-approval`, {data: {grantUsd: '1'}})).status()).toBe(200);
    await admin.dispose();
    await page.goto(`/chart?id=${reg.chartId}`);
    await skipReveal(page);
    const input = page.getByTestId(TID.talkChat).locator('[contenteditable]');
    await input.click();
    await page.keyboard.type('查詢健康主題的斷語，打開出處卡，請優先挑選標示「倪師內容」的單元，一句話回答。');
    await page.keyboard.press('Enter');
    const answer = page.getByTestId(TID.talkAnswer).last();
    await expect(answer).toHaveAttribute('data-status', 'done', {timeout: 200_000});
    const cards = page.getByRole('region', {name: '出處'});
    await expect(cards).toHaveAttribute('data-state', 'ready', {timeout: 30_000});
    const niCards = cards.locator(`${tid(TID.sourceCard)}[data-ni]`);
    expect(await niCards.count(), 'AI 沒有選到倪師單元，無法驗畫面上的授權標示（重跑或調整問法）').toBeGreaterThan(0);
    const niLicenses = (await niCards.getByTestId(TID.cardLicense).allTextContents()).map(withoutNewTabHint);
    for (const t of niLicenses) {
      expect(t).toContain('禁止商用');
      expect(t).toContain('CC BY-NC-SA 4.0');
      expect(t).not.toMatch(/^授權 CC BY 4\.0/);
    }
    expect(simplifiedResidue((await cards.textContent()) ?? '')).toEqual([]);
    result.onCards = {niLicenses};
    await shot(page, 'f-ni-on-source-cards');
    // 頁尾在 on 時照樣有來源標註（倪師聲明在 off 時也顯示，見 PROGRESS 待審 ⑨）
    await page.goto('/');
    await expectFooterAttribution(page);
    await expect(page.getByRole('contentinfo')).toContainText('禁止商用');
    await shot(page, 'f-ni-on-footer');
  } finally {
    restartApi('off');
    writeArtifact('f-ni-layer.json', result);
  }
  expect((await health()).knowledge).toEqual({status: 'ready', niLayer: 'off'});
  // 重起之後 session 仍有效（存在資料庫）：清掉這個測試帳號
  await page.goto('/account');
  const del = await page.evaluate(async (password) => (await fetch('/api/me', {method: 'DELETE', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({password})})).status, password);
  expect(del).toBe(204);
  await log.check(info);
});
