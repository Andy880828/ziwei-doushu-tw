// 排盤表單的操作（P7-W9b，A0 審計 O1–O4）：送出空表單後焦點與頂端那一行、出生年三選一、進階的現值。
// 選擇器一律是 role＋名稱或 testid（selector-contract.test.ts）。
import {cleanup, render, screen, waitFor} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {ChartSessionProvider} from '../src/chart-session';
import {RouterProvider} from '../src/router';
import {ChartInputScreen} from '../src/screens/ChartInputScreen';
import {TID} from '../src/testids';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderInput() {
  window.history.pushState(null, '', '/');
  // 前端驗證擋得住的情況不該打到 api；打到就讓測試看得出來
  const fetchSpy = vi.fn(async () => new Response('{}', {status: 500}));
  vi.stubGlobal('fetch', fetchSpy);
  render(
    <RouterProvider>
      <ChartSessionProvider>
        <ChartInputScreen />
      </ChartSessionProvider>
    </RouterProvider>,
  );
  return fetchSpy;
}

describe('送出空表單（O1）', () => {
  it('焦點落在第一個錯誤欄（出生年的數字欄），頂端一行寫「有 5 欄要補」且是 role=status；不送請求', async () => {
    const fetchSpy = renderInput();
    await userEvent.click(screen.getByRole('button', {name: '排盤'}));
    const year = screen.getByRole('spinbutton', {name: '民國幾年'});
    await waitFor(() => expect(document.activeElement).toBe(year));
    expect(year.getAttribute('aria-invalid')).toBe('true');
    const summary = screen.getByTestId(TID.formErrorSummary);
    expect(summary.getAttribute('role')).toBe('status');
    expect(summary.textContent).toBe('有 5 欄要補');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('補上一欄，頂端的數字跟著少一', async () => {
    renderInput();
    await userEvent.click(screen.getByRole('button', {name: '排盤'}));
    await userEvent.type(screen.getByRole('spinbutton', {name: '民國幾年'}), '79');
    await userEvent.tab();
    await waitFor(() => expect(screen.getByTestId(TID.formErrorSummary).textContent).toBe('有 4 欄要補'));
  });

  it('年份填了：焦點改落在下一個錯誤欄（月份選單），照畫面順序找', async () => {
    renderInput();
    // 改用「只知道時辰」：錯誤欄的組合跟著變，找的仍是畫面上第一個
    await userEvent.type(screen.getByRole('spinbutton', {name: '民國幾年'}), '79');
    await userEvent.tab();
    await userEvent.click(screen.getByRole('radio', {name: '只知道時辰'}));
    await userEvent.click(screen.getByRole('button', {name: '排盤'}));
    // 年份已填，第一個錯誤是月份（選單）
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('combobox', {name: /^月/})));
  });
});

describe('出生年三選一（O2）', () => {
  it('民國／民前／西元是同一組 radio，沒有第二層的「紀元」；數字欄名稱跟著換', async () => {
    renderInput();
    const group = screen.getByRole('radiogroup', {name: '年份寫法'});
    expect(group).toBeTruthy();
    expect(screen.getByRole('radio', {name: '民國'}).getAttribute('aria-checked')).toBe('true');
    expect(screen.queryByRole('combobox', {name: '紀元'})).toBeNull();
    await userEvent.click(screen.getByRole('radio', {name: '民前'}));
    expect(screen.getByRole('spinbutton', {name: '民前幾年'})).toBeTruthy();
    await userEvent.click(screen.getByRole('radio', {name: '西元'}));
    expect(screen.getByRole('spinbutton', {name: '西元幾年'})).toBeTruthy();
  });
});

describe('選項狀態與進階（O3、O4）', () => {
  it('性別還沒選：有提示「請選一個」；選了提示就消失', async () => {
    renderInput();
    expect(screen.getByText('請選一個')).toBeTruthy();
    await userEvent.click(screen.getByRole('radio', {name: '女'}));
    expect(screen.queryByText('請選一個')).toBeNull();
  });

  it('「進階」收合時就看得到目前的宮名用法', () => {
    renderInput();
    expect(screen.getByRole('button', {name: /^進階（宮名：台灣慣用）/})).toBeTruthy();
  });
});
