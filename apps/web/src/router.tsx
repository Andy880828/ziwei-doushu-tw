// 前端路由：三個主要畫面只需要 pathname 對應，不引入路由套件。
// 路由表是唯一決定點：導覽列（nav：main 在左、end 在右端）、標題、比對都從 ROUTES 取。
import {createContext, useCallback, useContext, useEffect, useMemo, useState} from 'react';
import type {AnchorHTMLAttributes, MouseEvent, ReactNode, Ref} from 'react';

export const ROUTES = [
  {id: 'input', path: '/', navLabel: '排盤', title: '排盤', nav: 'main'},
  {id: 'chart', path: '/chart', navLabel: '命盤', title: '命盤與解讀', nav: 'main'},
  {id: 'account', path: '/account', navLabel: '我的命盤', title: '帳號與命盤', nav: 'main'},
  {id: 'about', path: '/about', navLabel: '關於', title: '關於', nav: 'end'},
  // 不進導覽列：只有管理員在帳號選單看得到入口（shell/AccountMenu.tsx）
  {id: 'admin', path: '/admin', navLabel: '管理', title: '管理', nav: 'menu'},
] as const;

export type RouteId = (typeof ROUTES)[number]['id'];
export type Route = (typeof ROUTES)[number];

/** 找不到對應的路徑回傳 undefined（顯示「找不到頁面」），不默默導回首頁。 */
export function matchRoute(pathname: string): Route | undefined {
  const normalized = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  return ROUTES.find((r) => r.path === normalized);
}

interface RouterValue {
  pathname: string;
  /** 網址的查詢字串（含開頭的 ?，沒有時是空字串）。命盤頁用 ?id= 指定保存的命盤 */
  search: string;
  navigate: (to: string) => void;
  /** 換掉目前這一筆歷史紀錄的網址（不新增上一頁）；例如保存命盤後把 id 補進網址 */
  replace: (to: string) => void;
}

const RouterContext = createContext<RouterValue | null>(null);

const currentLocation = () => ({pathname: window.location.pathname, search: window.location.search});

export function RouterProvider({children}: {children: ReactNode}) {
  const [loc, setLoc] = useState(currentLocation);

  useEffect(() => {
    const onPop = () => setLoc(currentLocation());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigate = useCallback((to: string) => {
    if (to === window.location.pathname + window.location.search) return;
    window.history.pushState(null, '', to);
    setLoc(currentLocation());
    window.scrollTo(0, 0);
  }, []);

  const replace = useCallback((to: string) => {
    window.history.replaceState(null, '', to);
    setLoc(currentLocation());
  }, []);

  const value = useMemo(() => ({pathname: loc.pathname, search: loc.search, navigate, replace}), [loc, navigate, replace]);
  return <RouterContext.Provider value={value}>{children}</RouterContext.Provider>;
}

export function useRouter(): RouterValue {
  const ctx = useContext(RouterContext);
  if (!ctx) throw new Error('useRouter 必須在 RouterProvider 內使用');
  return ctx;
}

type RouterLinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & {ref?: Ref<HTMLAnchorElement>};

/**
 * 給 Astryx LinkProvider 用的連結元件：站內路徑改用 pushState，
 * 外部網址、新分頁、修飾鍵點擊都交給瀏覽器原本的行為。
 */
export function RouterLink({href, onClick, target, ...rest}: RouterLinkProps) {
  const {navigate} = useRouter();
  const handleClick = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    if (e.defaultPrevented || !href) return;
    const isInternal = href.startsWith('/') && !href.startsWith('//');
    const isModified = e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0;
    if (!isInternal || isModified || (target && target !== '_self')) return;
    e.preventDefault();
    navigate(href);
  };
  return <a href={href} target={target} onClick={handleClick} {...rest} />;
}
