// 管理頁：入口只給管理員、清單、核可的 request、停用要先確認、重設密碼的擋下。
// 後端的 403 本來就會擋；這裡守的是畫面不把操作給不該看的人，以及送出的 request 形狀。
import {cleanup, fireEvent, render, screen, waitFor, within} from '@testing-library/react';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {App} from '../src/App';
import {AuthProvider} from '../src/account/auth';
import {ChartSessionProvider} from '../src/chart-session';
import {RouterProvider} from '../src/router';
import {TID} from '../src/testids';
import type {ColorMode} from '../src/color-mode';
import {opaqueRedirect} from './gate-redirect';

beforeEach(() => {
  // jsdom 沒有實作 <dialog> 的 showModal／close（Astryx Dialog 用 showModal）
  const proto = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
  proto.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  proto.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ADMIN = {id: 'a0000000-0000-4000-8000-000000000001', username: 'boss', role: 'admin', aiApproved: true};
const USERS = [
  {id: ADMIN.id, username: 'boss', role: 'admin', status: 'active', aiApproved: true, createdAt: '2026-11-01T00:00:00.000Z', balanceUsd: '2.5000000000'},
  {id: 'b0000000-0000-4000-8000-000000000002', username: 'newbie', role: 'user', status: 'active', aiApproved: false, createdAt: '2026-11-20T08:00:00.000Z', balanceUsd: null},
  {id: 'c0000000-0000-4000-8000-000000000003', username: 'gone', role: 'user', status: 'disabled', aiApproved: false, createdAt: '2026-11-10T08:00:00.000Z', balanceUsd: null},
];

interface Call {
  url: string;
  method: string;
  body: unknown;
}

/** 假後端：session、額度、管理 API。回傳記錄下來的呼叫 */
function stubBackend(sessionUser: typeof ADMIN | {id: string; username: string; role: string; aiApproved: boolean} | null, adminStatus = 200): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json'}});
      if (url.includes('/auth/session')) return json({user: sessionUser});
      if (url.includes('/me/ai-quota')) return json({allowed: true, status: 'allowed', balanceUsd: null});
      if (url.includes('/admin/users')) {
        calls.push({url, method, body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined});
        if (adminStatus === 403) return json({error: {code: 'forbidden'}}, 403);
        if (method === 'GET') return json({users: USERS});
        if (url.endsWith('/password')) return new Response(null, {status: 204});
        return json({user: USERS[1]});
      }
      return json({});
    }),
  );
  return calls;
}

const colorModeStub = {preference: 'light', resolved: 'light', toggle: () => undefined} as unknown as ColorMode;
function renderApp(path: string) {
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

const rowOf = async (name: string) => (await waitFor(() => screen.getAllByTestId(TID.adminRow).find((r) => r.getAttribute('data-username') === name)!));

describe('入口', () => {
  it('管理員的帳號選單有「管理」', async () => {
    stubBackend(ADMIN);
    renderApp('/about');
    fireEvent.click(await waitFor(() => {
      const el = screen.getByTestId(TID.accountEntry);
      expect(el.getAttribute('data-state')).toBe('signed-in');
      return el;
    }));
    const menu = await screen.findByRole('menu');
    expect(within(menu).getByRole('menuitem', {name: '管理'})).toBeTruthy();
  });

  it('一般使用者的帳號選單沒有「管理」', async () => {
    stubBackend({id: 'u1', username: 'tester', role: 'user', aiApproved: true});
    renderApp('/about');
    fireEvent.click(await waitFor(() => {
      const el = screen.getByTestId(TID.accountEntry);
      expect(el.getAttribute('data-state')).toBe('signed-in');
      return el;
    }));
    const menu = await screen.findByRole('menu');
    expect(within(menu).getByRole('menuitem', {name: '我的帳號'})).toBeTruthy();
    expect(within(menu).queryByRole('menuitem', {name: '管理'})).toBeNull();
  });
});

describe('沒有權限', () => {
  it('匿名開 /admin：說沒有權限、給回帳號頁的連結，且不呼叫管理 API', async () => {
    const calls = stubBackend(null);
    renderApp('/admin');
    const denied = await screen.findByTestId(TID.adminDenied);
    expect(denied.textContent).toContain('只有管理員');
    expect(within(denied).getByRole('link', {name: '回到帳號頁'}).getAttribute('href')).toBe('/account');
    expect(calls).toHaveLength(0);
  });

  it('一般使用者開 /admin：同樣不顯示清單，也不呼叫管理 API', async () => {
    const calls = stubBackend({id: 'u1', username: 'tester', role: 'user', aiApproved: true});
    renderApp('/admin');
    await screen.findByTestId(TID.adminDenied);
    expect(screen.queryAllByTestId(TID.adminRow)).toHaveLength(0);
    expect(calls).toHaveLength(0);
  });

  it('角色是管理員但後端回 403（角色剛被改）：清單區顯示沒有權限，不是「暫時無法」', async () => {
    stubBackend(ADMIN, 403);
    renderApp('/admin');
    expect(await screen.findByText('這個頁面只有管理員能用。')).toBeTruthy();
  });
});

describe('清單', () => {
  it('列出使用者：核可狀態、額度（null 不寫成 0）、停用', async () => {
    stubBackend(ADMIN);
    renderApp('/admin');
    const boss = await rowOf('boss');
    expect(boss.textContent).toContain('（你）');
    expect(boss.textContent).toContain('剩餘 US$2.5000');
    const newbie = await rowOf('newbie');
    expect(newbie.getAttribute('data-ai')).toBe('not-approved');
    expect(newbie.textContent).toContain('AI 未核可');
    const gone = await rowOf('gone');
    expect(gone.getAttribute('data-status')).toBe('disabled');
    expect(gone.textContent).toContain('已停用');
    expect(within(gone).getByRole('button', {name: '啟用：gone'})).toBeTruthy();
  });

  it('搜尋只留下符合的名稱', async () => {
    stubBackend(ADMIN);
    renderApp('/admin');
    await rowOf('boss');
    fireEvent.change(screen.getByRole('textbox', {name: '搜尋使用者名稱'}), {target: {value: 'NEW'}});
    await waitFor(() => expect(screen.getAllByTestId(TID.adminRow)).toHaveLength(1));
    expect(screen.getByTestId(TID.adminRow).getAttribute('data-username')).toBe('newbie');
  });

  it('不能停用自己：自己那列的停用鈕是停用狀態', async () => {
    stubBackend(ADMIN);
    renderApp('/admin');
    const boss = await rowOf('boss');
    expect(within(boss).getByRole('button', {name: '停用：boss'}).getAttribute('aria-disabled')).toBe('true');
  });

  it('閘門轉址（驗證過期）：寫明重新整理，不是「連不上」', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/auth/session')) return new Response(JSON.stringify({user: ADMIN}), {status: 200});
        if (url.includes('/me/ai-quota')) return new Response(JSON.stringify({allowed: true, status: 'allowed', balanceUsd: null}), {status: 200});
        return opaqueRedirect();
      }),
    );
    renderApp('/admin');
    expect(await screen.findByText('登入驗證已過期，請重新整理頁面後再試。')).toBeTruthy();
  });
});

describe('操作', () => {
  it('核可 AI：預設 1，送出 POST /ai-approval 與 {grantUsd}，成功後重新讀清單', async () => {
    const calls = stubBackend(ADMIN);
    renderApp('/admin');
    const newbie = await rowOf('newbie');
    fireEvent.click(within(newbie).getByRole('button', {name: '核可 AI：newbie'}));
    const dialog = await screen.findByRole('dialog');
    expect((within(dialog).getByRole('textbox', {name: /發放金額/}) as HTMLInputElement).value).toBe('1');
    fireEvent.click(within(dialog).getByRole('button', {name: '核可並發放'}));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/ai-approval'))).toBe(true));
    const post = calls.find((c) => c.method === 'POST')!;
    expect(post.url).toContain('/admin/users/b0000000-0000-4000-8000-000000000002/ai-approval');
    expect(post.body).toEqual({grantUsd: '1'});
    // 成功後重新讀清單：POST 之後又有一次 GET
    await waitFor(() => expect(calls.filter((c) => c.method === 'GET').length).toBe(2));
  });

  it('核可金額不合法（0、負數、過多小數）：送出鈕停用、不呼叫 API', async () => {
    const calls = stubBackend(ADMIN);
    renderApp('/admin');
    fireEvent.click(within(await rowOf('newbie')).getByRole('button', {name: '核可 AI：newbie'}));
    const dialog = await screen.findByRole('dialog');
    const input = within(dialog).getByRole('textbox', {name: /發放金額/});
    for (const bad of ['0', '-1', '1.12345678901', '100001', 'abc']) {
      fireEvent.change(input, {target: {value: bad}});
      expect(within(dialog).getByRole('button', {name: '核可並發放'}).getAttribute('aria-disabled')).toBe('true');
    }
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0);
  });

  it('停用要先確認：按「停用」只開確認視窗，確認後才送 POST /disable', async () => {
    const calls = stubBackend(ADMIN);
    renderApp('/admin');
    fireEvent.click(within(await rowOf('newbie')).getByRole('button', {name: '停用：newbie'}));
    const dialog = await screen.findByRole('dialog');
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('button', {name: '停用「newbie」'}));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/disable'))).toBe(true));
  });

  it('撤銷核可要先確認，確認後送 DELETE /ai-approval', async () => {
    const calls = stubBackend(ADMIN);
    renderApp('/admin');
    fireEvent.click(within(await rowOf('boss')).getByRole('button', {name: '撤銷核可：boss'}));
    const dialog = await screen.findByRole('dialog');
    expect(calls.filter((c) => c.method === 'DELETE')).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('button', {name: '撤銷「boss」'}));
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.url.endsWith('/ai-approval'))).toBe(true));
  });

  it('重設密碼：兩次不一致或太短時擋下；一致且夠長才送 {newPassword}', async () => {
    const calls = stubBackend(ADMIN);
    renderApp('/admin');
    fireEvent.click(within(await rowOf('newbie')).getByRole('button', {name: '重設密碼：newbie'}));
    const dialog = await screen.findByRole('dialog');
    const submit = within(dialog).getByRole('button', {name: '重設密碼'});
    const pw1 = within(dialog).getByLabelText('新密碼');
    const pw2 = within(dialog).getByLabelText('再輸入一次新密碼');

    fireEvent.change(pw1, {target: {value: 'short'}});
    fireEvent.change(pw2, {target: {value: 'short'}});
    expect(submit.getAttribute('aria-disabled')).toBe('true');

    fireEvent.change(pw1, {target: {value: 'long-enough-pass'}});
    fireEvent.change(pw2, {target: {value: 'long-enough-pasS'}});
    expect(submit.getAttribute('aria-disabled')).toBe('true');
    expect(within(dialog).getByText('兩次輸入的密碼不一致')).toBeTruthy();
    fireEvent.click(submit);
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0);

    fireEvent.change(pw2, {target: {value: 'long-enough-pass'}});
    await waitFor(() => expect(submit.getAttribute('aria-disabled')).not.toBe('true'));
    fireEvent.click(submit);
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/password'))).toBe(true));
    expect(calls.find((c) => c.url.endsWith('/password'))!.body).toEqual({newPassword: 'long-enough-pass'});
  });
});
