// 前端路由：三個主要畫面只需要 pathname 對應，不引入路由套件。
// 路由表是唯一決定點：導覽列、標題、比對都從 ROUTES 取。
import {createContext, useCallback, useContext, useEffect, useMemo, useState} from 'react';
import type {AnchorHTMLAttributes, MouseEvent, ReactNode, Ref} from 'react';

export const ROUTES = [
  {id: 'input', path: '/', navLabel: '排盤', title: '排盤'},
  {id: 'chart', path: '/chart', navLabel: '命盤與解讀', title: '命盤與解讀'},
  {id: 'account', path: '/account', navLabel: '帳號與命盤', title: '帳號與命盤'},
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
  navigate: (to: string) => void;
}

const RouterContext = createContext<RouterValue | null>(null);

export function RouterProvider({children}: {children: ReactNode}) {
  const [pathname, setPathname] = useState(() => window.location.pathname);

  useEffect(() => {
    const onPop = () => setPathname(window.location.pathname);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigate = useCallback((to: string) => {
    if (to === window.location.pathname) return;
    window.history.pushState(null, '', to);
    setPathname(to);
    window.scrollTo(0, 0);
  }, []);

  const value = useMemo(() => ({pathname, navigate}), [pathname, navigate]);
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
