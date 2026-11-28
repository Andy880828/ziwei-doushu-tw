// 守門：/about 是全站唯一放聲明與來源標註的畫面；外殼每一頁都有通往它的連結。
// 文字取自 src/legal.ts（單一決定點），本檔不寫第二份字串。
import {cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react';
import {afterEach, beforeAll, describe, expect, it, vi} from 'vitest';
import {App} from '../src/App';
import {AuthProvider} from '../src/account/auth';
import {ChartSessionProvider} from '../src/chart-session';
import {TID} from '../src/testids';
import AccountMenu from '../src/shell/AccountMenu';
import {AboutScreen} from '../src/screens/AboutScreen';
import {ROUTES, RouterProvider} from '../src/router';
import type {ColorMode} from '../src/color-mode';
import {DATASET_ATTRIBUTION, ENGINE_ATTRIBUTIONS, GENERAL_DISCLAIMER, HEALTH_DISCLAIMER, NI_CONTENT_NOTICE} from '../src/legal';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const text = (c: HTMLElement) => (c.textContent ?? '').replace(/\s+/g, ' ');
const hrefs = (c: HTMLElement) => [...c.querySelectorAll('a')].map((a) => a.getAttribute('href'));

describe('/about 的內容', () => {
  it('健康聲明、倪師聲明、免責都在', () => {
    const {container} = render(<AboutScreen />);
    const t = text(container);
    expect(HEALTH_DISCLAIMER.length).toBeGreaterThan(0);
    expect(t).toContain(HEALTH_DISCLAIMER);
    expect(t).toContain(NI_CONTENT_NOTICE);
    expect(t).toContain(GENERAL_DISCLAIMER);
  });

  it('資料集與 CC BY 兩個連結的 href、作者都在', () => {
    const {container} = render(<AboutScreen />);
    expect(hrefs(container)).toContain(DATASET_ATTRIBUTION.url);
    expect(hrefs(container)).toContain(DATASET_ATTRIBUTION.licenseUrl);
    expect(DATASET_ATTRIBUTION.licenseUrl).toMatch(/creativecommons\.org\/licenses\/by\/4\.0/);
    expect(text(container)).toContain(DATASET_ATTRIBUTION.author);
  });

  it('引擎的三筆 MIT：連結與版權聲明都在', () => {
    const {container} = render(<AboutScreen />);
    expect(ENGINE_ATTRIBUTIONS).toHaveLength(3);
    for (const a of ENGINE_ATTRIBUTIONS) {
      expect(a.license).toBe('MIT');
      expect(hrefs(container)).toContain(a.url);
      expect(text(container)).toContain(a.copyright);
    }
  });
});

describe('外殼', () => {
  for (const route of ROUTES.filter((r) => r.id !== 'about')) {
    it(`${route.path}：有導覽，且有通往 /about 的連結`, async () => {
      stubSession(null);
      const {container} = renderApp(route.path);
      expect(container.querySelector('nav[aria-label="主要導覽"]')).toBeTruthy();
      expect(hrefs(container)).toContain('/about');
      // 沒有頁尾：聲明不在導覽殼層
      expect(container.querySelector('footer')).toBeNull();
    });
  }

  it('主導覽三項，順序照使用流程：排盤、命盤、我的命盤', () => {
    stubSession(null);
    renderApp();
    const nav = screen.getByRole('navigation', {name: '主要導覽'});
    expect([...nav.querySelectorAll('a')].map((a) => a.textContent)).toEqual(['排盤', '命盤', '我的命盤']);
  });

  it('主題圖示鈕的名稱說的是「按下去會變成什麼」', () => {
    stubSession(null);
    renderApp();
    expect(screen.getByRole('button', {name: '改用暗色'})).toBeTruthy();
  });

  it('匿名：帳號入口是「登入」連結', async () => {
    stubSession(null);
    renderApp();
    const entry = await waitFor(() => {
      const el = screen.getByTestId(TID.accountEntry);
      expect(el.getAttribute('data-state')).toBe('anonymous');
      return el;
    });
    expect(entry.textContent).toBe('登入');
    expect(entry.getAttribute('href')).toBe('/account');
  });

  it('已登入：帳號入口是使用者名稱的選單鈕，不是「登入」', async () => {
    stubSession({id: 'u1', username: 'tester', role: 'user', aiApproved: true});
    renderApp();
    const entry = await waitFor(() => {
      const el = screen.getByTestId(TID.accountEntry);
      expect(el.getAttribute('data-state')).toBe('signed-in');
      return el;
    });
    expect(entry.textContent).toBe('tester');
    expect(entry.getAttribute('aria-haspopup')).toBeTruthy();
  });

  it('已登入：點帳號入口一定打開選單（chunk 還沒到時點的佔位鈕也不吞掉這一下）', async () => {
    stubSession({id: 'u1', username: 'tester', role: 'user', aiApproved: true});
    renderApp();
    const entry = await waitFor(() => {
      const el = screen.getByTestId(TID.accountEntry);
      expect(el.getAttribute('data-state')).toBe('signed-in');
      return el;
    });
    fireEvent.click(entry);
    await waitFor(() => expect(screen.getByRole('menu')).toBeTruthy());
  });

  it('AccountMenu 帶 initialOpen 掛上時選單已打開（佔位鈕被點過的那條路徑）', async () => {
    stubSession({id: 'u1', username: 'tester', role: 'user', aiApproved: true});
    render(
      <AuthProvider>
        <RouterProvider>
          <AccountMenu user={{id: 'u1', username: 'tester', role: 'user', aiApproved: true}} initialOpen />
        </RouterProvider>
      </AuthProvider>,
    );
    // 焦點回觸發鈕的部分 jsdom 重現不了（佔位鈕被換掉的情境），由 e2e b 讓 chunk 晚到來守
    await waitFor(() => expect(screen.getByRole('menu')).toBeTruthy());
  });

  it('查不到登入狀態：不假裝沒登入（不寫「登入」）', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', {status: 500})));
    renderApp();
    const entry = await waitFor(() => {
      const el = screen.getByTestId(TID.accountEntry);
      expect(el.getAttribute('data-state')).toBe('unavailable');
      return el;
    });
    expect(entry.textContent).toBe('帳號');
  });
});

describe('命盤頁的空狀態（P7-W9b，A0 審計 O11）', () => {
  // 命盤頁是延遲載入的 chunk：全量平行跑時冷轉譯它會超過 findBy 預設的 1 秒（2026-11-28 全量跑多次偶發紅）。
  // 先把模組載好，這兩條量的是畫面行為，不是模組轉譯的時間。
  beforeAll(() => import('../src/screens/ChartViewScreen'), 30_000);

  it('匿名：「去排盤」是連到排盤頁的按鈕；沒有多出的「我的命盤」（只有導覽列那一個）', async () => {
    stubSession(null);
    renderApp('/chart');
    const go = await screen.findByRole('link', {name: '去排盤'});
    expect(go.getAttribute('href')).toBe('/');
    expect(screen.getAllByRole('link', {name: '我的命盤'})).toHaveLength(1);
  });

  it('已登入：多一個「我的命盤」入口，連到帳號頁', async () => {
    stubSession({id: 'u1', username: 'tester', role: 'user', aiApproved: true});
    renderApp('/chart');
    await waitFor(() => expect(screen.getAllByRole('link', {name: '我的命盤'})).toHaveLength(2));
    for (const a of screen.getAllByRole('link', {name: '我的命盤'})) expect(a.getAttribute('href')).toBe('/account');
  });
});

const colorModeStub = {preference: 'light', resolved: 'light', toggle: () => undefined} as unknown as ColorMode;

/** 以 fetch 假回應 GET /auth/session 與 GET /me/ai-quota */
function stubSession(user: {id: string; username: string; role: string; aiApproved: boolean} | null): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      const body = url.includes('/auth/session') ? {user} : url.includes('/me/ai-quota') ? {allowed: true, status: 'allowed', balanceUsd: null} : {};
      return new Response(JSON.stringify(body), {status: 200, headers: {'Content-Type': 'application/json'}});
    }),
  );
}

function renderApp(path = '/about') {
  window.history.pushState(null, '', path);
  return render(
    <RouterProvider>
      <AuthProvider>
        <ChartSessionProvider>
          <App colorMode={colorModeStub} />
        </ChartSessionProvider>
      </AuthProvider>
    </RouterProvider>,
  );
}
