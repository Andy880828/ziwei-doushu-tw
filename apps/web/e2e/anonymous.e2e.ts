// 流程 a（匿名排盤：台灣口徑國曆、農曆閏月；三方四正、四化路徑、安星順序、鍵盤）、
// g（每個對外頁面的頁尾來源標註）、h（axe）、i（console／network）。不登入、不用 AI。
import {expect, test} from '@playwright/test';
import type {Locator, Page} from '@playwright/test';
import {centerValue, fillLunar, fillSolar, openTalkSheet, skipReveal, submitChart} from './forms';
import {OVERVIEW_SECTIONS} from '@ziwei/contracts';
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
    expect(await centerValue(page, '宮名與排法')).toBe('台灣慣用');
    const board = page.getByRole('figure', {name: /十二宮命盤/});
    await expect(board.getByRole('region')).toHaveCount(12);
    await expect(board.getByRole('region', {name: /^交友宮/})).toHaveCount(1);
    await expect(board.getByRole('region', {name: /^事業宮/})).toHaveCount(1);
    await expect(board).toContainText('測試國曆');

    // 安星順序：第一次看這張盤會播放；跳過後可以重播
    await expect(page.getByText(/第 \d／5 步/)).toBeVisible();
    await skipReveal(page);
    await page.getByRole('button', {name: '重看排盤過程'}).click();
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
      // 收起 → 半高 → 全高：每按一次「展開」往上一段，到全高鈕名變成「收起」
      const shrink = page.getByRole('button', {name: '收起', exact: true});
      for (let i = 0; i < 3 && !(await shrink.isVisible()); i++) {
        await expand.click();
        await page.waitForTimeout(600);
      }
      await expect(shrink).toBeVisible();
      await expectNoSeriousA11y(page, info, 'chart-sheet-expanded');
      await page.getByRole('button', {name: '收起', exact: true}).click();
    }

    // 鍵盤：關掉兩個開關後，只用 Tab／空白鍵／方向鍵重來一次。
    // DOM 順序：三方四正 → 四化路徑 → 重看排盤過程 → 十二宮 → 時間軸（時間層、大限、流年）→ 總覽（段標題、登入入口）→ 對話區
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
    await expect(page.getByRole('button', {name: '重看排盤過程'})).toBeFocused();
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
    // 下一個 Tab 就離開命盤，先到時間軸的「本命」（不會卡在十二宮之間），再往下是解讀欄頂保存列的「登入或註冊」
    await page.keyboard.press('Tab');
    await expect(page.getByRole('radio', {name: '本命'})).toBeFocused();
    await tabUntil(page, page.getByTestId(TID.talkGuest).getByRole('link', {name: '登入或註冊'}), 24);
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

  test('a3 換流年與大限：‹ › 與選年換流年、12 段大限逐段可選；同一分頁第二張盤不自動播安星', async ({page}, info) => {
    const log = new ProblemLog(page);
    await page.goto('/');
    await fillSolar(page, SOLAR);
    await submitChart(page);
    // 這個分頁的第一張盤：自動播
    await expect(page.getByRole('button', {name: '跳過動畫', exact: true})).toBeVisible();
    await skipReveal(page);
    const board = page.getByRole('figure', {name: /十二宮命盤/});
    const layerMing = board.locator(`${tid(TID.palace)}[data-layer-ming]`);
    const layerMingBranch = async (): Promise<string> => {
      await expect(layerMing).toHaveCount(1);
      return (await layerMing.getAttribute('data-branch'))!;
    };
    const tabs = page.getByRole('radiogroup', {name: '時間層'});
    // 本命：沒有時間層命宮
    await expect(tabs.getByRole('radio', {name: '本命'})).toBeChecked();
    await expect(layerMing).toHaveCount(0);

    // 流年：預設今年（asOf 由後端給），‹ › 一次一年，流年命宮跟著換宮；也可以直接選年
    await tabs.getByRole('radio', {name: '流年'}).click();
    await expect(tabs.getByRole('radio', {name: '流年'})).toBeChecked();
    const yearSel = page.getByRole('combobox', {name: '流年（農曆年）'});
    await expect(yearSel).toBeVisible();
    const y0 = Number(await yearSel.inputValue());
    expect(y0).toBeGreaterThan(1990);
    const b0 = await layerMingBranch();
    await expect(board.getByTestId(TID.starLayerSihua)).toHaveCount(4);
    const steps = page.getByRole('group', {name: '流年'});
    await steps.getByRole('button', {name: '後一年'}).click();
    await expect(yearSel).toHaveValue(String(y0 + 1));
    expect(await layerMingBranch(), '流年命宮要隨年份換宮').not.toBe(b0);
    await steps.getByRole('button', {name: '前一年'}).click();
    await steps.getByRole('button', {name: '前一年'}).click();
    await expect(yearSel).toHaveValue(String(y0 - 1));
    expect(await layerMingBranch()).not.toBe(b0);
    await yearSel.selectOption(String(y0 + 3));
    await expect(yearSel).toHaveValue(String(y0 + 3));
    await expect(board.getByTestId(TID.starLayerSihua)).toHaveCount(4);
    await shot(page, 'a3-chart-yearly');
    await expectNoSeriousA11y(page, info, 'chart-yearly');

    // 大限：十二段，恰好一段是目前大限；每一段都選得到，選了那一段就有大限命宮
    await tabs.getByRole('radio', {name: '大限'}).click();
    const segGroup = page.getByRole('radiogroup', {name: '大限'});
    const segs = segGroup.getByTestId(TID.timeSegment);
    await expect(segs).toHaveCount(12);
    await expect(segGroup.locator(`${tid(TID.timeSegment)}[data-current]`)).toHaveCount(1);
    await expect(segGroup.getByTestId(TID.timeReason)).toHaveCount(0);
    const seen = new Set<string>();
    for (let i = 0; i < 12; i++) {
      const seg = segs.nth(i);
      await seg.click();
      await expect(seg).toHaveAttribute('aria-checked', 'true');
      await expect(seg).toHaveAttribute('data-index', String(i));
      seen.add(await layerMingBranch());
    }
    expect(seen.size, '十二段大限的命宮落在十二個不同的宮').toBe(12);
    await shot(page, 'a3-chart-decadal');

    // 回本命：時間層命宮消失
    await tabs.getByRole('radio', {name: '本命'}).click();
    await expect(layerMing).toHaveCount(0);

    // 同一分頁的第二張盤：不自動播（chart/reveal.ts，P7-W10），直接是播完的狀態
    await page.goto('/');
    await fillLunar(page, LUNAR);
    await submitChart(page);
    await expect(page.getByRole('button', {name: '重看排盤過程'})).toBeVisible();
    await expect(page.getByRole('button', {name: '跳過動畫', exact: true})).toHaveCount(0);
    await expect(page.getByText(/第 \d／5 步/)).toHaveCount(0);
    await log.check(info);
  });

  test('a4 匿名的命盤總覽：排完盤就有骨架（七段、各段盤面事實），沒有生成操作；點段標題盤面跟著聚焦', async ({page}, info) => {
    const log = new ProblemLog(page);
    await page.goto('/');
    await fillSolar(page, SOLAR);
    await submitChart(page);
    await skipReveal(page);
    await openTalkSheet(page);
    const ov = page.getByTestId(TID.overview);
    await expect(ov.getByRole('heading', {name: '逐項看盤'})).toBeVisible();
    // 匿名＝只有骨架（零 LLM）：資料來源是 local，七段依 contracts 的順序，全是 skeleton
    await expect(ov).toHaveAttribute('data-status', 'ready');
    await expect(ov).toHaveAttribute('data-source', 'local');
    const sections = ov.getByTestId(TID.overviewSection);
    await expect(sections).toHaveCount(OVERVIEW_SECTIONS.length);
    expect(await sections.evaluateAll((els) => els.map((e) => e.getAttribute('data-section')))).toEqual(OVERVIEW_SECTIONS.map((s) => s.id));
    // 段落格（P8 W1-2）：一次只看一段，格子的順序就是 contracts 的段落順序；逐格點開再看那一段
    const cells = ov.getByRole('tab');
    await expect(cells).toHaveCount(OVERVIEW_SECTIONS.length + 1);
    for (const [i, s] of OVERVIEW_SECTIONS.entries()) {
      await cells.nth(i).click();
      const sec = ov.locator(`${tid(TID.overviewSection)}[data-section="${s.id}"]`);
      await expect(sec, `${s.id} 段`).toHaveAttribute('data-state', 'skeleton');
      await expect(sec.getByTestId(TID.overviewFact).first(), `${s.id} 段的盤面事實`).toBeVisible();
    }
    // year 段：只有流年的盤面事實，沒有任何生成操作
    const year = ov.locator(`${tid(TID.overviewSection)}[data-section="year"]`);
    await cells.nth(OVERVIEW_SECTIONS.findIndex((s) => s.id === 'year')).click();
    await expect(year.getByRole('heading', {name: '今年運勢'})).toBeVisible();
    await expect(year.getByTestId(TID.overviewRetry)).toHaveCount(0);
    await expect(year.getByTestId(TID.overviewRefresh)).toHaveCount(0);
    await expect(year.getByTestId(TID.overviewPending)).toHaveCount(0);
    // 匿名：整個總覽沒有生成操作與白話，也不再自己說「登入後…」（登入入口只在欄頂保存列）；追問停用（沒有對話面板）
    await expect(ov.getByTestId(TID.overviewRetry)).toHaveCount(0);
    await expect(ov.getByTestId(TID.overviewRefresh)).toHaveCount(0);
    await expect(ov.getByTestId(TID.overviewKeyword)).toHaveCount(0);
    await expect(ov.getByTestId(TID.overviewStatus)).toHaveCount(0);
    await expect(page.getByTestId(TID.talkGuest).getByRole('link', {name: '登入或註冊'})).toHaveAttribute('href', '/account');
    const followUps = ov.getByTestId(TID.overviewFollowUp);
    expect(await followUps.count()).toBeGreaterThan(0);
    for (const f of await followUps.all()) await expect(f).toBeDisabled();
    await shot(page, 'a4-overview-skeleton');
    await expectNoSeriousA11y(page, info, 'chart-overview');

    // 點段標題＝使用者自己的動作：盤面聚焦該宮並點亮三方四正
    const board = page.getByRole('figure', {name: /十二宮命盤/});
    await cells.nth(OVERVIEW_SECTIONS.findIndex((s) => s.id === 'career')).click();
    const career = ov.locator(`${tid(TID.overviewSection)}[data-section="career"]`).getByRole('heading').getByRole('button');
    await expect(career).toHaveAttribute('aria-pressed', 'false');
    await career.click();
    await expect(career).toHaveAttribute('aria-pressed', 'true');
    await expect(board.getByRole('region', {name: /^事業宮/})).toHaveAttribute('aria-current', 'true');
    await expect(board).toHaveAttribute('data-sanfang-on', 'true');
    await log.check(info);
  });
  test('a7 解讀欄版面（P8 W1-2）：八格完整在欄內、方向鍵走格子、點宮切到宮位、欄內只有面板一個捲動容器', async ({page}, info) => {
    test.skip(info.project.name === 'mobile', '桌機欄的版面；手機是 BottomSheet（W2-1 另驗）');
    const log = new ProblemLog(page);
    await page.setViewportSize({width: 1280, height: 800});
    await page.goto('/');
    await fillSolar(page, SOLAR);
    await submitChart(page);
    await skipReveal(page);
    const readTab = page.getByRole('tab', {name: '看解讀'});
    const askTab = page.getByRole('tab', {name: '問 AI'});
    await expect(readTab).toHaveAttribute('aria-selected', 'true');
    await expect(askTab).toHaveAttribute('aria-selected', 'false');
    const ov = page.getByTestId(TID.overview);
    const cells = ov.getByRole('tab');
    await expect(cells).toHaveCount(OVERVIEW_SECTIONS.length + 1);

    // 八格都在視窗與欄內、不橫向捲動：1280 寬（欄約 346）與 1000 寬（欄夾到下限 340）
    for (const width of [1280, 1000]) {
      await page.setViewportSize({width, height: 800});
      const col = page.getByRole('complementary', {name: 'AI 解讀'});
      const colBox = (await col.boundingBox())!;
      expect(colBox.width, `${width} 寬時欄寬`).toBeGreaterThanOrEqual(320);
      for (const c of await cells.all()) {
        const b = (await c.boundingBox())!;
        const name = await c.innerText();
        expect(b.x, `${width} 寬：「${name}」左緣`).toBeGreaterThanOrEqual(colBox.x - 1);
        expect(b.x + b.width, `${width} 寬：「${name}」右緣`).toBeLessThanOrEqual(colBox.x + colBox.width + 1);
        expect(b.x + b.width, `${width} 寬：「${name}」在視窗內`).toBeLessThanOrEqual(width);
      }
      const overflow = await page.evaluate(() => ({doc: document.documentElement.scrollWidth - innerWidth, tabs: (() => { const t = document.querySelector('[role="tablist"][aria-label="逐項看盤的段落"]')!; return t.scrollWidth - t.clientWidth; })()}));
      expect(overflow, `${width} 寬：橫向溢出`).toEqual({doc: 0, tabs: 0});
    }
    await page.setViewportSize({width: 1280, height: 800});

    // 方向鍵走格子（左右、上下兩排、Home／End），走到哪格就選中哪格、焦點跟著
    await cells.first().click();
    await expect(cells.first()).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('ArrowRight');
    await expect(cells.nth(1)).toBeFocused();
    await expect(cells.nth(1)).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('ArrowDown');
    await expect(cells.nth(5)).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(cells.nth(1)).toBeFocused();
    await page.keyboard.press('End');
    await expect(cells.last()).toBeFocused();
    await expect(cells.last()).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Home');
    await expect(cells.first()).toBeFocused();
    // aria-controls 指到真的面板
    const controls = await cells.first().getAttribute('aria-controls');
    await expect(page.locator(`[id="${controls}"]`)).toHaveAttribute('role', 'tabpanel');

    // 使用者在盤上點宮 → 看解讀＞宮位；停在「問 AI」時點宮也會切回來
    const board = page.getByRole('figure', {name: /十二宮命盤/});
    await board.getByRole('region', {name: /^事業宮/}).click();
    await expect(cells.last()).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('heading', {level: 2, name: /^事業宮/})).toBeVisible();
    await askTab.click();
    await expect(askTab).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('heading', {level: 2, name: /^事業宮/})).toBeHidden();
    await board.getByRole('region', {name: /^財帛宮/}).click();
    await expect(readTab).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('heading', {level: 2, name: /^財帛宮/})).toBeVisible();
    await shot(page, 'a7-talk-palace');

    // 捲動容器：從元素往上找 overflow-y 是 auto／scroll 且真的在捲的祖先。
    // 先把面板灌長（模擬長對話），再量：輸入框 0 個、面板內的元素 1 個（面板自己）；整頁高度不變；輸入框仍在視窗內
    const scrollers = (selector: string) =>
      page.evaluate((sel) => {
        const out: string[] = [];
        for (let el = document.querySelector(sel); el; el = el.parentElement) {
          const cs = getComputedStyle(el);
          if ((cs.overflowY === 'auto' || cs.overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 1) out.push(el.getAttribute('data-testid') ?? el.tagName);
        }
        return out;
      }, selector);
    for (const panel of ['read', 'ask'] as const) {
      await (panel === 'read' ? readTab : askTab).click();
      const before = await page.evaluate(() => document.documentElement.scrollHeight);
      await page.evaluate((p) => {
        const el = document.querySelector(`[data-panel="${p}"]`)!;
        const filler = document.createElement('div');
        filler.setAttribute('data-filler', '');
        for (let i = 0; i < 120; i++) filler.appendChild(Object.assign(document.createElement('p'), {textContent: `長內容 ${i}`}));
        el.appendChild(filler);
      }, panel);
      expect(await scrollers(`[data-panel="${panel}"] [data-filler] p`), `${panel} 面板內的元素往上`).toEqual([TID.talkPanel]);
      expect(await scrollers(tid(TID.talkComposer)), `${panel}：輸入框往上`).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollHeight), `${panel}：整頁高度`).toBe(before);
      const bar = (await page.getByTestId(TID.talkComposer).boundingBox())!;
      expect(bar.y + bar.height, `${panel}：輸入框在視窗內`).toBeLessThanOrEqual(800);
      // 面板真的在捲，捲到底之後輸入框的位置不變
      await page.evaluate((p) => { const el = document.querySelector(`[data-panel="${p}"]`)!; el.scrollTop = el.scrollHeight; }, panel);
      expect((await page.getByTestId(TID.talkComposer).boundingBox())!.y).toBe(bar.y);
      await page.evaluate(() => document.querySelectorAll('[data-filler]').forEach((e) => e.remove()));
    }
    await shot(page, 'a7-talk-column');
    await log.check(info);
  });
  test('a8 解讀欄字級（P8 W1-5）：三字級量到的字級比例對；三字級 × 欄寬 320／480／640 八格完整、無橫向溢出、輸入框在視窗內；偏好重整後還在', async ({page}, info) => {
    test.skip(info.project.name === 'mobile', '桌機欄的版面；手機 sheet 的字級另驗');
    const log = new ProblemLog(page);
    await page.setViewportSize({width: 1280, height: 800});
    await page.goto('/');
    await fillSolar(page, SOLAR);
    await submitChart(page);
    await skipReveal(page);
    const trigger = page.getByRole('button', {name: '解讀字級'});
    const menu = page.getByRole('menu', {name: '解讀字級'});
    const opt = (name: string) => menu.getByRole('menuitemradio', {name, exact: true});
    // 先開選單再選；選了選單關、焦點回觸發鈕
    const pick = async (name: string) => {
      await trigger.click();
      await opt(name).click();
      await expect(menu).toBeHidden();
    };
    await trigger.click();
    await expect(opt('標準')).toHaveAttribute('aria-checked', 'true');
    // 選單貼在觸發鈕正下方、右緣對齊（UA 的 [popover] 是 inset: 0，沒清掉會跑到畫面左緣）
    const mb = (await menu.boundingBox())!;
    const tb = (await trigger.boundingBox())!;
    expect(Math.abs(mb.x + mb.width - (tb.x + tb.width)), '選單右緣對齊觸發鈕').toBeLessThanOrEqual(2);
    expect(mb.y - (tb.y + tb.height), '選單在觸發鈕下方').toBeGreaterThanOrEqual(0);
    await page.keyboard.press('Escape');
    const scale = page.getByTestId(TID.talkScale);
    const cells = page.getByTestId(TID.overview).getByRole('tab');
    await expect(scale).toHaveAttribute('data-text-size', 'md');

    // 分頁列回到兩格等寬、同一列（字級鈕搬走後不再擠分頁）
    const tabBoxes = await page.getByRole('tablist', {name: '解讀欄'}).getByRole('tab').evaluateAll((els) => els.map((e) => e.getBoundingClientRect()));
    expect(tabBoxes).toHaveLength(2);
    expect(Math.abs(tabBoxes[0]!.width - tabBoxes[1]!.width), '兩個分頁等寬').toBeLessThanOrEqual(1);
    expect(Math.abs(tabBoxes[0]!.top - tabBoxes[1]!.top), '兩個分頁同一列').toBeLessThanOrEqual(1);
    // 觸發鈕在「收起」左邊、同一列
    const aa = (await trigger.boundingBox())!;
    const fold = (await page.getByRole('button', {name: '收起', exact: true}).boundingBox())!;
    expect(aa.x + aa.width, '「Aa」在「收起」左邊').toBeLessThanOrEqual(fold.x + 1);
    expect(Math.abs(aa.y + aa.height / 2 - (fold.y + fold.height / 2)), '同一列').toBeLessThanOrEqual(4);

    const fontSize = (loc: Locator) => loc.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    // 探針：欄內三種來源的字級——盤面事實小字（吃 --text-supporting-size，只改 --font-size-* 會漏掉它）、
    // 段落格（吃 --font-size-base）、Astryx 按鈕（吃 --text-label-size）
    const probes = async () => ({
      fact: await fontSize(page.getByTestId(TID.overviewFact).first()),
      cell: await fontSize(cells.first()),
      button: await fontSize(page.getByRole('button', {name: '收起'}).first()),
      // W3-2a：輸入框與送出鈕也跟著字級（原本釘標準字級是假旋鈕）
      input: await fontSize(page.getByTestId(TID.talkComposer).locator('[contenteditable]')),
      send: await fontSize(page.getByTestId(TID.talkComposer).getByRole('button', {name: '送出'})),
    });
    const sizes: Record<string, Awaited<ReturnType<typeof probes>>> = {};
    for (const [key, name] of [['md', '標準'], ['lg', '大'], ['xl', '特大']] as const) {
      await pick(name);
      await expect(scale).toHaveAttribute('data-text-size', key);
      await expect(trigger).toHaveAttribute('title', `解讀字級：${name}`);
      await trigger.click();
      await expect(opt(name)).toHaveAttribute('aria-checked', 'true');
      // 選項固定標準字級：不隨欄內字級放大
      expect(await fontSize(opt(name)), `選項字級（${key}）`).toBe(16);
      await page.keyboard.press('Escape');
      expect(await page.evaluate(() => localStorage.getItem('ziwei.talk-text-size'))).toBe(key);
      sizes[key] = await probes();
      // 欄外不變：頁首標題與盤上字級在三個字級下相同
      info.annotations.push({type: 'sizes', description: `${key}: ${JSON.stringify(sizes[key])}`});
    }
    for (const k of Object.keys(sizes['md']!) as (keyof (typeof sizes)['md'])[]) {
      expect(sizes['lg']![k] / sizes['md']![k], `${k}：大 / 標準`).toBeCloseTo(1.2, 1);
      expect(sizes['xl']![k] / sizes['md']![k], `${k}：特大 / 標準`).toBeCloseTo(1.44, 1);
    }
    // 輸入框的比例要更嚴（±0.02）：標準＝1、大＝1.2、特大＝1.44（送出鈕吃 --font-size-sm，字級階梯取整後是 1.23，只在上面的迴圈守 ±0.05）
    expect(Math.abs(sizes['lg']!.input / sizes['md']!.input - 1.2), '輸入框：大 / 標準').toBeLessThanOrEqual(0.02);
    expect(Math.abs(sizes['xl']!.input / sizes['md']!.input - 1.44), '輸入框：特大 / 標準').toBeLessThanOrEqual(0.02);

    // 範圍：欄外的字級不跟著變（盤上主星、頁首）
    const outside = () => page.evaluate(() => [document.querySelector('[role="figure"]'), document.querySelector('header, [role="banner"]')].map((el) => (el ? getComputedStyle(el.querySelector('*') ?? el).fontSize : '')));
    await pick('標準');
    const outsideMd = await outside();
    await pick('特大');
    expect(await outside(), '欄外字級不隨解讀字級變').toEqual(outsideMd);

    // 三字級 × 欄寬：欄寬由 Astryx LayoutPanel 的 --x-width（useResizable 的輸出）決定，直接設那個變數即等同拖到該寬（minSize 320、maxSize 640 之內）
    const col = page.getByRole('complementary', {name: 'AI 解讀'});
    const setWidth = async (target: number) => {
      await col.evaluate((el, w) => (el.parentElement as HTMLElement).style.setProperty('--x-width', `${w}px`), target);
      await expect.poll(async () => Math.round((await col.boundingBox())!.width)).toBe(target);
      return target;
    };
    for (const [key, name] of [['md', '標準'], ['lg', '大'], ['xl', '特大']] as const) {
      await pick(name);
      for (const target of [320, 480, 640]) {
        const colWidth = await setWidth(target);
        const label = `${key} × 欄寬 ${Math.round(colWidth)}`;
        const colBox = (await col.boundingBox())!;
        for (const c of await cells.all()) {
          const b = (await c.boundingBox())!;
          const n = await c.innerText();
          expect(b.x, `${label}：「${n}」左緣`).toBeGreaterThanOrEqual(colBox.x - 1);
          expect(b.x + b.width, `${label}：「${n}」右緣`).toBeLessThanOrEqual(colBox.x + colBox.width + 1);
          // 字沒有被切：格內文字不超出格子
          expect(await c.evaluate((el) => el.scrollWidth - el.clientWidth), `${label}：「${n}」文字溢出`).toBeLessThanOrEqual(0);
        }
        const over = await page.evaluate(() => ({doc: document.documentElement.scrollWidth - innerWidth, col: (() => { const p = document.querySelector('[data-panel="read"]')!; return p.scrollWidth - p.clientWidth; })(), bar: (() => { const t = document.querySelector('[role="tablist"][aria-label="解讀欄"]')!; return t.scrollWidth - t.clientWidth; })()}));
        expect(over, `${label}：橫向溢出`).toEqual({doc: 0, col: 0, bar: 0});
        const bar = (await page.getByTestId(TID.talkComposer).boundingBox())!;
        expect(bar.x, `${label}：輸入框左緣`).toBeGreaterThanOrEqual(colBox.x - 1);
        expect(bar.x + bar.width, `${label}：輸入框右緣`).toBeLessThanOrEqual(Math.min(colBox.x + colBox.width, 1280) + 1);
        expect(bar.y + bar.height, `${label}：輸入框在視窗內`).toBeLessThanOrEqual(800);
      }
    }

    // 鍵盤：Enter 開選單、焦點在目前值；上下移動焦點；Enter 選取並關閉、焦點回觸發鈕；Esc 關閉、焦點回觸發鈕；偏好重整後還在
    await trigger.focus();
    await page.keyboard.press('Enter');
    await expect(opt('特大')).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(opt('大')).toBeFocused();
    await expect(scale).toHaveAttribute('data-text-size', 'xl'); // 只移動焦點，還沒選
    await page.keyboard.press('Home');
    await expect(opt('標準')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(menu).toBeHidden();
    await expect(trigger).toBeFocused();
    await expect(scale).toHaveAttribute('data-text-size', 'md');
    await page.keyboard.press('Enter');
    await expect(opt('標準')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(trigger).toBeFocused();
    await expect(scale).toHaveAttribute('data-text-size', 'md');
    await pick('大');
    await page.setViewportSize({width: 1280, height: 800});
    await shot(page, 'a8-text-lg');
    await page.reload();
    await expect(trigger).toHaveCount(0); // 重整後匿名的盤不在（盤只留在分頁記憶體）
    expect(await page.evaluate(() => localStorage.getItem('ziwei.talk-text-size'))).toBe('lg');
    await log.check(info);
  });
  test('a9 解讀欄寬度把手（P8 W1-6）：靜止就在、拖到上限盤不被擠壞、鍵盤與按兩下、離開再回來寬度還在', async ({page}, info) => {
    test.skip(info.project.name === 'mobile', '桌機欄的把手；手機是 BottomSheet');
    const log = new ProblemLog(page);
    await page.setViewportSize({width: 1280, height: 800});
    await page.goto('/');
    await fillSolar(page, SOLAR);
    await submitChart(page);
    await skipReveal(page);
    const sep = page.getByRole('separator', {name: '調整解讀欄寬度'});
    const now = async () => Number(await sep.getAttribute('aria-valuenow'));
    // 把手本身 0 寬（Playwright 判成不可見），看得到的是裡面的握把與 16px 熱區：量熱區的幾何
    const hit = async () => (await sep.evaluate((el) => { const r = el.children[0]!.getBoundingClientRect(); return {x: r.x, y: r.y, w: r.width, h: r.height}; }));
    const first = await hit();
    expect(first.w, '熱區寬').toBeGreaterThanOrEqual(16);
    expect(first.h, '熱區有高度（Layout auto 高度下曾經是 0）').toBeGreaterThan(300);
    const start = await now();
    // 1280 寬的上限：左欄要放得下完整時間軸（1280 − 752 = 528；W1-7 以前是 640，最後兩宮被擠出可視範圍）
    expect(await sep.getAttribute('aria-valuemax')).toBe('528');
    // 時間軸最後一段（十二宮的最末宮）的右緣要在軸容器內、點得到；容器本身橫向捲動兜底，所以捲到最後一段後也要驗
    // fitsWithoutScroll：不必捲動就整段在軸內（欄放得下完整時間軸時成立；視窗窄到放不下時只要求捲得到）
    const lastSegmentInside = async (label: string, fitsWithoutScroll: boolean) => {
      const last = page.getByTestId(TID.timeSegment).last();
      const inside = async () => {
        const axis = (await page.getByTestId(TID.timeAxis).boundingBox())!;
        const lb = (await last.boundingBox())!;
        return lb.x + lb.width - (axis.x + axis.width);
      };
      if (fitsWithoutScroll) expect(await inside(), `${label}：最後一段右緣不超出時間軸`).toBeLessThanOrEqual(1);
      await last.click(); // Playwright 會先捲到可點
      await expect(last, `${label}：點得到最後一段`).toHaveAttribute('aria-checked', 'true');
      expect(await inside(), `${label}：點完最後一段在時間軸內`).toBeLessThanOrEqual(1);
    };
    // 拖曳期間不選字（W1-7 巡看：掃過解讀欄段落會反白）：拖的過程中每一步都量
    const y = 400;
    await page.mouse.move(first.x + first.w / 2, y);
    await page.mouse.down();
    const selected = async () => page.evaluate(() => window.getSelection()?.toString() ?? '');
    // 不選字由 Astryx 負責：拖曳期間 resizeGesture 把 document.body.style.userSelect 設成 none、放開還原（W1-7 查過，本專案不另寫）。
    // 這裡守住它：升級 Astryx 或誰覆寫掉了，拖曳中解讀欄的 computed user-select 就不是 none（欄是 body 的後代，會繼承）
    const userSelect = () => page.getByRole('complementary', {name: 'AI 解讀'}).evaluate((el) => getComputedStyle(el).userSelect);
    await page.mouse.move(first.x + first.w / 2 + 200, y, {steps: 8}); // 往右掃過解讀欄的文字
    expect(await userSelect(), '拖曳中頁面不可選字').toBe('none');
    expect(await selected(), '拖曳中不選字').toBe('');
    await page.mouse.move(40, y, {steps: 12});
    expect(await selected(), '拖曳中不選字（往左掃過盤）').toBe('');
    await page.mouse.up();
    expect(await userSelect(), '放開後恢復可選字').not.toBe('none');
    expect(await now()).toBe(528);
    const board = (await page.getByRole('figure', {name: /十二宮命盤/}).boundingBox())!;
    expect(Math.min(board.width, board.height), '盤的邊長').toBeGreaterThanOrEqual(400);
    await lastSegmentInside('1280 拖到上限', true);
    await shot(page, 'a9-talk-resize-max');
    // W3-2b #2：拖到上限時時間軸剛好 44rem，十二宮名之間要有空隙（原本 base 字級 48px 填滿 48px 格、間隙 0 黏成一串）。1280 與 1440 各量一次
    const minNameGap = () =>
      page.getByTestId(TID.timeSegment).evaluateAll((segs) => {
        const rects = segs.map((s) => {
          const r = document.createRange();
          r.selectNodeContents(s.querySelector('i')!);
          return r.getBoundingClientRect();
        });
        let gap = Infinity;
        for (let i = 1; i < rects.length; i++) gap = Math.min(gap, rects[i]!.left - rects[i - 1]!.right);
        return Math.round(gap * 10) / 10;
      });
    const gap1280 = await minNameGap();
    expect(gap1280, '1280 拖到上限：相鄰宮名間隙（px）').toBeGreaterThanOrEqual(4);
    await page.setViewportSize({width: 1440, height: 900});
    const max1440 = Number(await sep.getAttribute('aria-valuemax'));
    const h1440 = await hit();
    await page.mouse.move(h1440.x + h1440.w / 2, y);
    await page.mouse.down();
    await page.mouse.move(1430, y, {steps: 12}); // 往右拖：欄變窄＝上限由左欄放得下完整時間軸決定的那端
    await page.mouse.move(40, y, {steps: 12}); // 再往左拖到頭＝欄最寬
    await page.mouse.up();
    expect(await now(), '1440 拖到上限').toBe(max1440);
    const gap1440 = await minNameGap();
    expect(gap1440, '1440 拖到上限：相鄰宮名間隙（px）').toBeGreaterThanOrEqual(4);
    info.annotations.push({type: 'a9-name-gap', description: `1280 間隙 ${gap1280}px、1440 間隙 ${gap1440}px（上限 ${max1440}）`});
    await page.setViewportSize({width: 1280, height: 800});
    // 剛過 60rem 的 961 寬：上限退到 400、欄放不下完整時間軸，時間軸要能橫向捲到最後一宮（溢出而不是捲動就是 bug）
    await page.setViewportSize({width: 961, height: 800});
    await expect(sep).toHaveAttribute('aria-valuemax', '400');
    const h961 = await hit();
    await page.mouse.move(h961.x + h961.w / 2, y);
    await page.mouse.down();
    await page.mouse.move(40, y, {steps: 12});
    await page.mouse.up();
    expect(await now()).toBe(400);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), '961 寬頁面沒有橫向溢出').toBeLessThanOrEqual(0);
    await lastSegmentInside('961 拖到上限', false);
    await shot(page, 'a9-talk-resize-961');
    await page.setViewportSize({width: 1280, height: 800});
    await expect(sep).toHaveAttribute('aria-valuemax', '528');
    await expect.poll(now).toBe(400);
    // 離開命盤頁再回來（頁面整個重新掛載；整頁重新整理會丟掉分頁內的命盤，沒辦法用它驗）：寬度還在（autoSaveId）
    await page.getByRole('link', {name: '排盤', exact: true}).click();
    await expect(page.getByRole('heading', {name: '排一張命盤', level: 1})).toBeVisible();
    await page.getByRole('link', {name: '命盤', exact: true}).click();
    await expect(page.getByRole('figure', {name: /十二宮命盤/})).toBeVisible();
    await expect(sep).toHaveAttribute('aria-valuenow', '400');
    // 鍵盤：右鍵變窄、Home 到下限；按兩下回預設
    await sep.focus();
    await page.keyboard.press('ArrowRight');
    expect(await now()).toBe(390);
    await page.keyboard.press('Home');
    expect(await now()).toBe(320);
    // Home 之後欄寬有過渡動畫：等欄真的量到 320 寬（aria-valuenow 比畫面先到），再量熱區位置
    await expect.poll(async () => Math.round((await page.getByRole('complementary', {name: 'AI 解讀'}).boundingBox())!.width)).toBe(320);
    // 欄寬到了之後把手還有一段滑動（transform）：每 200ms 量一次，連兩次位置相同才點
    let again = await hit();
    for (let i = 0; i < 15; i++) {
      await page.waitForTimeout(200);
      const next = await hit();
      const settled = next.x === again.x;
      again = next;
      if (settled) break;
    }
    await page.mouse.dblclick(again.x + again.w / 2, y);
    await expect.poll(now).toBe(start);
    await log.check(info);
  });
  // ---- P8 W2-1：手機 BottomSheet 套用同一套三層骨架（桌機版見 a7／a8） ----
  /** 從選擇器對應的元素往上，overflow-y 是 auto／scroll 的祖先（不論現在有沒有真的在捲）；停在 dialog */
  const scrollAncestors = (page: Page, selector: string): Promise<string[]> =>
    page.evaluate((sel) => {
      const out: string[] = [];
      for (let el = document.querySelector(sel); el && el.tagName !== 'DIALOG'; el = el.parentElement) {
        const oy = getComputedStyle(el).overflowY;
        if (oy === 'auto' || oy === 'scroll') out.push(el.getAttribute('role') ?? el.getAttribute('data-testid') ?? el.tagName);
      }
      return out;
    }, selector);
  const noPageOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  /** 排一張盤、停在手機的收起那一格 */
  const mobileChart = async (page: Page, size: {width: number; height: number}) => {
    await page.setViewportSize(size);
    await page.goto('/');
    await fillSolar(page, SOLAR);
    await submitChart(page);
    await skipReveal(page);
    await expect(page.getByTestId(TID.talkPeek)).toBeVisible();
  };

  test('a10 手機 sheet 的三層骨架（P8 W2-1）：收起那一格、點宮升半高並切到宮位、唯一的捲動容器、頂與輸入框黏住、螢幕鍵盤', async ({page}, info) => {
    test.skip(info.project.name !== 'mobile', '手機專案（觸控、390 寬）；桌機欄見 a7');
    const log = new ProblemLog(page);
    await mobileChart(page, {width: 390, height: 844});
    const peek = page.getByTestId(TID.talkPeek);

    // 收起那一格：匿名＝訪客，主要按鈕導向登入；只掛 PeekBar（沒有分頁面板、輸入框）；整頁不橫向溢出
    await expect(peek).toHaveAttribute('data-kind', 'guest');
    await expect(page.getByTestId(TID.talkPeekSave)).toHaveText('保存命盤，請 AI 解讀');
    await expect(page.getByTestId(TID.talkPeekSave)).toHaveAttribute('href', '/account');
    await expect(page.getByTestId(TID.talkPanel)).toHaveCount(0);
    await expect(page.getByTestId(TID.talkComposer)).toHaveCount(0);
    const pb = (await page.getByTestId(TID.talkPeekSave).boundingBox())!;
    expect(pb.height, '收起那一格的主要按鈕：觸控目標至少 44px').toBeGreaterThanOrEqual(44);
    expect(pb.y + pb.height, '主要按鈕在視窗內').toBeLessThanOrEqual(844);
    expect(await noPageOverflow(page), '收起：整頁橫向溢出').toBeLessThanOrEqual(0);
    await shot(page, 'a10-peek-390');

    // 點宮：升到半高並切到「看解讀＞宮位」（沒有再用捲動去找詳情）；sheet 上緣約在視窗一半
    const board = page.getByRole('figure', {name: /十二宮命盤/});
    await board.getByRole('region', {name: /^事業宮/}).click();
    await expect(peek).toHaveCount(0);
    await expect(page.getByRole('tab', {name: '宮位'})).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('heading', {level: 2, name: /^事業宮/})).toBeVisible();
    // dialog 是整個視窗大的外框，sheet 的上緣以它唯一的捲動區（role=group）的上緣代表
    const sheetTop = () => page.locator('[role="group"]').first().evaluate((el) => el.getBoundingClientRect().top);
    await expect.poll(sheetTop).toBeGreaterThan(844 * 0.45);
    expect(await sheetTop()).toBeLessThan(844 * 0.6);
    // 詳情標題真的在 sheet 的可視範圍裡（toBeVisible 不管捲動位置；半高只剩約 240px，捲回頂端時詳情在範圍外——W2-1 主線截圖實測）
    await expect.poll(async () => {
      const h = (await page.getByRole('heading', {level: 2, name: /^事業宮/}).boundingBox())!;
      const c = (await page.getByTestId(TID.talkComposer).boundingBox())!;
      return h.y >= (await sheetTop()) && h.y + h.height <= c.y;
    }, {message: '點宮後宮位詳情的標題在 sheet 上緣與輸入框之間'}).toBe(true);
    expect(await noPageOverflow(page), '半高：整頁橫向溢出').toBeLessThanOrEqual(0);
    await shot(page, 'a10-half-390');

    // 唯一的捲動容器：輸入框往上只有 BottomSheet 的捲動區一個；面板自己不捲；灌長內容後輸入框仍在視窗內、頂（分頁列）仍看得到
    const composerBox = () => page.getByTestId(TID.talkComposer).boundingBox();
    expect(await scrollAncestors(page, tid(TID.talkComposer)), '輸入框往上的捲動祖先').toEqual(['group']);
    for (const panel of ['read', 'ask'] as const) {
      await page.getByRole('tab', {name: panel === 'read' ? '看解讀' : '問 AI'}).click();
      const sel = `[data-panel="${panel}"] [data-filler] p`;
      await page.evaluate((p) => {
        const el = document.querySelector(`[data-panel="${p}"]`)!;
        const filler = document.createElement('div');
        filler.setAttribute('data-filler', '');
        for (let i = 0; i < 120; i++) filler.appendChild(Object.assign(document.createElement('p'), {textContent: `長內容 ${i}`}));
        el.appendChild(filler);
      }, panel);
      expect(await scrollAncestors(page, sel), `${panel} 面板內的元素往上`).toEqual(['group']);
      expect(await page.evaluate((p) => getComputedStyle(document.querySelector(`[data-panel="${p}"]`)!).overflowY, panel), `${panel} 面板自己不捲`).toBe('visible');
      const before = await composerBox();
      expect(before!.y + before!.height, `${panel}：輸入框在視窗內`).toBeLessThanOrEqual(844);
      // 捲到底：輸入框位置不變（黏在底）、分頁列仍黏在捲動區上緣
      await page.evaluate(() => {
        const sc = document.querySelector('[role="group"]') as HTMLElement;
        sc.scrollTop = sc.scrollHeight;
      });
      // 容許 1px：解讀欄頂（分頁列 48.5px 等）有小數高度，捲到最底時 sticky 的位置會被像素對齊吃掉 0.5px（W2-2 加大觸控目標後才量到，不是版面位移）
      expect(Math.abs((await composerBox())!.y - before!.y), `${panel}：捲到底後輸入框位置`).toBeLessThanOrEqual(1);
      const tabsTop = await page.getByRole('tablist', {name: '解讀欄'}).evaluate((el) => el.getBoundingClientRect().top);
      expect(tabsTop, `${panel}：捲到底後分頁列仍在 sheet 內可見`).toBeGreaterThan((await sheetTop()) - 1);
      expect(tabsTop).toBeLessThan(844 / 2 + 100);
      expect(await noPageOverflow(page), `${panel}：整頁橫向溢出`).toBeLessThanOrEqual(0);
      if (panel === 'ask') {
        // 兩個面板共用一個捲動區：捲到頂再「看解讀→問 AI」，切過去捲到底（對話停在最新）
        await page.evaluate(() => {
          (document.querySelector('[role="group"]') as HTMLElement).scrollTop = 0;
        });
        await page.getByRole('tab', {name: '看解讀'}).click();
        await page.getByRole('tab', {name: '問 AI'}).click();
        await expect
          .poll(() =>
            page.evaluate(() => {
              const sc = document.querySelector('[role="group"]') as HTMLElement;
              return sc.scrollHeight - sc.scrollTop - sc.clientHeight;
            }),
          )
          .toBeLessThan(4);
      }
      await page.evaluate(() => document.querySelectorAll('[data-filler]').forEach((e) => e.remove()));
    }

    // 內容短時 sheet 不捲（欄只撐到捲動區的可視高度，不多出一截），輸入框在 sheet 底端（不浮在中間）
    await page.getByRole('button', {name: '展開', exact: true}).click();
    await expect(page.getByRole('button', {name: '收起', exact: true})).toBeVisible();
    await page.getByRole('tab', {name: '問 AI'}).click();
    await expect
      .poll(() =>
        page.evaluate(() => {
          const sc = document.querySelector('[role="group"]') as HTMLElement;
          return sc.scrollHeight - sc.clientHeight;
        }),
      )
      .toBeLessThanOrEqual(1);
    const cb = (await composerBox())!;
    expect(cb.y + cb.height, '全高、內容短：輸入框貼近視窗底端').toBeGreaterThan(844 - 40);
    await shot(page, 'a10-full-390');

    // 螢幕鍵盤（模擬：headless 沒有真鍵盤。把 visualViewport.height 縮小並送 resize，與 Android Chrome 鍵盤蓋住底部時的量測一致）
    const kb = 300;
    await page.evaluate((k) => {
      const vv = window.visualViewport!;
      Object.defineProperty(vv, 'height', {configurable: true, get: () => window.innerHeight - k});
      vv.dispatchEvent(new Event('resize'));
    }, kb);
    const chartPage = page.getByRole('heading', {name: '命盤與解讀', level: 1}).locator('..');
    await expect(chartPage).toHaveAttribute('data-kb', 'true');
    expect(await chartPage.evaluate((el) => (el as HTMLElement).style.getPropertyValue('--kb-inset'))).toBe(`${kb}px`);
    const kbBox = (await composerBox())!;
    expect(kbBox.y + kbBox.height, '鍵盤開著：輸入框在鍵盤上緣之上').toBeLessThanOrEqual(844 - kb + 1);
    expect(kbBox.y, '鍵盤開著：輸入框仍在視窗內').toBeGreaterThan(0);
    await shot(page, 'a10-keyboard-sim-390');
    await page.evaluate(() => {
      const vv = window.visualViewport!;
      delete (vv as unknown as Record<string, unknown>).height;
      vv.dispatchEvent(new Event('resize'));
    });
    await expect(chartPage).not.toHaveAttribute('data-kb', /.*/);
    await log.check(info);
  });

  test('a11 手機 sheet × 特大字級 × 320 寬（P8 W2-1）：八格、保存列、輸入框、分頁列都不溢出', async ({page}, info) => {
    test.skip(info.project.name !== 'mobile', '手機專案');
    const log = new ProblemLog(page);
    await mobileChart(page, {width: 320, height: 568});
    await page.getByRole('button', {name: '展開', exact: true}).click();
    await page.getByRole('button', {name: '展開', exact: true}).click();
    await expect(page.getByRole('button', {name: '收起', exact: true})).toBeVisible();
    await page.getByRole('button', {name: '解讀字級'}).click();
    await page.getByRole('menuitemradio', {name: '特大', exact: true}).click();
    await expect(page.getByTestId(TID.talkScale)).toHaveAttribute('data-text-size', 'xl');
    const dialog = (await page.getByRole('dialog', {name: 'AI 解讀'}).boundingBox())!;
    const inside = (b: {x: number; width: number}, what: string) => {
      expect(b.x, `${what}：左緣`).toBeGreaterThanOrEqual(dialog.x - 1);
      expect(b.x + b.width, `${what}：右緣`).toBeLessThanOrEqual(Math.min(dialog.x + dialog.width, 320) + 1);
    };
    const cells = page.getByTestId(TID.overview).getByRole('tab');
    expect(await cells.count()).toBe(OVERVIEW_SECTIONS.length + 1);
    for (const c of await cells.all()) {
      const name = await c.innerText();
      inside((await c.boundingBox())!, `八格「${name}」`);
      expect(await c.evaluate((el) => el.scrollWidth - el.clientWidth), `八格「${name}」文字溢出`).toBeLessThanOrEqual(0);
    }
    for (const t of await page.getByRole('tablist', {name: '解讀欄'}).getByRole('tab').all()) {
      const name = await t.innerText();
      inside((await t.boundingBox())!, `大分頁「${name}」`);
      expect(await t.evaluate((el) => el.scrollWidth - el.clientWidth), `大分頁「${name}」文字溢出`).toBeLessThanOrEqual(0);
    }
    inside((await page.getByRole('button', {name: '解讀字級'}).boundingBox())!, '字級鈕');
    const tabBox = await page.getByRole('tablist', {name: '解讀欄'}).getByRole('tab').evaluateAll((els) => els.map((e) => e.getBoundingClientRect()));
    expect(Math.abs(tabBox[0]!.width - tabBox[1]!.width), '320 × 特大：兩個分頁等寬').toBeLessThanOrEqual(1);
    expect(Math.abs(tabBox[0]!.top - tabBox[1]!.top), '320 × 特大：兩個分頁同一列').toBeLessThanOrEqual(1);
    // 觸控目標 ≥ 44px：Astryx 用偽元素擴出熱區，量不到盒子，改用命中測試——中心的左、上、下 21px 都要點到這顆鈕（右邊緊鄰「收起」，熱區在那裡交給鄰居，不量）
    const hit = (await page.getByRole('button', {name: '解讀字級'}).boundingBox())!;
    const hits = await page.evaluate(({x, y}) => [[-21, 0], [0, -21], [0, 21]].map(([dx, dy]) => document.elementFromPoint(x + dx!, y + dy!)?.closest('button')?.getAttribute('aria-label') ?? null), {x: hit.x + hit.width / 2, y: hit.y + hit.height / 2});
    expect(hits, '字級鈕觸控熱區 ≥ 44px').toEqual(['解讀字級', '解讀字級', '解讀字級']);
    inside((await page.getByTestId(TID.saveBar).boundingBox())!, '保存列');
    inside((await page.getByTestId(TID.talkComposer).boundingBox())!, '輸入框');
    const cb = (await page.getByTestId(TID.talkComposer).boundingBox())!;
    expect(cb.y + cb.height, '輸入框在視窗內').toBeLessThanOrEqual(568);
    expect(await noPageOverflow(page), '整頁橫向溢出').toBeLessThanOrEqual(0);
    expect(await scrollAncestors(page, tid(TID.talkComposer))).toEqual(['group']);
    await shot(page, 'a11-xl-320');
    await log.check(info);
  });

  // P8 W2-2：390 寬的排盤頁與匿名帳號頁，每個可點元素的真實點擊區 ≥ 44×44。
  // 量法：從元素中心往四個方向走，直到 elementFromPoint 不再回到它（或它的 label），加上元素自己的寬高。
  // 不看 CSS：Astryx 在觸控裝置用偽元素畫的熱區、我們用 padding 撐的區，量到的都是同一件事。
  const TOUCH_MIN = 44;
  // elementFromPoint 以整數像素取樣，44px 的熱區會量成 43：容許 1px 的取樣誤差
  const TOUCH_TOLERANCE = 1;
  // 具名豁免：{名稱, 理由}。每筆都要真的出現過，否則是死條目（見下面的斷言）
  const TOUCH_EXEMPT: ReadonlyArray<{name: string; why: string}> = [
    {name: '跳到主要內容', why: 'skip-link 平常移出畫面，只在鍵盤聚焦時才露出，不是觸控目標'},
  ];
  // scope：page＝sheet 以外的整頁（盤、時間軸）；sheet＝BottomSheet（dialog）裡面。半高時盤的下半被 sheet 蓋住，兩邊要分開量，
  // 否則被蓋住的元素會因為「中心點點到 sheet」而被誤判成點擊區太小
  const measureTouch = (page: Page, scope: 'page' | 'sheet' = 'page') =>
    page.evaluate(({exempt, scope}) => {
      const sel = 'button, a[href], [role=tab], [role=radio], [role=switch], [role=combobox], [role=checkbox], [role=menuitem], [role=menuitemradio], input, select, textarea, summary';
      const out: Array<{name: string; role: string; w: number; h: number}> = [];
      const exemptSeen: string[] = [];
      for (const el of document.querySelectorAll<HTMLElement>(sel)) {
        if ((el.closest('dialog') !== null) !== (scope === 'sheet')) continue;
        const name = (el.getAttribute('aria-label') ?? el.textContent ?? el.tagName).trim().slice(0, 20);
        if (exempt.includes(name)) {
          exemptSeen.push(name);
          continue;
        }
        if (el.closest('[aria-hidden=true]') || getComputedStyle(el).visibility === 'hidden') continue;
        let r = el.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) continue;
        if (r.top < 0 || r.bottom > innerHeight) {
          el.scrollIntoView({block: 'center'});
          r = el.getBoundingClientRect();
        }
        const tx = r.left + r.width / 2;
        const ty = r.top + r.height / 2;
        const lab = el.closest('label');
        const hit = (dx: number, dy: number) => {
          const x = tx + dx;
          const y = ty + dy;
          if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return false;
          const t = document.elementFromPoint(x, y);
          return !!t && (el.contains(t) || (!!lab && lab.contains(t)));
        };
        let up = 0, dn = 0, lf = 0, rt = 0;
        while (up < 40 && hit(0, -r.height / 2 - up - 1)) up++;
        while (dn < 40 && hit(0, r.height / 2 + dn + 1)) dn++;
        while (lf < 40 && hit(-r.width / 2 - lf - 1, 0)) lf++;
        while (rt < 40 && hit(r.width / 2 + rt + 1, 0)) rt++;
        out.push({name, role: el.getAttribute('role') ?? el.tagName.toLowerCase(), w: Math.round(r.width + lf + rt), h: Math.round(r.height + up + dn)});
      }
      return {out, exemptSeen};
    }, {exempt: TOUCH_EXEMPT.map((e) => e.name), scope});

  test('a12 手機 390：排盤頁與匿名帳號頁的觸控目標 ≥ 44×44', async ({page}, info) => {
    test.skip(info.project.name !== 'mobile', '手機專案（觸控、390 寬）');
    const log = new ProblemLog(page);
    const pages: ReadonlyArray<{path: string; ready: () => Promise<void>; min: number}> = [
      {path: '/', ready: () => expect(page.getByRole('heading', {name: '排一張命盤', level: 1})).toBeVisible(), min: 20},
      {path: '/account', ready: () => expect(page.getByRole('heading', {name: '帳號與命盤', level: 1})).toBeVisible(), min: 8},
    ];
    const exemptSeen = new Set<string>();
    for (const p of pages) {
      await page.goto(p.path);
      await p.ready();
      await page.waitForTimeout(500);
      const {out, exemptSeen: seen} = await measureTouch(page);
      seen.forEach((n) => exemptSeen.add(n));
      // 空跑防護：掃到的元素數不能掉到下限以下（選擇器或頁面壞了就不會假綠）
      expect(out.length, `${p.path} 掃到的可點元素數`).toBeGreaterThanOrEqual(p.min);
      const small = out.filter((x) => x.w < TOUCH_MIN - TOUCH_TOLERANCE || x.h < TOUCH_MIN - TOUCH_TOLERANCE);
      expect(small, `${p.path} 點擊區小於 44×44：${small.map((x) => `${x.role}「${x.name}」${x.w}×${x.h}`).join('；')}`).toEqual([]);
    }
    // 死條目檢查：豁免清單每一筆都要在掃過的頁面出現過
    for (const e of TOUCH_EXEMPT) expect(exemptSeen.has(e.name), `豁免「${e.name}」（${e.why}）沒出現在任何掃過的頁面`).toBe(true);
    await log.check(info);
  });

  // P8 W2-2 a13：命盤頁版面矩陣。規則（獨立於程式碼重寫一次，不 import layout-query）：
  //   兩欄 ＝ 寬 > 960，或（寬 > 768 且橫向（寬 ≥ 高）且高 ≥ 600）；其餘走 sheet。
  // 每個尺寸：整頁不橫向溢出、版面是預期的那一種；兩欄時盤寬 ≥ MIN_BOARD_PX、解讀欄在、時間軸的捲動容器不撐出整頁；
  // sheet 時：低矮視窗（高 < 500）展開直接全高，其餘半高，中間面板（分頁列下緣到輸入框上緣）可視高度 ≥ PANEL_MIN_PX，sheet 拉滿視窗寬。
  const MATRIX: ReadonlyArray<readonly [number, number]> = [[320, 568], [375, 667], [390, 844], [844, 390], [768, 1024], [960, 600], [800, 600], [1024, 768], [1280, 800], [1440, 900], [1920, 1080]];
  /** 盤的最小寬度（W1-6 的 MIN_BOARD_PX，ChartViewScreen）：矮視窗下盤再窄就比高度還小、字糊在一起 */
  const MIN_BOARD_PX = 400;
  /** 中間面板可視高度的下限：約五行字。量到的最小值：844×390 全高 131、320×568 特大半高 163（見 DESIGN.md 手機段） */
  const PANEL_MIN_PX = 120;
  const expectedTwoColumn = (w: number, h: number) => w > 960 || (w > 768 && w >= h && h >= 600);

  test('a13 命盤頁版面矩陣（P8 W2-2）：11 種視窗都不橫向溢出、版面符合斷點規則、sheet 面板讀得了、兩欄盤夠寬', async ({page}, info) => {
    test.skip(info.project.name !== 'chromium', '桌機專案；視窗大小自己設');
    const log = new ProblemLog(page);
    await page.setViewportSize({width: 1440, height: 900});
    await page.goto('/');
    await fillSolar(page, SOLAR);
    await submitChart(page);
    await skipReveal(page);
    const sheetCount = MATRIX.filter(([w, h]) => !expectedTwoColumn(w, h)).length;
    // 空跑防護：矩陣兩種版面都有，斷言才有意義
    expect(sheetCount, 'sheet 版面的尺寸數').toBeGreaterThanOrEqual(4);
    expect(MATRIX.length - sheetCount, '兩欄版面的尺寸數').toBeGreaterThanOrEqual(4);
    const panelVisible = () =>
      page.evaluate(() => document.querySelector<HTMLElement>('[data-testid="talk-composer"]')!.getBoundingClientRect().top - document.querySelector('[role="tablist"]')!.getBoundingClientRect().bottom);
    const measured: string[] = [];
    for (const [w, h] of MATRIX) {
      const tag = `${w}×${h}`;
      await page.setViewportSize({width: w, height: h});
      await page.waitForTimeout(500);
      const expand = page.getByRole('button', {name: '展開', exact: true});
      const twoCol = expectedTwoColumn(w, h);
      if (twoCol) {
        await expect(expand, `${tag} 應是兩欄（沒有 sheet 的展開鈕）`).toHaveCount(0);
        await expect(page.getByRole('complementary', {name: 'AI 解讀'}), `${tag} 解讀欄在`).toBeVisible();
        const boardW = (await page.getByRole('figure', {name: /十二宮命盤/}).boundingBox())!.width;
        expect(boardW, `${tag} 兩欄的盤寬`).toBeGreaterThanOrEqual(MIN_BOARD_PX);
        // 時間軸：相鄰兩段的宮名字之間要有空隙（1024×768 在 W2-2 之前是「田宅宮福德宮」黏成一串）；放不下時可橫向捲動、但不撐出整頁（下面的溢出斷言）
        const axis = await page.getByTestId(TID.timeSegment).evaluateAll((segs) => {
          const rects = segs.map((s) => {
            const r = document.createRange();
            r.selectNodeContents(s.querySelector('i')!);
            return r.getBoundingClientRect();
          });
          let gap = Infinity;
          for (let i = 1; i < rects.length; i++) gap = Math.min(gap, rects[i]!.left - rects[i - 1]!.right);
          const sc = segs[0]!.parentElement!;
          return {gap: Math.round(gap), scrolls: sc.scrollWidth > sc.clientWidth, count: segs.length};
        });
        expect(axis.count, `${tag} 時間軸大限段數`).toBe(12);
        expect(axis.gap, `${tag} 相鄰宮名之間的空隙（px）`).toBeGreaterThanOrEqual(6);
        measured.push(`${tag} 兩欄 盤寬 ${Math.round(boardW)}、宮名間隙 ${axis.gap}、時間軸${axis.scrolls ? '橫捲' : '放得下'}`);
      } else {
        await expect(page.getByRole('complementary', {name: 'AI 解讀'}), `${tag} 應是 sheet（沒有常駐的解讀欄）`).toHaveCount(0);
        // 收起那一格 → 展開（低矮視窗直接全高，其餘半高）
        await page.evaluate(() => scrollTo(0, 0));
        const shrink = page.getByRole('button', {name: '收起', exact: true});
        // 標題列的按鈕：半高叫「展開」、全高叫「收起」
        await expect(expand).toBeVisible();
        await expand.click();
        await expect(page.getByRole('button', {name: /^(展開|收起)$/})).toBeVisible();
        await page.waitForTimeout(700);
        const pv = await panelVisible();
        expect(pv, `${tag} sheet 中間面板可視高度`).toBeGreaterThanOrEqual(PANEL_MIN_PX);
        // sheet 不蓋住導覽列：低矮視窗若仍給「半高 ≥ 380px」，會比全高（視窗扣頁首）還高、把導覽列也蓋掉
        // 頁首會被 keep-palace 的捲動帶走，所以只取它的高度（sheet 全高的上緣 ＝ 頁首高度）
        const bannerBottom = (await page.getByRole('banner').boundingBox())!.height;
        const sheetTopY = (await page.locator('[role="group"]').first().boundingBox())!.y;
        expect(sheetTopY, `${tag} sheet 上緣不高過導覽列下緣`).toBeGreaterThanOrEqual(bannerBottom - 1);
        const groupW = (await page.locator('[role="group"]').first().boundingBox())!.width;
        expect(groupW, `${tag} sheet 拉滿視窗寬（兩側不露出盤的殘片）`).toBeGreaterThanOrEqual(w - 4);
        measured.push(`${tag} sheet 面板 ${Math.round(pv)}`);
        // 特大字級：最窄最矮的組合（320×568）在 W2-2 之前半高只剩一行
        if (w === 320) {
          await page.getByRole('button', {name: '解讀字級'}).click();
          await page.getByRole('menuitemradio', {name: /特大/}).click();
          await page.waitForTimeout(400);
          const pvXl = await panelVisible();
          expect(pvXl, `${tag} 特大字級的面板可視高度`).toBeGreaterThanOrEqual(PANEL_MIN_PX);
          measured.push(`${tag} 特大 面板 ${Math.round(pvXl)}`);
          await page.getByRole('button', {name: '解讀字級'}).click();
          await page.getByRole('menuitemradio', {name: /標準/}).click();
        }
        // 收回收起那一格，下一個尺寸從同一個起點開始
        // 一路展開到全高再收起，回到收起那一格
        for (let i = 0; i < 3 && !(await shrink.isVisible()); i++) await expand.click();
        await shrink.click();
        await expect(page.getByTestId(TID.talkPeek)).toBeVisible();
      }
      expect(await noPageOverflow(page), `${tag} 整頁橫向溢出`).toBeLessThanOrEqual(0);
    }
    info.annotations.push({type: 'matrix', description: measured.join('；')});
    await log.check(info);
  });

  test('a14 命盤頁觸控目標（P8 W2-2）：390 的盤下開關、時間軸、解讀欄（收起／半高兩個分頁）真實點擊區 ≥ 44×44', async ({page}, info) => {
    test.skip(info.project.name !== 'mobile', '手機專案（觸控、390 寬）');
    const log = new ProblemLog(page);
    await mobileChart(page, {width: 390, height: 844});
    const check = async (label: string, scope: 'page' | 'sheet', min: number) => {
      await page.waitForTimeout(500);
      const {out} = await measureTouch(page, scope);
      // 空跑防護：掃到的可點元素數不能掉到下限以下
      expect(out.length, `${label} 掃到的可點元素數`).toBeGreaterThanOrEqual(min);
      const small = out.filter((x) => x.w < TOUCH_MIN - TOUCH_TOLERANCE || x.h < TOUCH_MIN - TOUCH_TOLERANCE);
      expect(small, `${label} 點擊區小於 44×44：${small.map((x) => `${x.role}「${x.name}」${x.w}×${x.h}`).join('；')}`).toEqual([]);
    };
    // 收起：盤下開關、重看排盤過程、時間軸（本命／大限／流年與十三段）、年份控制、收起那一格的按鈕
    await check('收起·盤與時間軸', 'page', 20);
    await check('收起·sheet', 'sheet', 1);
    // 半高：解讀欄（字級鈕、展開、兩個分頁、保存列連結、輸入框與送出鈕），兩個分頁各量一次
    await page.getByRole('button', {name: '展開', exact: true}).click();
    await expect(page.getByRole('button', {name: '解讀字級'})).toBeVisible();
    for (const t of ['看解讀', '問 AI']) {
      await page.getByRole('tab', {name: t}).click();
      await check(`半高·${t}`, 'sheet', 6);
    }
    // 字級選單展開時，三個選項也要夠大
    await page.getByRole('button', {name: '解讀字級'}).click();
    await expect(page.getByRole('menuitemradio', {name: /特大/})).toBeVisible();
    await check('半高·字級選單', 'sheet', 9);
    await log.check(info);
  });
  test('a15 手機 sheet 的互動修正（W3-2a）：字級選單 Esc 只關選單；橫向手機 844×390 頂不黏、可讀區變大；半高底部只剩一條線', async ({page}, info) => {
    test.skip(info.project.name !== 'mobile', '手機專案（觸控）');
    const log = new ProblemLog(page);
    await mobileChart(page, {width: 390, height: 844});
    await page.getByRole('figure', {name: /十二宮命盤/}).getByRole('region', {name: /^事業宮/}).click();
    const sheet = page.getByRole('dialog', {name: 'AI 解讀'});
    const aa = page.getByRole('button', {name: '解讀字級'});
    const menu = page.getByRole('menu', {name: '解讀字級'});
    // 13：Esc 只關選單、焦點回「Aa」，sheet 不收；選單關著再按 Esc 才收 sheet
    await aa.click();
    await expect(menu).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(aa).toBeFocused();
    await expect(sheet).toBeVisible();
    // 24：半高 sheet 底部（最後一格內容與輸入框之間）不再疊三條線：輸入框列上緣之上 40px 內只有輸入框列自己的一條
    const lines = await page.evaluate(() => {
      const bar = document.querySelector('[data-testid="talk-composer"]')!.getBoundingClientRect();
      let n = 0;
      for (const el of document.querySelectorAll('dialog *')) {
        const cs = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        if (r.height === 0) continue;
        if (parseFloat(cs.borderBottomWidth) > 0 && cs.borderBottomStyle !== 'none' && r.bottom > bar.top - 40 && r.bottom <= bar.top) n++;
        if (parseFloat(cs.borderTopWidth) > 0 && cs.borderTopStyle !== 'none' && r.top > bar.top - 40 && r.top <= bar.top + 1 && el !== document.querySelector('[data-testid="talk-composer"]')) n++;
      }
      return n;
    });
    expect(lines, '輸入框列上方 40px 內的橫線（不含輸入框列自己的上緣）').toBe(0);
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();

    // 3：橫向手機（高 < 500）全高 sheet 的頂不黏：往下捲後分頁列捲走；可讀區（可捲區扣黏住的頂與輸入框）比黏住時大
    await mobileChart(page, {width: 844, height: 390});
    await page.getByRole('button', {name: '展開', exact: true}).click();
    await expect(page.getByRole('tablist', {name: '解讀欄'})).toBeVisible();
    const measure = () =>
      page.evaluate(() => {
        const sc = document.querySelector('[role="group"]') as HTMLElement;
        const top = document.querySelector('[data-testid="talk-top"]') as HTMLElement;
        const bar = document.querySelector('[data-testid="talk-composer"]') as HTMLElement;
        const sticky = getComputedStyle(top).position === 'sticky';
        return {sticky, readable: Math.round(sc.clientHeight - (sticky ? top.getBoundingClientRect().height : 0) - bar.getBoundingClientRect().height), scroll: sc.scrollHeight - sc.clientHeight};
      });
    const after = await measure();
    info.annotations.push({type: 'low-viewport', description: `after ${JSON.stringify(after)}`});
    expect(after.sticky, '矮視窗頂不黏').toBe(false);
    // 對照：把黏住加回去（舊行為）量到的可讀區；新的必須明顯變大（W3-2a 前 155px、後 255px）
    await page.addStyleTag({content: '[data-low] [data-testid="talk-top"]{position:sticky !important}'});
    const before = await measure();
    info.annotations.push({type: 'low-viewport', description: `before(sticky) ${JSON.stringify(before)}`});
    expect(before.sticky).toBe(true);
    expect(after.readable - before.readable, '可讀區變大（px）').toBeGreaterThanOrEqual(80);
    await log.check(info);
  });

});
