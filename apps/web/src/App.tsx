import {useEffect} from 'react';
import {Button} from '@astryxdesign/core/Button';
import {Heading} from '@astryxdesign/core/Heading';
import {Link} from '@astryxdesign/core/Link';
import {Text} from '@astryxdesign/core/Text';
import type {ColorMode} from './color-mode';
import {ROUTES, matchRoute, useRouter} from './router';
import type {RouteId} from './router';
import {SiteFooter} from './shell/SiteFooter';
import {ChartInputScreen} from './screens/ChartInputScreen';
import {ChartViewScreen} from './screens/ChartViewScreen';
import {AccountScreen} from './screens/AccountScreen';

const SITE_NAME = '紫微斗數台灣版';

const SCREENS: Record<RouteId, () => React.JSX.Element> = {
  input: ChartInputScreen,
  chart: ChartViewScreen,
  account: AccountScreen,
};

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

  return (
    <div className="site">
      <a className="skip-link" href="#main">跳到主要內容</a>
      <header className="shell-bar">
        <div className="shell-bar-inner">
          <Link href="/" color="inherit" className="shell-brand">
            <span className="shell-brand-mark" aria-hidden="true" />
            <span>{SITE_NAME}</span>
          </Link>
          <nav className="shell-nav" aria-label="主要導覽">
            {ROUTES.map((r) => (
              <Link
                key={r.id}
                href={r.path}
                color="inherit"
                className="shell-nav-item"
                aria-current={route?.id === r.id ? 'page' : undefined}
              >
                {r.navLabel}
              </Link>
            ))}
          </nav>
          <Button
            className="shell-mode"
            variant="ghost"
            size="sm"
            label={colorMode.resolved === 'dark' ? '改用亮色' : '改用暗色'}
            onClick={colorMode.toggle}
          />
        </div>
      </header>
      <main id="main" className="site-main">
        {Screen ? <Screen /> : <NotFound />}
      </main>
      <SiteFooter />
    </div>
  );
}

function NotFound() {
  return (
    <div className="page page-narrow">
      <Heading level={1}>找不到這個頁面</Heading>
      <Text color="secondary">網址可能打錯了，或這個頁面已經移除。</Text>
      <p>
        <Link href="/">回到排盤</Link>
      </p>
    </div>
  );
}
