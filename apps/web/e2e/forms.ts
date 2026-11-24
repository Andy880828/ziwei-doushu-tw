// 排盤表單的操作：一律經由畫面上的標籤（可及名稱）找元件，跟使用者與報讀器看到的一樣。
import {expect} from '@playwright/test';
import type {Page} from '@playwright/test';

export interface SolarBirth {
  minguoYear: number;
  month: number;
  day: number;
  /** 'HHMM' */
  clock: string;
  city: string;
  gender: '男' | '女';
  nickname?: string;
}

export interface LunarBirth {
  minguoYear: number;
  /** 畫面上的月名，例如「五月」 */
  monthName: string;
  isLeap: boolean;
  /** 畫面上的日名，例如「初十」 */
  dayName: string;
  /** 時辰選項的開頭，例如「辰時」 */
  branch: string;
  gender: '男' | '女';
}

async function pick(page: Page, combobox: string, option: string): Promise<void> {
  await page.getByRole('combobox', {name: combobox, exact: true}).click();
  await page.getByRole('option', {name: option, exact: true}).click();
}

/** 民國年、國曆、知道幾點幾分（台灣縣市） */
export async function fillSolar(page: Page, b: SolarBirth): Promise<void> {
  if (b.nickname) await page.getByRole('textbox', {name: /稱呼/}).fill(b.nickname);
  await expect(page.getByRole('radio', {name: '民國'})).toBeChecked();
  await page.getByRole('spinbutton', {name: '民國幾年'}).fill(String(b.minguoYear));
  await page.getByRole('radio', {name: '國曆'}).check();
  await pick(page, '月', `${b.month} 月`);
  await page.getByRole('spinbutton', {name: '日'}).fill(String(b.day));
  await page.getByRole('radio', {name: '知道幾點幾分'}).check();
  const clock = page.getByLabel('幾點幾分', {exact: true});
  if (await page.evaluate(() => matchMedia('(pointer: coarse)').matches)) {
    // 觸控裝置：這是原生選時器（單一 <input type=time>），不是分段輸入，直接填 HH:MM
    await clock.fill(`${b.clock.slice(0, 2)}:${b.clock.slice(2)}`);
  } else {
    await clock.click();
    await page.keyboard.type(b.clock);
  }
  await page.getByRole('button', {name: /^出生地/}).click();
  await page.getByRole('option', {name: b.city, exact: true}).click();
  await page.getByRole('radio', {name: b.gender, exact: true}).check();
}

/** 民國年、農曆（可勾閏月）、只知道時辰 */
export async function fillLunar(page: Page, b: LunarBirth): Promise<void> {
  await page.getByRole('spinbutton', {name: '民國幾年'}).fill(String(b.minguoYear));
  await page.getByRole('radio', {name: '農曆'}).check();
  await pick(page, '月', b.monthName);
  await pick(page, '日', b.dayName);
  const leap = page.getByRole('checkbox', {name: '閏月'});
  // 閏月的可用與否由 GET /calendar/lunar-years 查到的當年閏月決定（查到之前是停用的）
  if (b.isLeap) {
    await expect(leap).toBeEnabled();
    await leap.check();
  }
  await page.getByRole('radio', {name: '只知道時辰'}).check();
  await page.getByRole('combobox', {name: '時辰', exact: true}).click();
  await page.getByRole('option', {name: new RegExp(`^${b.branch}`)}).click();
  await page.getByRole('radio', {name: b.gender, exact: true}).check();
}

export async function submitChart(page: Page): Promise<void> {
  await page.getByRole('button', {name: '排盤', exact: true}).click();
  await expect(page.getByRole('heading', {name: '命盤與解讀', level: 1})).toBeVisible();
  await expect(page.getByRole('figure', {name: /十二宮命盤/})).toBeVisible();
}

/** 命盤中央的說明欄：術語（dt）→ 內容（dd） */
export async function centerValue(page: Page, term: string): Promise<string> {
  const dd = page.getByRole('figure', {name: /十二宮命盤/}).getByRole('term').filter({hasText: new RegExp(`^${term}$`)}).locator('xpath=following-sibling::dd[1]');
  return (await dd.innerText()).trim();
}

/**
 * 安星順序：播放中就按「跳過動畫」，最後一定停在「播完」（有「重看排盤過程」）。
 * 同一個分頁的第二張盤、或開了減少動態效果時不會自動播（chart/reveal.ts 的 useReveal），這時直接是播完的狀態，不必跳過。
 */
export async function skipReveal(page: Page): Promise<void> {
  const replay = page.getByRole('button', {name: '重看排盤過程'});
  const skip = page.getByRole('button', {name: '跳過動畫', exact: true});
  // 兩者必有其一：等到其中一個出現，避免在命盤剛掛上、按鈕還沒畫出來的瞬間判斷錯
  await expect(replay.or(skip)).toBeVisible();
  if (await skip.isVisible()) await skip.click();
  await expect(replay).toBeVisible();
  await expect(skip).toHaveCount(0);
}

/**
 * 手機：解讀欄是 bottom sheet，展開到全高（每按一次「展開」往上一段，到全高鈕名變成「收起」）。
 * 桌機沒有 sheet（解讀欄常駐），什麼都不做。回傳是不是 sheet。
 */
export async function openTalkSheet(page: Page): Promise<boolean> {
  const expand = page.getByRole('button', {name: '展開', exact: true});
  if (!(await expand.isVisible())) return false;
  const shrink = page.getByRole('button', {name: '收起', exact: true});
  for (let i = 0; i < 3 && !(await shrink.isVisible()); i++) {
    await expand.click();
    await page.waitForTimeout(600);
  }
  await expect(shrink).toBeVisible();
  return true;
}
