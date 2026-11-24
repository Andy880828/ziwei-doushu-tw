// 流程 a（匿名排盤：台灣口徑國曆、農曆閏月；三方四正、四化路徑、安星順序、鍵盤）、
// g（每個對外頁面的頁尾來源標註）、h（axe）、i（console／network）。不登入、不用 AI。
import {expect, test} from '@playwright/test';
import type {Locator, Page} from '@playwright/test';
import {centerValue, fillLunar, fillSolar, skipReveal, submitChart} from './forms';
import {ProblemLog, expectAboutAttribution, expectNoDisclaimerOnScreen, expectNoSeriousA11y, shot} from './support';
import {TID, tid} from '../src/testids';

const SOLAR = {minguoYear: 79, month: 6, day: 15, clock: '0830', city: '臺北市', gender: '男', nickname: '測試國曆'} as const;
// 1990 年（民國 79 年）有閏五月；閏五月初十是國曆 1990-07-02
const LUNAR = {minguoYear: 79, monthName: '五月', isLeap: true, dayName: '初十', branch: '辰時', gender: '女'} as const;

/** 目前鍵盤焦點的描述（除錯訊息用）：role 與 aria-label 或文字 */
async function focused(page: Page): Promise<string> {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el) return '';
    const role = el.getAttribute('role') ?? el.tagName.toLowerCase();
    return `${role}|${el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 40) ?? ''}`;
  });
}

/** 一直按 Tab，直到 target 拿到焦點；走過的停駐點寫進失敗訊息 */
async function tabUntil(page: Page, target: Locator, max: number): Promise<void> {
  const seen: string[] = [];
  for (let i = 0; i < max; i++) {
    if (await target.evaluate((el) => el === document.activeElement)) return;
    await page.keyboard.press('Tab');
    seen.push(await focused(page));
  }
  await expect(target, `按了 ${max} 次 Tab 還沒到；走過：${seen.join(' → ')}`).toBeFocused({timeout: 1});
}

test.describe('匿名', () => {
  test('a1 國曆、民國年、台灣縣市：命盤出現，三方四正與四化路徑可操作，鍵盤走得完', async ({page}, info) => {
    const log = new ProblemLog(page);
    await page.goto('/');
    await expect(page.getByRole('heading', {name: '排一張命盤', level: 1})).toBeVisible();
    await expectAboutAttribution(page);
    await expectNoSeriousA11y(page, info, 'input-empty');
    await fillSolar(page, SOLAR);
    await shot(page, 'a1-input-filled');
    await submitChart(page);

    // 台灣口徑：民國年原樣顯示、臺北市鐘點（隱藏 dt，給報讀器）、台灣宮名；國曆輸入時「農曆」同年省略年份
    expect(await centerValue(page, '輸入')).toBe('民國 79 年 6 月 15 日');
    expect(await centerValue(page, '出生鐘點')).toBe('臺北市 08:30');
    expect(await centerValue(page, '農曆')).toBe('五月廿三');
    expect(await centerValue(page, '時辰')).toBe('辰時');
    expect(await centerValue(page, '排盤口徑')).toBe('台灣口徑');
    const board = page.getByRole('figure', {name: /十二宮命盤/});
    await expect(board.getByRole('region')).toHaveCount(12);
    await expect(board.getByRole('region', {name: /^交友宮/})).toHaveCount(1);
    await expect(board.getByRole('region', {name: /^事業宮/})).toHaveCount(1);
    await expect(board).toContainText('測試國曆');

    // 安星順序：第一次看這張盤會播放；跳過後可以重播
    await expect(page.getByText(/第 \d／5 步/)).toBeVisible();
    await skipReveal(page);
    await page.getByRole('button', {name: '重播安星順序'}).click();
    await expect(page.getByText(/第 \d／5 步/)).toBeVisible();
    await skipReveal(page);

    // 三方四正（滑鼠）
    const sanfang = page.getByRole('switch', {name: '三方四正'});
    await sanfang.click();
    await expect(sanfang).toBeChecked();
    await expect(board).toHaveAttribute('data-sanfang-on', 'true');
    await expect(board.locator(`${tid(TID.palace)}[data-sanfang]`)).toHaveCount(4);
    await expect(page.getByTestId(TID.marksCaption)).toContainText('三方四正：本宮命宮');
    await expect(board.getByTestId(TID.sanfangLine)).toHaveCount(4);

    // 四化路徑（滑鼠）
    const sihua = page.getByRole('switch', {name: '四化路徑'});
    await sihua.click();
    await expect(sihua).toBeChecked();
    await expect(page.getByTestId(TID.marksCaption)).toContainText('生年四化的落點，從命宮連過去');
    await expect(board.getByTestId(TID.sihuaLine)).toHaveCount(4);
    await shot(page, 'a1-chart-marks');
    await expectNoSeriousA11y(page, info, 'chart-marks-on');
    // 手機：解讀區是 bottom sheet，展開到全高再掃一次（桌機沒有 sheet）
    const expand = page.getByRole('button', {name: '展開', exact: true});
    if (await expand.isVisible()) {
      // 收起 → 半高 → 全高：每按一次「展開」往上一段，到全高鈕名變成「縮小」
      const shrink = page.getByRole('button', {name: '縮小', exact: true});
      for (let i = 0; i < 3 && !(await shrink.isVisible()); i++) {
        await expand.click();
        await page.waitForTimeout(600);
      }
      await expect(shrink).toBeVisible();
      await expectNoSeriousA11y(page, info, 'chart-sheet-expanded');
      await page.getByRole('button', {name: '縮小', exact: true}).click();
    }

    // 鍵盤：關掉兩個開關後，只用 Tab／空白鍵／方向鍵重來一次。
    // DOM 順序：三方四正 → 四化路徑 → 重播安星順序 → 十二宮 → 時間軸（時間層、大限、流年）→ 對話區
    await sanfang.click();
    await sihua.click();
    await expect(board).not.toHaveAttribute('data-sanfang-on', 'true');
    await sanfang.focus();
    await page.keyboard.press('Space');
    await expect(sanfang).toBeChecked();
    await page.keyboard.press('Tab');
    await expect(sihua).toBeFocused();
    await page.keyboard.press('Space');
    await expect(sihua).toBeChecked();
    await expect(page.getByTestId(TID.marksCaption)).toContainText('生年四化的落點');
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', {name: '重播安星順序'})).toBeFocused();
    // 十二宮只佔一個 Tab 停駐點（命宮），宮與宮之間用方向鍵
    await page.keyboard.press('Tab');
    await expect(board.getByRole('region', {name: /^命宮/})).toBeFocused();
    await expect(page.getByRole('heading', {level: 2, name: /^命宮/})).toBeVisible();
    await page.keyboard.press('ArrowRight');
    const moved = await focused(page);
    expect(moved).toMatch(/^section\|/);
    expect(moved).not.toMatch(/^section\|命宮/);
    const movedPalace = moved.split('|')[1]!.split('。')[0]!;
    // 聚焦移動：下方的宮位說明與三方四正都跟著換
    await expect(page.getByRole('heading', {level: 2, name: new RegExp(`^${movedPalace}`)})).toBeVisible();
    await expect(page.getByTestId(TID.marksCaption)).toContainText(`三方四正：本宮${movedPalace}`);
    // 下一個 Tab 就離開命盤，先到時間軸的「本命」（不會卡在十二宮之間），再往下才是對話區的「登入或註冊」
    await page.keyboard.press('Tab');
    await expect(page.getByRole('radio', {name: '本命'})).toBeFocused();
    await tabUntil(page, page.getByRole('link', {name: '登入或註冊'}), 8);
    await shot(page, 'a1-chart-keyboard');
    await expectAboutAttribution(page);
    await log.check(info);
  });

  test('a2 農曆閏月、直接選時辰：命盤出現，農曆與國曆對得上', async ({page}, info) => {
    const log = new ProblemLog(page);
    await page.goto('/');
    await fillLunar(page, LUNAR);
    await shot(page, 'a2-input-lunar-leap');
    await expectNoSeriousA11y(page, info, 'input-lunar');
    await submitChart(page);
    await skipReveal(page);
    // 農曆輸入：「輸入」是農曆原樣回顯，另一種曆法是「國曆」（同年省略年份）；沒有鐘點與縣市（直接選時辰）
    expect(await centerValue(page, '輸入')).toBe('民國 79 年農曆閏五月初十');
    expect(await centerValue(page, '國曆')).toBe('7 月 2 日');
    expect(await centerValue(page, '時辰')).toBe('辰時');
    await expect(page.getByRole('figure', {name: /十二宮命盤/}).getByRole('region')).toHaveCount(12);
    await shot(page, 'a2-chart-lunar-leap');
    await expectNoSeriousA11y(page, info, 'chart-lunar');
    await log.check(info);
  });

  test('g /about 有 CC BY 4.0 來源標註、操作畫面查無聲明；h 匿名的帳號頁、空的命盤頁、找不到頁面、暗色', async ({page}, info) => {
    const log = new ProblemLog(page);
    const pages = [
      {path: '/', heading: '排一張命盤', screen: 'input'},
      {path: '/chart', heading: '命盤與解讀', screen: 'chart-empty'},
      {path: '/account', heading: '帳號與命盤', screen: 'account-anonymous'},
      {path: '/no-such-page', heading: '找不到這個頁面', screen: 'not-found'},
      {path: '/about', heading: '關於', screen: 'about'},
    ];
    for (const p of pages) {
      await page.goto(p.path);
      await expect(page.getByRole('heading', {name: p.heading, level: 1})).toBeVisible();
      if (p.path === '/account') await expect(page.getByRole('heading', {name: '登入', level: 2})).toBeVisible();
      if (p.path === '/about') await expect(page.getByRole('note')).toContainText('僅供參考、非醫療建議');
      else await expectNoDisclaimerOnScreen(page);
      await expectAboutAttribution(page);
      await expectNoSeriousA11y(page, info, p.screen);
      await shot(page, `g-${p.screen}`);
    }
    // 暗色主題的對比另外掃一次（排盤頁）
    await page.goto('/');
    await page.getByRole('button', {name: '改用暗色'}).click();
    await expect(page.getByRole('button', {name: '改用亮色'})).toBeVisible();
    await expectNoSeriousA11y(page, info, 'input-dark');
    await shot(page, 'g-input-dark');
    await log.check(info);
  });
});
