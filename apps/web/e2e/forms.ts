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

/** 民國年、國曆、台灣縣市鐘點 */
export async function fillSolar(page: Page, b: SolarBirth): Promise<void> {
  if (b.nickname) await page.getByRole('textbox', {name: /稱呼/}).fill(b.nickname);
  await expect(page.getByRole('radio', {name: '民國'})).toBeChecked();
  await page.getByRole('spinbutton', {name: '民國幾年'}).fill(String(b.minguoYear));
  await page.getByRole('radio', {name: '國曆'}).check();
  await pick(page, '月', `${b.month} 月`);
  await page.getByRole('spinbutton', {name: '日'}).fill(String(b.day));
  await page.getByRole('radio', {name: '鐘點與縣市'}).check();
  const clock = page.getByLabel('鐘點', {exact: true});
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

/** 民國年、農曆（可勾閏月）、直接選時辰 */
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
  await page.getByRole('radio', {name: '直接選時辰'}).check();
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

/** 跳過安星順序動畫（播放中才有「跳過」） */
export async function skipReveal(page: Page): Promise<void> {
  const skip = page.getByRole('button', {name: '跳過', exact: true});
  if (await skip.isVisible()) await skip.click();
  await expect(page.getByRole('button', {name: '重播安星順序'})).toBeVisible();
}
