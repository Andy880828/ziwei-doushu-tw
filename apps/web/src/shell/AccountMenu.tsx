// 已登入的帳號選單。獨立成檔是為了讓 AccountEntry 用 React.lazy 延遲載入：
// Astryx 的 DropdownMenu 約 24 KB gzip，匿名訪客不該為它付入口 chunk 的體積。
import {useState} from 'react';
import {DropdownMenu} from '@astryxdesign/core/DropdownMenu';
import {Text} from '@astryxdesign/core/Text';
import {logout, quotaText} from '../api/account';
import {useAuth} from '../account/auth';
import type {AccountUser} from '../api/account';
import {useRouter} from '../router';
import {TID} from '../testids';

export default function AccountMenu({user}: {user: AccountUser}) {
  const {quota, signedOut} = useAuth();
  const {navigate} = useRouter();
  const [logoutError, setLogoutError] = useState<string | null>(null);

  const doLogout = async () => {
    const out = await logout();
    if (out.kind === 'response' || (out.kind === 'rejected' && out.status === 401)) return signedOut();
    setLogoutError('登出失敗，請到「我的帳號」再試一次。');
  };

  return (
    <DropdownMenu
      placement="below"
      alignment="end"
      presentation="popover"
      menuWidth="16rem"
      onOpenChange={(open) => open && setLogoutError(null)}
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
        {label: '我的帳號', onClick: () => navigate('/account')},
        {label: '登出', hasCloseOnSelect: false, onClick: () => void doLogout()},
      ]}
    />
  );
}
