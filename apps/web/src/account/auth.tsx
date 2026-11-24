// 登入狀態與 AI 額度：全站共用一份。session 在 httpOnly cookie 裡，前端讀不到，所以開站時問一次 GET /auth/session
// （沒登入回 200 {user: null}；不問 GET /me，因為它對匿名訪客回 401，會在 console 留下錯誤）。
//
// 狀態分四種，不把「查不到」當成「沒登入」：
//   loading      還在問
//   anonymous    沒登入（user 是 null；舊版 api 的 401 也算）
//   signed-in    有使用者
//   unavailable  伺服器錯誤或連不上：不知道有沒有登入，畫面寫「暫時查不到」並可重試
import {createContext, useCallback, useContext, useEffect, useMemo, useState} from 'react';
import type {ReactNode} from 'react';
import {fetchQuota, fetchSession} from '../api/account';
import type {AccountUser, AiQuota} from '../api/account';

export type AuthStatus = {kind: 'loading'} | {kind: 'anonymous'} | {kind: 'signed-in'; user: AccountUser} | {kind: 'unavailable'};
/** 額度：查到了、還沒查、查不到（不是 0） */
export type QuotaState = {kind: 'known'; quota: AiQuota} | {kind: 'unknown'} | {kind: 'unavailable'};

interface AuthValue {
  auth: AuthStatus;
  quota: QuotaState;
  /** 登入或註冊成功後呼叫 */
  signedIn: (user: AccountUser) => void;
  /** 登出或刪除帳號後呼叫（cookie 已由後端清掉） */
  signedOut: () => void;
  refresh: () => void;
  refreshQuota: () => void;
}

const Ctx = createContext<AuthValue | null>(null);

export function AuthProvider({children}: {children: ReactNode}) {
  const [auth, setAuth] = useState<AuthStatus>({kind: 'loading'});
  const [quota, setQuota] = useState<QuotaState>({kind: 'unknown'});

  const refreshQuota = useCallback(() => {
    void fetchQuota().then((out) => {
      if (out.kind === 'response') setQuota({kind: 'known', quota: out.response});
      else if (out.kind === 'rejected' && out.status === 401) setAuth({kind: 'anonymous'});
      else setQuota({kind: 'unavailable'});
    });
  }, []);

  const refresh = useCallback(() => {
    setAuth({kind: 'loading'});
    void fetchSession().then((out) => {
      if (out.kind === 'response') {
        const user = out.response;
        if (user === null) return setAuth({kind: 'anonymous'});
        setAuth({kind: 'signed-in', user});
        refreshQuota();
      } else if (out.kind === 'rejected' && out.status === 401) setAuth({kind: 'anonymous'});
      else setAuth({kind: 'unavailable'});
    });
  }, [refreshQuota]);

  useEffect(refresh, [refresh]);

  const signedIn = useCallback(
    (user: AccountUser) => {
      setAuth({kind: 'signed-in', user});
      refreshQuota();
    },
    [refreshQuota],
  );
  const signedOut = useCallback(() => {
    setAuth({kind: 'anonymous'});
    setQuota({kind: 'unknown'});
  }, []);

  const value = useMemo(() => ({auth, quota, signedIn, signedOut, refresh, refreshQuota}), [auth, quota, signedIn, signedOut, refresh, refreshQuota]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth 必須在 AuthProvider 內使用');
  return v;
}
