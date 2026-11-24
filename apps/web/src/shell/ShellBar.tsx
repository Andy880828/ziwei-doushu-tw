// 頁首：LOGO ＋ 主導覽（左）；「關於」、主題圖示、帳號入口（右）。窄螢幕時主導覽掉到第二列橫捲（shell.css）。
// 導覽項目一律從 ROUTES 取（router.tsx 是唯一決定點）。
import {Link} from '@astryxdesign/core/Link';
import type {ColorMode} from '../color-mode';
import {ROUTES} from '../router';
import type {Route, RouteId} from '../router';
import {AccountEntry} from './AccountEntry';
import {Logo} from './Logo';
import {ThemeToggle} from './ThemeToggle';

export const SITE_NAME = '紫微斗數台灣版';

export function ShellBar({currentId, colorMode}: {currentId: RouteId | undefined; colorMode: ColorMode}) {
  return (
    <header className="shell-bar">
      <div className="shell-bar-inner">
        <Link href="/" color="inherit" className="shell-brand" aria-label={SITE_NAME}>
          <Logo />
        </Link>
        <nav className="shell-nav" aria-label="主要導覽">
          {ROUTES.filter((r) => r.nav === 'main').map((r) => (
            <NavItem key={r.id} route={r} current={currentId === r.id} />
          ))}
        </nav>
        <div className="shell-end">
          {ROUTES.filter((r) => r.nav === 'end').map((r) => (
            <NavItem key={r.id} route={r} current={currentId === r.id} end />
          ))}
          <ThemeToggle colorMode={colorMode} />
          <AccountEntry />
        </div>
      </div>
    </header>
  );
}

function NavItem({route, current, end}: {route: Route; current: boolean; end?: boolean}) {
  return (
    <Link href={route.path} color="inherit" className={end ? 'shell-end-link' : 'shell-nav-item'} aria-current={current ? 'page' : undefined}>
      {route.navLabel}
    </Link>
  );
}
