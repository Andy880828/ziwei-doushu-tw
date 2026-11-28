// 管理頁（/admin）：核可 AI 額度、停用／啟用、重設密碼。
// 權限在後端（controller 的 @AdminOnly，非管理員回 403）；這裡只是不把畫面給不該看的人，並把 403 說清楚。
import {useCallback, useEffect, useMemo, useState} from 'react';
import {Button} from '@astryxdesign/core/Button';
import {Dialog, DialogHeader} from '@astryxdesign/core/Dialog';
import {Heading} from '@astryxdesign/core/Heading';
import {Link} from '@astryxdesign/core/Link';
import {List, ListItem} from '@astryxdesign/core/List';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {useAuth} from '../account/auth';
import {GRANT_USD_HINT, PASSWORD_MAX_BYTES, PASSWORD_MIN_CHARS, approveAi, disableUser, enableUser, isValidGrantUsd, listUsers, resetPassword, revokeAi} from '../api/admin';
import type {AdminUser} from '../api/admin';
import type {ApiOutcome} from '../api/client';
import {TID} from '../testids';
import {errorStatus, outcomeText} from './form-helpers';

const NO_PERMISSION_TEXT = '這個頁面只有管理員能用。';

/** 管理 API 的失敗文案：先認得本頁特有的，其餘走共用分類 */
function adminOutcomeText(out: ApiOutcome<unknown>): string {
  if (out.kind === 'invalid') return out.fields[0]?.message ?? '輸入的格式不正確。';
  if (out.kind === 'rejected' && out.status === 403) return NO_PERMISSION_TEXT;
  if (out.kind === 'rejected' && out.code === 'cannot_disable_self') return '不能停用自己的帳號。';
  return outcomeText(out);
}

/** 剩餘額度：null 是「還沒發過額度」，不是 0 */
function balanceText(u: AdminUser): string {
  if (!u.aiApproved) return 'AI 未核可';
  return u.balanceUsd === null ? 'AI 已核可，尚未發放額度' : `AI 已核可，剩餘 US$${Number(u.balanceUsd).toFixed(4)}`;
}

type DialogKind = 'approve' | 'revoke' | 'disable' | 'password';

function UserRow({user, isSelf, onChanged}: {user: AdminUser; isSelf: boolean; onChanged: () => void}) {
  const [dialog, setDialog] = useState<DialogKind | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [grant, setGrant] = useState('1');
  const [pw1, setPw1] = useState('');
  const [pw2, setPw2] = useState('');

  const close = () => {
    setDialog(null);
    setError(null);
    setPw1('');
    setPw2('');
  };
  /** 成功就關對話框、留一句結果、重新讀清單；失敗把原因留在對話框裡 */
  const run = async (action: () => Promise<ApiOutcome<unknown>>, done: string) => {
    setError(null);
    const out = await action();
    if (out.kind === 'response') {
      close();
      setNotice(done);
      return onChanged();
    }
    setError(adminOutcomeText(out));
  };

  const disabled = user.status === 'disabled';
  const grantTrim = grant.trim();
  const grantInvalid = grantTrim.length > 0 && !isValidGrantUsd(grantTrim);
  const pwTooShort = [...pw1].length < PASSWORD_MIN_CHARS;
  const pwTooLong = new TextEncoder().encode(pw1).length > PASSWORD_MAX_BYTES;
  const pwMismatch = pw2.length > 0 && pw1 !== pw2;
  const pwProblem = pw1.length > 0 && pwTooShort ? `至少 ${PASSWORD_MIN_CHARS} 個字元` : pwTooLong ? `不可超過 ${PASSWORD_MAX_BYTES} bytes` : null;

  const feedback = error ? <p className="form-error" role="alert">{error}</p> : null;

  return (
    <ListItem
      data-testid={TID.adminRow}
      data-username={user.username}
      data-status={user.status}
      data-ai={user.aiApproved ? 'approved' : 'not-approved'}
      label={
        <span className="admin-row-main">
          <strong>{user.username}</strong>
          {isSelf && <Text type="supporting" color="secondary">（你）</Text>}
          <Text type="supporting" color="secondary">{user.role === 'admin' ? '管理員' : '一般使用者'}</Text>
          {disabled && <span className="admin-flag">已停用</span>}
          {user.status !== 'active' && !disabled && <span className="admin-flag">狀態不明（{user.status}）</span>}
        </span>
      }
      description={
        <div className="admin-row-body">
        <Text type="supporting" color="secondary" display="block">
          {balanceText(user)}　建立於 {user.createdAt.slice(0, 10)}（UTC）
          {notice && <span role="status">　{notice}</span>}
        </Text>
        <span className="admin-row-actions">
          <Button label={user.aiApproved ? '加發額度' : '核可 AI'} size="sm" variant="secondary" aria-label={`${user.aiApproved ? '加發額度' : '核可 AI'}：${user.username}`} onClick={() => setDialog('approve')} />
          {user.aiApproved && (
            <span className="danger-action">
              <Button label="撤銷核可" size="sm" variant="ghost" aria-label={`撤銷核可：${user.username}`} onClick={() => setDialog('revoke')} />
            </span>
          )}
          <Button label="重設密碼" size="sm" variant="ghost" aria-label={`重設密碼：${user.username}`} onClick={() => setDialog('password')} />
          {disabled ? (
            <Button label="啟用" size="sm" variant="ghost" aria-label={`啟用：${user.username}`} clickAction={() => run(() => enableUser(user.id), '已啟用。')} />
          ) : (
            <span className="danger-action">
              <Button
                label="停用"
                size="sm"
                variant="ghost"
                aria-label={`停用：${user.username}`}
                isDisabled={isSelf}
                {...(isSelf ? {tooltip: '不能停用自己的帳號'} : {})}
                onClick={() => setDialog('disable')}
              />
            </span>
          )}

          <Dialog isOpen={dialog === 'approve'} onOpenChange={(o) => !o && close()} purpose="form" width={420}>
            <DialogHeader title={`${user.aiApproved ? '加發額度' : '核可 AI'}：${user.username}`} onOpenChange={(o) => !o && close()} />
            <form
              className="dialog-body"
              onSubmit={(e) => {
                e.preventDefault();
                if (!grantInvalid && grantTrim.length > 0) void run(() => approveAi(user.id, grantTrim), `已發放 US$${grantTrim}。`);
              }}
            >
              <TextInput
                label="發放金額（US$）"
                value={grant}
                onChange={setGrant}
                inputMode="decimal"
                description={GRANT_USD_HINT}
                {...errorStatus(grantInvalid ? GRANT_USD_HINT : null)}
              />
              {feedback}
              <div className="dialog-actions">
                <Button label="取消" variant="ghost" onClick={close} />
                <Button label="核可並發放" variant="primary" isDisabled={grantTrim.length === 0 || grantInvalid} clickAction={() => run(() => approveAi(user.id, grantTrim), `已發放 US$${grantTrim}。`)} />
              </div>
            </form>
          </Dialog>

          <Dialog isOpen={dialog === 'revoke'} onOpenChange={(o) => !o && close()} purpose="form" width={420}>
            <DialogHeader title={`撤銷「${user.username}」的 AI 核可？`} onOpenChange={(o) => !o && close()} />
            <div className="dialog-body">
              <Text display="block">撤銷後他不能再用 AI 解讀；已發放的額度紀錄保留，再次核可時會接續使用。</Text>
              {feedback}
              <div className="dialog-actions">
                <Button label="取消" variant="ghost" onClick={close} />
                <Button label={`撤銷「${user.username}」`} variant="destructive" clickAction={() => run(() => revokeAi(user.id), '已撤銷核可。')} />
              </div>
            </div>
          </Dialog>

          <Dialog isOpen={dialog === 'disable'} onOpenChange={(o) => !o && close()} purpose="form" width={420}>
            <DialogHeader title={`停用「${user.username}」？`} onOpenChange={(o) => !o && close()} />
            <div className="dialog-body">
              <Text display="block">他所有裝置的登入會立刻失效，也不能再登入。資料保留，之後可以啟用。</Text>
              {feedback}
              <div className="dialog-actions">
                <Button label="取消" variant="ghost" onClick={close} />
                <Button label={`停用「${user.username}」`} variant="destructive" clickAction={() => run(() => disableUser(user.id), '已停用。')} />
              </div>
            </div>
          </Dialog>

          <Dialog isOpen={dialog === 'password'} onOpenChange={(o) => !o && close()} purpose="form" width={420}>
            <DialogHeader title={`重設「${user.username}」的密碼`} onOpenChange={(o) => !o && close()} />
            <form
              className="dialog-body"
              onSubmit={(e) => {
                e.preventDefault();
                if (!pwTooShort && !pwTooLong && pw1 === pw2) void run(() => resetPassword(user.id, pw1), '已重設密碼。');
              }}
            >
              <Text type="supporting" color="secondary" display="block">他所有裝置的登入會失效，要用新密碼重新登入。</Text>
              <TextInput label="新密碼" type="password" value={pw1} onChange={setPw1} autoComplete="new-password" description={`至少 ${PASSWORD_MIN_CHARS} 個字元`} {...errorStatus(pwProblem)} />
              <TextInput label="再輸入一次新密碼" type="password" value={pw2} onChange={setPw2} autoComplete="new-password" {...errorStatus(pwMismatch ? '兩次輸入的密碼不一致' : null)} />
              {feedback}
              <div className="dialog-actions">
                <Button label="取消" variant="ghost" onClick={close} />
                <Button
                  label="重設密碼"
                  variant="primary"
                  isDisabled={pwTooShort || pwTooLong || pw1 !== pw2}
                  clickAction={() => run(() => resetPassword(user.id, pw1), '已重設密碼。')}
                />
              </div>
            </form>
          </Dialog>
        </span>
        </div>
      }
    />
  );
}

type UserList = {kind: 'loading'} | {kind: 'ready'; users: AdminUser[]} | {kind: 'failed'; text: string};

function AdminUsers({self}: {self: string}) {
  const [list, setList] = useState<UserList>({kind: 'loading'});
  const [query, setQuery] = useState('');

  const reload = useCallback(() => {
    void listUsers().then((out) => setList(out.kind === 'response' ? {kind: 'ready', users: out.response} : {kind: 'failed', text: adminOutcomeText(out)}));
  }, []);
  useEffect(reload, [reload]);

  const shown = useMemo(() => {
    if (list.kind !== 'ready') return [];
    const q = query.trim().toLowerCase();
    return q === '' ? list.users : list.users.filter((u) => u.username.toLowerCase().includes(q));
  }, [list, query]);

  if (list.kind === 'loading') return <Text type="supporting" color="secondary">正在載入…</Text>;
  if (list.kind === 'failed') {
    return (
      <div className="talk-gate">
        <Text display="block">{list.text}</Text>
        <Button label="重試" onClick={reload} />
      </div>
    );
  }
  return (
    <section className="account-block" aria-labelledby="admin-users">
      <Heading level={2} id="admin-users">使用者（{list.users.length}）</Heading>
      <TextInput label="搜尋使用者名稱" value={query} onChange={setQuery} />
      {shown.length === 0 ? (
        <Text color="secondary" display="block">{list.users.length === 0 ? '還沒有任何使用者。' : '沒有符合的使用者。'}</Text>
      ) : (
        <List hasDividers>
          {shown.map((u) => (
            <UserRow key={u.id} user={u} isSelf={u.id === self} onChanged={reload} />
          ))}
        </List>
      )}
    </section>
  );
}

export function AdminScreen() {
  const {auth, refresh} = useAuth();
  return (
    <div className="page account-page admin-page">
      <Heading level={1}>管理</Heading>
      {auth.kind === 'loading' && <Text color="secondary" display="block">正在確認登入狀態…</Text>}
      {auth.kind === 'unavailable' && (
        <div className="talk-gate">
          <Text display="block">暫時查不到登入狀態，請稍後再試。</Text>
          <Button label="重試" onClick={refresh} />
        </div>
      )}
      {(auth.kind === 'anonymous' || (auth.kind === 'signed-in' && auth.user.role !== 'admin')) && (
        <div className="talk-gate" data-testid={TID.adminDenied}>
          <Text display="block">{NO_PERMISSION_TEXT}</Text>
          <Link href="/account">回到帳號頁</Link>
        </div>
      )}
      {auth.kind === 'signed-in' && auth.user.role === 'admin' && <AdminUsers self={auth.user.id} />}
    </div>
  );
}
