import {Component, Suspense, lazy, useEffect, useRef} from 'react';
import type {ComponentType, ErrorInfo, ReactNode} from 'react';
import {Button} from '@astryxdesign/core/Button';
import {Heading} from '@astryxdesign/core/Heading';
import {Link} from '@astryxdesign/core/Link';
import {Text} from '@astryxdesign/core/Text';
import type {ColorMode} from './color-mode';
import {ROUTES, matchRoute, useRouter} from './router';
import type {Route, RouteId} from './router';
import {FxLayer} from './fx/FxLayer';

const SITE_NAME = '紫微斗數台灣版';

/**
 * 各畫面各自切成一個 chunk（動態 import），首頁只下載排盤畫面需要的程式；
 * 第一個畫面畫完後，趁瀏覽器閒置時預先下載其他畫面，換頁時不必等網路。
 * P4-5 量測：不切時主 JS gzip 403 KB，大頭是 Astryx（248 KB）、react-dom（63 KB）、zod（27 KB）。
 */
const SCREEN_LOADERS: Record<RouteId, () => Promise<{default: ComponentType}>> = {
  input: () => import('./screens/ChartInputScreen').then((m) => ({default: m.ChartInputScreen})),
  chart: () => import('./screens/ChartViewScreen').then((m) => ({default: m.ChartViewScreen})),
  account: () => import('./screens/AccountScreen').then((m) => ({default: m.AccountScreen})),
  about: () => import('./screens/AboutScreen').then((m) => ({default: m.AboutScreen})),
};
const SCREENS: Record<RouteId, ComponentType> = {
  input: lazy(SCREEN_LOADERS.input),
  chart: lazy(SCREEN_LOADERS.chart),
  account: lazy(SCREEN_LOADERS.account),
  about: lazy(SCREEN_LOADERS.about),
};

/** 閒置時預先下載所有畫面；下載失敗不處理，真的換到那一頁時由 ScreenBoundary 顯示錯誤 */
function prefetchScreens(): () => void {
  const run = () => {
    for (const load of Object.values(SCREEN_LOADERS)) void load().catch(() => undefined);
  };
  if (typeof window.requestIdleCallback === 'function') {
    const id = window.requestIdleCallback(run);
    return () => window.cancelIdleCallback(id);
  }
  const id = window.setTimeout(run, 1000);
  return () => window.clearTimeout(id);
}

/**
 * 畫面的程式下載失敗（離線、部署後舊的 chunk 已不存在）時，顯示原因與重新整理的按鈕，
 * 不讓整個網站變成空白。原始錯誤寫進 console。
 */
class ScreenBoundary extends Component<{children: ReactNode}, {failed: boolean}> {
  override state = {failed: false};
  static getDerivedStateFromError() {
    return {failed: true};
  }
  override componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error('畫面載入失敗（動態 import 的 chunk 下載或執行失敗）', error, info.componentStack);
  }
  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="page page-narrow">
        <Heading level={1}>這個畫面載入失敗</Heading>
        <Text color="secondary">網路中斷或網站剛更新過，請重新整理。</Text>
        <p>
          <Button label="重新整理" variant="primary" onClick={() => window.location.reload()} />
        </p>
      </div>
    );
  }
}

interface AppProps {
  colorMode: ColorMode;
}

export function App({colorMode}: AppProps) {
  const {pathname} = useRouter();
  const route = matchRoute(pathname);

  useEffect(() => {
    document.title = route ? `${route.title}｜${SITE_NAME}` : `找不到頁面｜${SITE_NAME}`;
  }, [route]);

  // <html> 在 Astryx 的 Theme 之外：捲動列與表單原生元件的配色要跟著切
  useEffect(() => {
    document.documentElement.style.colorScheme = colorMode.resolved;
  }, [colorMode.resolved]);

  const Screen = route ? SCREENS[route.id] : null;

  useEffect(() => prefetchScreens(), []);

  // 站內換頁後把焦點放到主要內容的開頭：鍵盤使用者下一個 Tab 從新畫面開始，報讀器也知道畫面換了。
  // 第一次載入不搬焦點（交給瀏覽器的預設：從頁首開始，第一個停駐點是「跳到主要內容」）。
  const mainRef = useRef<HTMLElement>(null);
  const lastRoute = useRef(route?.id);
  useEffect(() => {
    if (lastRoute.current === route?.id) return;
    lastRoute.current = route?.id;
    mainRef.current?.focus({preventScroll: true});
  }, [route?.id]);

  return (
    <div className="site">
      {/* 紙紋、花青暈開、乾筆（src/fx）：能力閘門成立才在閒置時載入，不成立時整層不下載 */}
      <FxLayer />
      <a className="skip-link" href="#main">跳到主要內容</a>
      <header className="shell-bar">
        <div className="shell-bar-inner">
          <Link href="/" color="inherit" className="shell-brand">
            {SITE_NAME}
          </Link>
          <nav className="shell-nav" aria-label="主要導覽">
            {ROUTES.filter((r) => r.nav === 'main').map((r) => (
              <NavItem key={r.id} route={r} current={route?.id === r.id} />
            ))}
          </nav>
          <nav className="shell-end" aria-label="站務">
            {ROUTES.filter((r) => r.nav === 'end').map((r) => (
              <NavItem key={r.id} route={r} current={route?.id === r.id} />
            ))}
            <Button
              className="shell-mode"
              variant="ghost"
              size="sm"
              label={colorMode.resolved === 'dark' ? '改用亮色' : '改用暗色'}
              onClick={colorMode.toggle}
            />
          </nav>
        </div>
      </header>
      <main id="main" className="site-main" ref={mainRef} tabIndex={-1}>
        <ScreenBoundary key={route?.id ?? 'not-found'}>
          {/* 下載畫面程式的短暫空檔不畫骨架（DESIGN.md：不畫看起來像載入中的假內容） */}
          <Suspense fallback={null}>{Screen ? <Screen /> : <NotFound />}</Suspense>
        </ScreenBoundary>
      </main>
    </div>
  );
}

function NavItem({route, current}: {route: Route; current: boolean}) {
  return (
    <Link href={route.path} color="inherit" className="shell-nav-item" aria-current={current ? 'page' : undefined}>
      {route.navLabel}
    </Link>
  );
}

function NotFound() {
  return (
    <div className="page page-narrow">
      <Heading level={1}>找不到這個頁面</Heading>
      <p>
        <Link href="/">回到排盤</Link>
      </p>
    </div>
  );
}
