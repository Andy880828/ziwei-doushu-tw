// 帳號入口：狀態來自 AuthProvider（開站問一次 GET /auth/session）。
//   loading      佔位（不閃「登入」再變成使用者名稱）
//   anonymous    「登入」連結 → /account（不載入選單程式）
//   signed-in    使用者名稱選單（AccountMenu，延遲載入；chunk 到之前先畫同名按鈕，版面與名稱都不變）。
//                確定已登入就先開始下載 chunk；chunk 到之前被點過，就在載入後直接打開選單——不吞掉那一下點擊
//                （P7 最終 e2e 實測：佔位鈕點了沒反應）。
//   unavailable  查不到不等於沒登入：寫「帳號」連到 /account（那裡有說明與重試），不寫「登入」
import {Suspense, lazy, useEffect, useState} from 'react';
import {Link} from '@astryxdesign/core/Link';
import {useAuth} from '../account/auth';
import {TID} from '../testids';

const loadAccountMenu = () => import('./AccountMenu');
const AccountMenu = lazy(loadAccountMenu);

export function AccountEntry() {
  const {auth} = useAuth();
  const [openOnLoad, setOpenOnLoad] = useState(false);
  const signedIn = auth.kind === 'signed-in';
  useEffect(() => {
    if (signedIn) void loadAccountMenu();
  }, [signedIn]);

  if (auth.kind === 'loading') return <span className="shell-account-slot" data-testid={TID.accountEntry} data-state="loading" aria-hidden="true" />;
  if (auth.kind === 'anonymous' || auth.kind === 'unavailable') {
    return (
      <Link href="/account" color="inherit" className="shell-end-link" data-testid={TID.accountEntry} data-state={auth.kind}>
        {auth.kind === 'anonymous' ? '登入' : '帳號'}
      </Link>
    );
  }

  return (
    <Suspense
      fallback={
        <button type="button" className="shell-who" data-testid={TID.accountEntry} data-state="signed-in" aria-haspopup="menu" aria-expanded={openOnLoad} onClick={() => setOpenOnLoad(true)}>
          <i className="shell-dot" aria-hidden="true" />
          <span className="shell-who-name">{auth.user.username}</span>
        </button>
      }
    >
      <AccountMenu user={auth.user} initialOpen={openOnLoad} />
    </Suspense>
  );
}
