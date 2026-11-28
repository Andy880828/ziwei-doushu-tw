// 已登入的帳號選單。獨立成檔是為了讓 AccountEntry 用 React.lazy 延遲載入：
// Astryx 的 DropdownMenu 約 24 KB gzip，匿名訪客不該為它付入口 chunk 的體積。
import {useEffect, useRef, useState} from 'react';
import {DropdownMenu} from '@astryxdesign/core/DropdownMenu';
import {Text} from '@astryxdesign/core/Text';
import {logout, quotaText} from '../api/account';
import {useAuth} from '../account/auth';
import type {AccountUser} from '../api/account';
import {useRouter} from '../router';
import {outcomeText} from '../screens/form-helpers';
import {TID} from '../testids';

interface AccountMenuProps {
  user: AccountUser;
  /** chunk 到之前使用者已經點過佔位鈕：掛上時直接打開 */
  initialOpen?: boolean;
}

export default function AccountMenu({user, initialOpen = false}: AccountMenuProps) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLSpanElement>(null);
  // 佔位鈕被點過：先把焦點移到真正的觸發鈕再打開。被點的佔位鈕已經換掉了，不先移焦點的話，
  // 關選單時沒有對象可以還焦點（實測 Esc 後焦點掉到 body）。
  useEffect(() => {
    if (!initialOpen) return;
    wrapRef.current?.querySelector('button')?.focus();
    setOpen(true);
    // 只在掛上時看一次（initialOpen 是掛上當下的值）
  }, []);
  const {quota, signedOut} = useAuth();
  const {navigate} = useRouter();
  const [logoutError, setLogoutError] = useState<string | null>(null);

  const doLogout = async () => {
    const out = await logout();
    if (out.kind === 'response' || (out.kind === 'rejected' && out.status === 401)) return signedOut();
    setLogoutError(`登出失敗：${outcomeText(out)}`);
  };

  return (
    <span ref={wrapRef} className="shell-account-wrap">
    <DropdownMenu
      placement="below"
      alignment="end"
      presentation="popover"
      menuWidth="16rem"
      isMenuOpen={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setLogoutError(null);
      }}
      renderTrigger={(props) => (
        <button type="button" className="shell-who" data-testid={TID.accountEntry} data-state="signed-in" {...props}>
          <i className="shell-dot" aria-hidden="true" />
          <span className="shell-who-name">{user.username}</span>
        </button>
      )}
      header={
        <div className="shell-menu-head">
          <Text size="sm" color="secondary" display="block">
            {quotaText(quota)}
          </Text>
          {logoutError && (
            <Text size="sm" display="block" role="alert">
              {logoutError}
            </Text>
          )}
        </div>
      }
      items={[
        {label: '我的命盤', onClick: () => navigate('/account')},
        // 入口只給管理員看；真正的權限在後端（403），不靠這個判斷
        ...(user.role === 'admin' ? [{label: '管理', onClick: () => navigate('/admin')}] : []),
        {label: '登出', hasCloseOnSelect: false, onClick: () => void doLogout()},
      ]}
    />
    </span>
  );
}
