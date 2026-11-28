import {Component, Suspense, lazy, useEffect, useMemo, useRef, useState} from 'react';
import type {ComponentType, ErrorInfo, ReactNode} from 'react';
import {Button} from '@astryxdesign/core/Button';
import {Heading} from '@astryxdesign/core/Heading';
import {Link} from '@astryxdesign/core/Link';
import {Text} from '@astryxdesign/core/Text';
import type {ColorMode} from './color-mode';
import {matchRoute, useRouter} from './router';
import type {RouteId} from './router';
import {FxLayer} from './fx/FxLayer';
import {canInkTransition, inkTransition} from './fx/transition';
import {SITE_NAME, ShellBar} from './shell/ShellBar';

/**
 * 各畫面各自切成一個 chunk（動態 import），首頁只下載排盤畫面需要的程式；
 * 第一個畫面畫完後，趁瀏覽器閒置時預先下載其他畫面，換頁時不必等網路。
 * P4-5 量測：不切時主 JS gzip 403 KB，大頭是 Astryx（248 KB）、react-dom（63 KB）、zod（27 KB）。
 */
/** 已經下載完的畫面元件（換頁過場要在快照前就能同步畫出新畫面，不能讓 lazy 先 suspend 成空白） */
const LOADED: Partial<Record<RouteId, ComponentType>> = {};
const loaded =
  (id: RouteId, load: () => Promise<ComponentType>) =>
  (): Promise<{default: ComponentType}> =>
    load().then((c) => {
      LOADED[id] = c;
      return {default: c};
    });
const SCREEN_LOADERS: Record<RouteId, () => Promise<{default: ComponentType}>> = {
  input: loaded('input', () => import('./screens/ChartInputScreen').then((m) => m.ChartInputScreen)),
  chart: loaded('chart', () => import('./screens/ChartViewScreen').then((m) => m.ChartViewScreen)),
  account: loaded('account', () => import('./screens/AccountScreen').then((m) => m.AccountScreen)),
  about: loaded('about', () => import('./screens/AboutScreen').then((m) => m.AboutScreen)),
  admin: loaded('admin', () => import('./screens/AdminScreen').then((m) => m.AdminScreen)),
};
/** 不預先下載的畫面：管理頁只有管理員會用，其他人閒置時不必付這個流量 */
const NO_PREFETCH: ReadonlySet<RouteId> = new Set<RouteId>(['admin']);
const SCREENS: Record<RouteId, ComponentType> = {
  input: lazy(SCREEN_LOADERS.input),
  chart: lazy(SCREEN_LOADERS.chart),
  account: lazy(SCREEN_LOADERS.account),
  about: lazy(SCREEN_LOADERS.about),
  admin: lazy(SCREEN_LOADERS.admin),
};
/** 下載完的直接用元件本身，否則用 lazy 版（第一次載入或還沒預先下載完時） */
const screenFor = (id: RouteId | undefined): ComponentType | null => (id === undefined ? null : (LOADED[id] ?? SCREENS[id]));

interface ShownScreen {
  id: RouteId | undefined;
  Screen: ComponentType | null;
}

/** 閒置時預先下載所有畫面；下載失敗不處理，真的換到那一頁時由 ScreenBoundary 顯示錯誤 */
function prefetchScreens(): () => void {
  const run = () => {
    for (const [id, load] of Object.entries(SCREEN_LOADERS)) if (!NO_PREFETCH.has(id as RouteId)) void load().catch(() => undefined);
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

  useEffect(() => prefetchScreens(), []);

  // 換頁的墨色過場（P7-W10，src/fx/transition.ts）：主要內容區畫的是 shown，比網址慢一步——
  // 網址先變、舊畫面留著讓瀏覽器拍快照，再在過場裡同步換成新畫面。不支援過場、減少動態效果時直接換。
  // 新畫面的程式還沒下載完就先等下載（下載失敗也直接換，讓 ScreenBoundary 顯示錯誤），不拍一張空白的新畫面。
  const [shown, setShown] = useState<ShownScreen>(() => ({id: route?.id, Screen: screenFor(route?.id)}));
  const shownId = useRef(shown.id);
  shownId.current = shown.id;
  useEffect(() => {
    const next = route?.id;
    if (next === shownId.current) return;
    let cancelled = false;
    const show = () => {
      if (!cancelled) setShown({id: next, Screen: screenFor(next)});
    };
    if (!canInkTransition()) show();
    else if (next === undefined || LOADED[next]) inkTransition('page', show);
    else SCREEN_LOADERS[next]().then(() => !cancelled && inkTransition('page', show), show);
    return () => {
      cancelled = true;
    };
  }, [route?.id]);
  const {Screen} = shown;

  // 亮暗切換也走墨色過場：新配色從按下的地方化開
  const inkColorMode = useMemo<ColorMode>(() => ({...colorMode, toggle: () => inkTransition('theme', colorMode.toggle)}), [colorMode]);

  // 站內換頁後把焦點放到主要內容的開頭：鍵盤使用者下一個 Tab 從新畫面開始，報讀器也知道畫面換了。
  // 第一次載入不搬焦點（交給瀏覽器的預設：從頁首開始，第一個停駐點是「跳到主要內容」）。
  const mainRef = useRef<HTMLElement>(null);
  const lastRoute = useRef(shown.id);
  useEffect(() => {
    if (lastRoute.current === shown.id) return;
    lastRoute.current = shown.id;
    mainRef.current?.focus({preventScroll: true});
  }, [shown.id]);

  return (
    <div className="site">
      {/* 紙紋、花青暈開、乾筆（src/fx）：能力閘門成立才在閒置時載入，不成立時整層不下載 */}
      <FxLayer />
      <a className="skip-link" href="#main">跳到主要內容</a>
      <ShellBar currentId={route?.id} colorMode={inkColorMode} />
      <main id="main" className="site-main" ref={mainRef} tabIndex={-1}>
        <ScreenBoundary key={shown.id ?? 'not-found'}>
          {/* 下載畫面程式的短暫空檔不畫骨架（DESIGN.md：不畫看起來像載入中的假內容） */}
          <Suspense fallback={null}>{Screen ? <Screen /> : <NotFound />}</Suspense>
        </ScreenBoundary>
      </main>
    </div>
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
