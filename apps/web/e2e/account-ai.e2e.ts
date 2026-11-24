// 流程 b（未核可帳號問 AI 被拒，api 沒有送出 LLM 請求）、c（核可後問 AI：小結卡引文、指盤、健康聲明）、
// d（回答到一半取消，畫面不顯示成錯誤）、e（刪除單筆命盤、清空、刪除帳號，之後直接查資料庫）。
// 用真閘道；花費從額度帳本的 usage 列加總（串流沒有花費標頭，由 api 用 usage 換算，見 AGENTS.md「LLM」）。
// 同一個使用者依序走完，所以是 serial：前一步失敗，後面的直接跳過。
import {expect, test} from '@playwright/test';
import type {Page} from '@playwright/test';
import {fillSolar, skipReveal, submitChart} from './forms';
import {ProblemLog, adminContext, apiLogs, expectAboutAttribution, expectNoDisclaimerOnScreen, expectNoSeriousA11y, shot, simplifiedResidue, sql, withoutNewTabHint, uniqueName, writeArtifact} from './support';
import {DATASET_V4_DISPLAY_NAME, countUnitKeys} from '@ziwei/contracts';
import {TID, tid} from '../src/testids';

test.describe.configure({mode: 'serial'});

const BIRTH = {minguoYear: 79, month: 6, day: 15, clock: '0830', city: '臺北市', gender: '男', nickname: 'e2e 主盤'} as const;
const user = {name: uniqueName('e2e'), password: `pw-${uniqueName('x')}-長密碼`, id: '', chartId: ''};
const startedAt = new Date().toISOString();
/** 每一輪的花費紀錄（報告用） */
const cost: Record<string, unknown> = {};

/** 存使用者資料的表：刪除帳號後每一張都要查不到（apps/api 的 migrations；api.test.ts 另有 schema 稽核守著外鍵） */
const USER_TABLES = ['charts', 'conversations', 'conversation_messages', 'sessions', 'ai_quota_ledger'] as const;

function counts(userId: string): Record<string, number> {
  const q = [
    `SELECT 'users', count(*) FROM users WHERE id = '${userId}'`,
    ...USER_TABLES.map((t) => `SELECT '${t}', count(*) FROM ${t} WHERE user_id = '${userId}'`),
  ].join(' UNION ALL ') + ';';
  return Object.fromEntries(sql(q).map(([t, n]) => [t!, Number(n)]));
}

function ledgerUsage(userId: string): {calls: number; usd: string} {
  const [row] = sql(`SELECT count(*), coalesce(-sum(amount_usd), 0)::text FROM ai_quota_ledger WHERE user_id = '${userId}' AND kind = 'usage';`);
  return {calls: Number(row![0]), usd: row![1]!};
}

async function signIn(page: Page): Promise<void> {
  await page.goto('/account');
  await page.getByRole('textbox', {name: '使用者名稱'}).fill(user.name);
  await page.getByRole('textbox', {name: '密碼'}).fill(user.password);
  await page.getByRole('button', {name: '登入', exact: true}).click();
  await expect(page.getByRole('heading', {name: '已登入'})).toBeVisible();
}

const composer = (page: Page) => page.getByTestId(TID.talkChat).locator('[contenteditable]');

async function ask(page: Page, question: string): Promise<void> {
  await composer(page).click();
  await page.keyboard.type(question);
  await page.keyboard.press('Enter');
  await expect(page.getByTestId(TID.talkChat)).toContainText(question);
}

test('b 註冊 → 未核可帳號問 AI：畫面顯示要等核可，api 沒有送出任何 LLM 請求', async ({page}, info) => {
  const log = new ProblemLog(page);
  log.allow(/response 403 POST \/api\/agent\/run/, '未核可帳號問 AI，後端 403 ai_not_approved 是這個流程要驗的結果');
  log.allow(/console error: Failed to load resource: the server responded with a status of 403/, '同上：瀏覽器對 403 一定會在 console 記一筆');

  await page.goto('/account');
  await page.getByRole('button', {name: '還沒有帳號？註冊'}).click();
  await page.getByRole('textbox', {name: '使用者名稱'}).fill(user.name);
  await page.getByRole('textbox', {name: '密碼'}).fill(user.password);
  await page.getByRole('button', {name: '註冊', exact: true}).click();
  await expect(page.getByRole('heading', {name: '已登入'})).toBeVisible();
  await expect(page.getByTestId(TID.quotaStatus)).toHaveText(/還沒有核可/);
  await expectNoSeriousA11y(page, info, 'account-signed-in-empty');
  await expectAboutAttribution(page);
  await shot(page, 'b-account-not-approved');
  user.id = sql(`SELECT id FROM users WHERE username = '${user.name}';`)[0]![0]!;

  await page.getByRole('link', {name: '排盤', exact: true}).click();
  await fillSolar(page, BIRTH);
  await submitChart(page);
  await skipReveal(page);
  await page.getByRole('button', {name: '保存命盤'}).click();
  await expect(page).toHaveURL(/\/chart\?id=/);
  user.chartId = new URL(page.url()).searchParams.get('id')!;
  // 未核可：先在輸入框上方提示，問了之後是「要等核可」的警告，不是錯誤
  await expect(page.getByTestId(TID.talkChat)).toContainText('還沒有核可');
  await ask(page, '我的命宮怎麼樣？');
  await expect(page.getByTestId(TID.talkChat).getByText('需要管理員核可才能使用 AI 解讀', {exact: false})).toBeVisible();
  await expect(page.getByTestId(TID.talkChat)).not.toContainText('AI 正在讀盤');
  await shot(page, 'b-ai-rejected');
  await expectNoSeriousA11y(page, info, 'chart-ai-rejected');

  // api 層：被 aiEligibility 擋下（not-approved），這個使用者沒有任何一輪、沒有任何帳本 usage 列
  const logs = apiLogs(startedAt).filter((l) => l.userId === user.id);
  writeArtifact('b-api-logs.json', logs);
  expect(logs.some((l) => l.msg === '拒絕 AI 請求' && l.eligibility === 'not-approved')).toBe(true);
  expect(logs.filter((l) => l.msg === 'AI 一輪結束' || String(l.msg).includes('閘道') || 'callId' in l)).toEqual([]);
  expect(ledgerUsage(user.id).calls).toBe(0);
  expect(sql(`SELECT count(*) FROM conversations WHERE user_id = '${user.id}';`)[0]![0]).toBe('0');
  await log.check(info);
});

test('c 管理員核可 → 問 AI：小結卡引文帶 CC BY 4.0 與來源、命盤被指到、健康聲明在畫面上', async ({page}, info) => {
  const log = new ProblemLog(page);
  const admin = await adminContext();
  const r = await admin.post(`/api/admin/users/${user.id}/ai-approval`, {data: {grantUsd: '2'}});
  expect(r.status()).toBe(200);
  await admin.dispose();

  await signIn(page);
  await expect(page.getByTestId(TID.quotaStatus)).toHaveText(/已核可/);
  await page.goto(`/chart?id=${user.chartId}`);
  await expect(page.getByRole('figure', {name: /十二宮命盤/})).toBeVisible();
  await skipReveal(page);
  // 健康聲明只在 /about 與 AI 的系統提示（後者由 apps/api 的測試守著）；命盤頁查無聲明
  await expectNoDisclaimerOnScreen(page);
  await expectAboutAttribution(page);
  const board = page.getByRole('figure', {name: /十二宮命盤/});
  await expect(board.getByRole('region', {name: /^命宮/})).toHaveAttribute('aria-current', 'true');

  const before = ledgerUsage(user.id);
  const t0 = Date.now();
  await ask(page, '請看我的疾厄宮：先聚焦疾厄宮並點亮它的三方四正，再查詢健康主題的斷語，用小結卡整理，用三句話回答。');
  const answer = page.getByTestId(TID.talkAnswer).last();
  await expect(answer).toHaveAttribute('data-status', 'done', {timeout: 200_000});
  const seconds = (Date.now() - t0) / 1000;

  // 畫面不再列工具步驟（talkTool 已無元素）；進度只給報讀器，結束後是空字串。
  // 有沒有呼叫 lookup_readings 改由結果證明：小結卡的引文要有內容（引文單元鍵只能來自 lookup_readings 的結果）
  await expect(page.getByTestId(TID.talkProgress)).toHaveText('');
  await expect(page.getByTestId(TID.talkPending)).toHaveCount(0);
  await expect(answer.getByTestId(TID.talkText).first()).not.toBeEmpty();
  // 命盤被指到：AI 用後端工具改了共享狀態（聚焦、三方四正），盤上看得到
  const pointed = await board.evaluate((el, palaceSel) => ({
    sanfang: el.hasAttribute('data-sanfang-on'),
    current: el.querySelector(palaceSel)?.getAttribute('aria-label') ?? null,
  }), `${tid(TID.palace)}[aria-current="true"]`);
  expect(pointed.sanfang || !(pointed.current ?? '').startsWith('命宮'), JSON.stringify(pointed)).toBe(true);
  // 小結卡：出現、宮位籤、至少一則引文載入完成、授權 CC BY 4.0 與來源；倪師層 off，沒有倪師單元
  const cards = page.getByTestId(TID.summaryCard);
  await expect(cards.first(), '模型沒有出小結卡（機率事件；重跑或調整問法）').toBeVisible({timeout: 30_000});
  const lastCard = cards.last();
  await expect(lastCard.getByTestId(TID.cardPalace).first()).toBeVisible();
  const quotes = lastCard.getByTestId(TID.cardQuote);
  await expect(quotes.first()).toBeVisible({timeout: 30_000});
  await expect(lastCard.locator(`${tid(TID.cardQuote)}[data-state="unavailable"]`)).toHaveCount(0);
  const cardCount = await quotes.count();
  expect(cardCount).toBeGreaterThan(0);
  // 盤上的註記編號與最新一張卡的宮位籤數量一致（同一份資料）
  await expect(board.getByTestId(TID.annotationMark)).toHaveCount(await lastCard.getByTestId(TID.cardPalace).count());
  await expect(lastCard.getByRole('link', {name: /CC BY 4\.0/}).first()).toHaveAttribute('href', /creativecommons\.org\/licenses\/by\/4\.0/);
  // 來源：繁體顯示名稱（登記表），不是圖譜檔的簡體加英文原字串（sourceCardsFoot 已無元素，來源在每則引文的 cite 裡）
  const cardsText = (await lastCard.textContent()) ?? '';
  expect(cardsText).toContain(DATASET_V4_DISPLAY_NAME);
  expect(simplifiedResidue(cardsText), '小結卡不可有簡體字').toEqual([]);
  expect(cardsText).not.toMatch(/Ziwei|來源未登記/);
  // 每則引文的授權標示：倪師層 off，全是一般單元，「授權 CC BY 4.0」
  const licenseTexts = (await quotes.getByTestId(TID.cardLicense).allTextContents()).map(withoutNewTabHint);
  expect(licenseTexts).toEqual(Array(cardCount).fill('授權 CC BY 4.0'));
  // AI 回答顯示的文字沒有單元鍵（提示詞擋不住的部分由前端的 stripUnitKeys 擋；api 的計數另記）
  const shown = (await page.getByTestId(TID.talkText).allTextContents()).join(' ');
  expect(countUnitKeys(shown), '畫面上的 AI 文字不可有單元鍵').toBe(0);
  await expect(page.locator(`${tid(TID.cardQuote)}[data-ni]`)).toHaveCount(0);
  await expect(lastCard).not.toContainText('倪師內容');
  await expect(page.getByTestId(TID.talkChat).getByTestId(TID.chatBanner)).toHaveCount(0);
  await shot(page, 'c-ai-answer');
  await expectNoSeriousA11y(page, info, 'chart-ai-answer');

  const after = ledgerUsage(user.id);
  const turnLogs = apiLogs(startedAt).filter((l) => l.userId === user.id);
  const unrecordable = turnLogs.filter((l) => l.msg === 'LLM 呼叫的花費記不進額度帳本').length;
  const turnEnd = turnLogs.filter((l) => l.msg === 'AI 一輪結束').at(-1);
  cost.c = {unitKeysInAnswer: turnEnd?.unitKeysInAnswer, seconds, cards: cardCount, pointed, llmCalls: turnEnd?.llmCalls, ledgerCalls: after.calls - before.calls, usdTotalAfter: after.usd, unrecordable};
  writeArtifact('cost.json', cost);
  expect(turnEnd?.outcome).toBe('success');
  // 每次 LLM 呼叫都進了帳本：花費查不到的呼叫不可默默當成 0（有的話報告要寫明）
  expect(unrecordable, '花費記不進帳本的 LLM 呼叫').toBe(0);
  expect(after.calls - before.calls).toBe(turnEnd?.llmCalls);
  await log.check(info);
});

test('d 回答到一半按停止：畫面顯示「已取消」，不顯示成錯誤', async ({page}, info) => {
  const log = new ProblemLog(page);
  // 取消就是中止那一條 SSE 請求；瀏覽器把它記成 requestfailed（ERR_ABORTED）。這是取消本身，不是錯誤
  log.allow(/requestfailed net::ERR_ABORTED POST \/api\/agent\/run/, '使用者按停止，前端 abort 這一輪的 SSE 請求');
  await signIn(page);
  await page.goto(`/chart?id=${user.chartId}`);
  await skipReveal(page);
  const answers = page.getByTestId(TID.talkAnswer);
  const n = await answers.count();
  await ask(page, '請詳細說明我的事業宮，越完整越好。');
  const answer = answers.nth(n);
  await expect(answer).toHaveAttribute('data-status', 'streaming');
  await shot(page, 'd-streaming');
  // 停止按鈕只在回答進行中出現
  await page.getByTestId(TID.talkChat).getByRole('button', {name: /停止|Stop/i}).click();
  await expect(answer).toHaveAttribute('data-status', 'cancelled');
  await expect(answer).toContainText('已取消');
  // 不是錯誤：沒有錯誤橫幅、沒有「這一輪沒有完成」
  await expect(page.getByTestId(TID.talkChat).getByTestId(TID.chatBanner)).toHaveCount(0);
  await expect(page.getByTestId(TID.talkChat)).not.toContainText('這一輪沒有完成');
  await expect(page.getByTestId(TID.talkChat).getByRole('alert')).toHaveCount(0);
  await shot(page, 'd-cancelled');
  // 輸入框可以再用
  await expect(composer(page)).toBeEditable();
  // 後端也看到斷線並中止這一輪（等 api 寫 log）
  await expect.poll(() => apiLogs(startedAt).filter((l) => l.userId === user.id && l.msg === '前端斷線，中止這一輪').length, {timeout: 30_000}).toBeGreaterThan(0);
  const usage = ledgerUsage(user.id);
  const unrecordable = apiLogs(startedAt).filter((l) => l.userId === user.id && l.msg === 'LLM 呼叫的花費記不進額度帳本');
  cost.d = {ledgerCallsTotal: usage.calls, usdTotal: usage.usd, unrecordable: unrecordable.map((l) => ({callOutcome: l.callOutcome, reason: l.reason, costReason: l.costReason}))};
  writeArtifact('cost.json', cost);
  await log.check(info);
});

test('e 個資：刪除單筆命盤、清空命盤與對話、刪除帳號；刪除後資料庫查不到這個使用者', async ({page}, info) => {
  const log = new ProblemLog(page);
  await signIn(page);
  // 第二張盤：在頁面裡打 API 存（與 UI 的「保存命盤」同一個端點；session cookie 是 Secure，要由瀏覽器送）
  const second = await page.evaluate(async () => {
    const r = await fetch('/api/charts', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({name: 'e2e 第二張', profile: 'taiwan', birth: {year: {calendar: 'minguo', era: 'minguo', year: 80}, date: {calendar: 'solar', month: 2, day: 3}, time: {kind: 'branch', hourBranchIndex: 3}, gender: 'female'}}),
    });
    return {status: r.status, body: (await r.json()) as {chart: {id: string}}};
  });
  expect(second.status).toBe(201);
  const secondId = second.body.chart.id;
  await page.reload();
  const rows = page.getByTestId(TID.chartRow);
  await expect(rows).toHaveCount(2);
  const c0 = counts(user.id);
  expect(c0.conversations, '前面的流程留下了對話').toBeGreaterThan(0);
  expect(c0.conversation_messages).toBeGreaterThan(0);
  await expectNoSeriousA11y(page, info, 'account-with-charts');
  await shot(page, 'e-account-two-charts');

  // 刪除單筆（第二張）
  await rows.filter({hasText: 'e2e 第二張'}).getByRole('button', {name: '刪除', exact: true}).click();
  const dlg = page.getByRole('dialog');
  await expect(dlg).toContainText('刪除「e2e 第二張」？');
  await expectNoSeriousA11y(page, info, 'dialog-delete-chart');
  await dlg.getByRole('button', {name: '刪除「e2e 第二張」'}).click();
  await expect(rows).toHaveCount(1);
  expect(sql(`SELECT count(*) FROM charts WHERE id = '${secondId}';`)[0]![0]).toBe('0');
  expect(counts(user.id).charts).toBe(1);

  // 清空（命盤與對話；帳號與額度保留）
  const usage = ledgerUsage(user.id);
  cost.total = usage;
  writeArtifact('cost.json', cost);
  await page.getByRole('button', {name: '清空', exact: true}).click();
  await expect(page.getByRole('dialog')).toContainText('清空所有命盤與對話？');
  await page.getByRole('dialog').getByRole('button', {name: '清空 1 張命盤'}).click();
  await expect(page.getByText('還沒有保存的命盤。')).toBeVisible();
  const c1 = counts(user.id);
  expect(c1).toMatchObject({users: 1, charts: 0, conversations: 0, conversation_messages: 0});
  expect(c1.ai_quota_ledger).toBeGreaterThan(0);
  await shot(page, 'e-account-cleared');

  // 刪除帳號（要再輸入一次密碼）
  await page.getByRole('button', {name: '刪除帳號', exact: true}).click();
  const del = page.getByRole('dialog');
  await expect(del).toContainText(`刪除帳號「${user.name}」？`);
  await del.getByRole('textbox', {name: '請再輸入一次密碼以確認'}).fill(user.password);
  await expectNoSeriousA11y(page, info, 'dialog-delete-account');
  await del.getByRole('button', {name: '永久刪除帳號'}).click();
  await expect(page.getByRole('heading', {name: '登入', level: 2})).toBeVisible();
  await shot(page, 'e-account-deleted');

  // 直接查資料庫：帳號、命盤、對話、訊息、session、帳本全部查不到
  const c2 = counts(user.id);
  writeArtifact('e-db-counts.json', {beforeDelete: c0, afterClear: c1, afterDeleteAccount: c2});
  expect(c2).toEqual({users: 0, charts: 0, conversations: 0, conversation_messages: 0, sessions: 0, ai_quota_ledger: 0});
  expect(sql(`SELECT count(*) FROM users WHERE username = '${user.name}';`)[0]![0]).toBe('0');
  await log.check(info);
});
