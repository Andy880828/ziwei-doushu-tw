import {useCallback, useEffect, useState} from 'react';
import {Button} from '@astryxdesign/core/Button';
import {Dialog, DialogHeader} from '@astryxdesign/core/Dialog';
import {Heading} from '@astryxdesign/core/Heading';
import {Link} from '@astryxdesign/core/Link';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {QUOTA_STATUS_TEXT, clearCharts, deleteAccount, deleteChart, listCharts, login, logout, register, renameChart} from '../api/account';
import type {AccountUser, SavedChart} from '../api/account';
import type {ApiOutcome} from '../api/client';
import {useAuth} from '../account/auth';
import type {QuotaState} from '../account/auth';
import {profileName} from '../chart/labels';
import {TID} from '../testids';

/** 一般的失敗文案（登入、註冊之外的操作）。分類軸是使用者該做什麼。 */
function outcomeText(out: ApiOutcome<unknown>): string {
  if (out.kind === 'rejected' && out.status === 401) return '登入已經失效，請重新登入。';
  if (out.kind === 'rejected' && out.status === 404) return '找不到這筆資料，可能已經被刪除。重新整理後再試。';
  if (out.kind === 'rate-limited') return '操作太頻繁，請稍等一下再試。';
  if (out.kind === 'network-error') return '連不上伺服器，請檢查網路後再試。';
  return '暫時無法完成，請稍後再試。';
}

/** 欄位錯誤 → TextInput 的 status（沒有錯誤就不帶這個 prop） */
const errorStatus = (message: string | null | undefined): {status?: {type: 'error'; message: string}} => (message ? {status: {type: 'error', message}} : {});

// ---- 登入與註冊 ----

function SignInForm({onSignedIn}: {onSignedIn: (u: AccountUser) => void}) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{username?: string; password?: string; general?: string}>({});

  const submit = async () => {
    setErrors({});
    const out = mode === 'login' ? await login(username, password) : await register(username, password);
    if (out.kind === 'response') return onSignedIn(out.response);
    if (out.kind === 'invalid') {
      const byField = (p: 'username' | 'password') => {
        const m = out.fields.find((f) => f.path === p)?.message;
        return m === undefined ? {} : {[p]: m};
      };
      return setErrors({...byField('username'), ...byField('password'), ...(out.fields.length === 0 ? {general: '輸入的格式不正確。'} : {})});
    }
    if (out.kind === 'rejected' && out.code === 'invalid_credentials') return setErrors({general: '使用者名稱或密碼不正確。'});
    if (out.kind === 'rejected' && out.code === 'account_disabled') return setErrors({general: '這個帳號已被停用，請聯絡管理員。'});
    if (out.kind === 'rejected' && out.code === 'username_taken') return setErrors({username: '這個使用者名稱已經有人使用（不分大小寫）。'});
    if (out.kind === 'rate-limited') return setErrors({general: `嘗試太多次，請${out.retryAfterSeconds ? ` ${Math.ceil(out.retryAfterSeconds / 60)} 分鐘後` : '稍後'}再試。`});
    setErrors({general: outcomeText(out)});
  };

  return (
    <section className="account-block" aria-labelledby="acct-login">
      <Heading level={2} id="acct-login">
        {mode === 'login' ? '登入' : '註冊'}
      </Heading>
      <Text color="secondary" display="block">
        {mode === 'login'
          ? '用使用者名稱與密碼登入，不需要 email。忘記密碼時請聯絡管理員重設。'
          : '只需要使用者名稱與密碼，不收 email，所以沒有自助重設密碼。新帳號的 AI 額度是 0，要等管理員核可。'}
      </Text>
      <form
        className="account-form"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <TextInput
          label="使用者名稱"
          value={username}
          onChange={setUsername}
          autoComplete="username"
          {...(mode === 'register' ? {description: '3–32 個英文字母、數字、底線、連字號或句點，以英文字母或數字開頭'} : {})}
          {...errorStatus(errors.username)}
        />
        <TextInput
          label="密碼"
          type="password"
          value={password}
          onChange={setPassword}
          autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
          {...(mode === 'register' ? {description: '至少 10 個字元'} : {})}
          {...errorStatus(errors.password)}
        />
        {errors.general && (
          <p className="form-error" role="alert">{errors.general}</p>
        )}
        <div className="account-form-actions">
          <Button type="submit" label={mode === 'login' ? '登入' : '註冊'} variant="primary" isDisabled={username.length === 0 || password.length === 0} />
          <Button
            label={mode === 'login' ? '還沒有帳號？註冊' : '已經有帳號？登入'}
            variant="ghost"
            onClick={() => {
              setMode(mode === 'login' ? 'register' : 'login');
              setErrors({});
            }}
          />
        </div>
      </form>
    </section>
  );
}

// ---- 額度 ----

function QuotaBlock({quota}: {quota: QuotaState}) {
  let text: string;
  if (quota.kind === 'unknown') text = '正在查詢…';
  else if (quota.kind === 'unavailable') text = '暫時查不到額度狀態，請稍後再試。';
  else if (quota.quota.status === 'unknown') text = '查到了不認得的額度狀態，請聯絡管理員。';
  else text = QUOTA_STATUS_TEXT[quota.quota.status];
  const balance = quota.kind === 'known' && quota.quota.balanceUsd !== null ? quota.quota.balanceUsd : null;
  return (
    <section className="account-block" aria-labelledby="acct-quota">
      <Heading level={2} id="acct-quota">
        AI 額度
      </Heading>
      <Text display="block" data-testid={TID.quotaStatus}>
        {text}
      </Text>
      {balance !== null && (
        <Text type="supporting" color="secondary" display="block">
          剩餘 US${Number(balance).toFixed(4)}（每次 AI 解讀依實際用量扣除）
        </Text>
      )}
    </section>
  );
}

// ---- 命盤清單 ----

function ChartRow({chart, onChanged}: {chart: SavedChart; onChanged: () => void}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(chart.name);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const saveName = async () => {
    const out = await renameChart(chart.id, name.trim());
    if (out.kind === 'response') {
      setEditing(false);
      setError(null);
      return onChanged();
    }
    setError(out.kind === 'invalid' ? (out.fields[0]?.message ?? '名稱不正確') : outcomeText(out));
  };
  const remove = async () => {
    const out = await deleteChart(chart.id);
    if (out.kind === 'response' || (out.kind === 'rejected' && out.status === 404)) {
      setConfirming(false);
      return onChanged();
    }
    setError(outcomeText(out));
  };

  return (
    <li className="chart-row" data-testid={TID.chartRow}>
      {editing ? (
        <div className="chart-row-edit">
          <TextInput label="命盤名稱" size="sm" value={name} onChange={(v) => setName(v.slice(0, 60))} onEnter={() => void saveName()} {...errorStatus(error)} />
          <Button label="儲存" size="sm" variant="primary" isDisabled={name.trim().length === 0} clickAction={saveName} />
          <Button label="取消" size="sm" variant="ghost" onClick={() => setEditing(false)} />
        </div>
      ) : (
        <>
          <div className="chart-row-main">
            <Link href={`/chart?id=${chart.id}`}>{chart.name}</Link>
            <Text type="supporting" color="secondary">
              {profileName(chart.profile)}
            </Text>
          </div>
          <div className="chart-row-actions">
            <Button label="改名" size="sm" variant="ghost" onClick={() => setEditing(true)} />
            <Button label="刪除" size="sm" variant="ghost" onClick={() => setConfirming(true)} />
          </div>
          {error && !confirming && (
            <p className="form-error" role="alert">{error}</p>
          )}
        </>
      )}
      <Dialog isOpen={confirming} onOpenChange={setConfirming} purpose="form">
        <DialogHeader title={`刪除「${chart.name}」？`} onOpenChange={setConfirming} />
        <div className="dialog-body">
          <Text display="block">這張命盤的出生資料，以及它底下的所有 AI 對話紀錄，會一起永久刪除，無法復原。</Text>
          {error && (
            <p className="form-error" role="alert">{error}</p>
          )}
          <div className="dialog-actions">
            <Button label="取消" variant="ghost" onClick={() => setConfirming(false)} />
            <Button label={`刪除「${chart.name}」`} variant="destructive" clickAction={remove} />
          </div>
        </div>
      </Dialog>
    </li>
  );
}

type ChartList = {kind: 'loading'} | {kind: 'ready'; charts: SavedChart[]} | {kind: 'failed'; text: string};

// ---- 刪除區 ----

function ClearCharts({count, onDone}: {count: number; onDone: () => void}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const clear = async () => {
    const out = await clearCharts();
    if (out.kind === 'response') {
      setOpen(false);
      return onDone();
    }
    setError(outcomeText(out));
  };
  return (
    <>
      <Button label="清空" variant="secondary" isDisabled={count === 0} {...(count === 0 ? {tooltip: '目前沒有保存的命盤'} : {})} onClick={() => setOpen(true)} />
      <Dialog isOpen={open} onOpenChange={setOpen} purpose="form">
        <DialogHeader title="清空所有命盤與對話？" onOpenChange={setOpen} />
        <div className="dialog-body">
          <Text display="block">會永久刪除你保存的 {count} 張命盤，以及它們底下的所有 AI 對話紀錄。帳號與 AI 額度保留。無法復原。</Text>
          {error && (
            <p className="form-error" role="alert">{error}</p>
          )}
          <div className="dialog-actions">
            <Button label="取消" variant="ghost" onClick={() => setOpen(false)} />
            <Button label={`清空 ${count} 張命盤`} variant="destructive" clickAction={clear} />
          </div>
        </div>
      </Dialog>
    </>
  );
}

function DeleteAccount({user, onDeleted}: {user: AccountUser; onDeleted: () => void}) {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const remove = async () => {
    setError(null);
    const out = await deleteAccount(password);
    if (out.kind === 'response') {
      setOpen(false);
      return onDeleted();
    }
    setError(out.kind === 'invalid' ? '密碼不正確。' : outcomeText(out));
  };
  return (
    <>
      <Button label="刪除帳號" variant="secondary" onClick={() => setOpen(true)} />
      <Dialog
        isOpen={open}
        onOpenChange={(o) => {
          setOpen(o);
          if (!o) setPassword('');
        }}
        purpose="form"
        width={480}
      >
        <DialogHeader title={`刪除帳號「${user.username}」？`} onOpenChange={setOpen} />
        <div className="dialog-body">
          <Text display="block">刪除後會立刻發生：</Text>
          <ul className="dialog-list">
            <li>帳號、所有保存的命盤（出生資料）與 AI 對話紀錄全部永久刪除，無法復原。</li>
            <li>AI 額度與用量紀錄一併刪除；之後用同一個名稱重新註冊，是全新的帳號，要重新等管理員核可。</li>
            <li>所有裝置上的登入都會失效。</li>
          </ul>
          <TextInput
            label="請再輸入一次密碼以確認"
            type="password"
            value={password}
            onChange={setPassword}
            autoComplete="current-password"
            {...errorStatus(error)}
          />
          <div className="dialog-actions">
            <Button label="取消" variant="ghost" onClick={() => setOpen(false)} />
            <Button label="永久刪除帳號" variant="destructive" isDisabled={password.length === 0} clickAction={remove} />
          </div>
        </div>
      </Dialog>
    </>
  );
}

function SignedIn({user}: {user: AccountUser}) {
  const {quota, signedOut} = useAuth();
  const [list, setList] = useState<ChartList>({kind: 'loading'});
  const [logoutError, setLogoutError] = useState<string | null>(null);

  const reload = useCallback(() => {
    void listCharts().then((out) => setList(out.kind === 'response' ? {kind: 'ready', charts: out.response} : {kind: 'failed', text: outcomeText(out)}));
  }, []);
  useEffect(reload, [reload]);

  const doLogout = async () => {
    const out = await logout();
    if (out.kind === 'response' || (out.kind === 'rejected' && out.status === 401)) return signedOut();
    setLogoutError(outcomeText(out));
  };

  return (
    <>
      <div className="account-layout">
        <section className="account-block" aria-labelledby="acct-me">
          <Heading level={2} id="acct-me">
            已登入
          </Heading>
          <Text display="block">
            使用者名稱：<strong>{user.username}</strong>
          </Text>
          <div>
            <Button label="登出" clickAction={doLogout} />
          </div>
          {logoutError && (
            <p className="form-error" role="alert">{logoutError}</p>
          )}
        </section>
        <QuotaBlock quota={quota} />
        <section className="account-block account-charts" aria-labelledby="acct-charts">
          <Heading level={2} id="acct-charts">
            我的命盤
          </Heading>
          {list.kind === 'loading' && (
            <Text type="supporting" color="secondary">
              正在載入…
            </Text>
          )}
          {list.kind === 'failed' && (
            <div className="talk-gate">
              <Text display="block">{list.text}</Text>
              <Button label="重試" onClick={reload} />
            </div>
          )}
          {list.kind === 'ready' && list.charts.length === 0 && (
            <Text color="secondary" display="block">
              還沒有保存的命盤。<Link href="/">去排盤</Link>，在命盤頁按「保存命盤」。
            </Text>
          )}
          {list.kind === 'ready' && list.charts.length > 0 && (
            <ul className="chart-list">
              {list.charts.map((c) => (
                <ChartRow key={c.id} chart={c} onChanged={reload} />
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="danger-zone" aria-labelledby="acct-danger">
        <Heading level={2} id="acct-danger">
          刪除資料
        </Heading>
        <Text color="secondary" display="block">
          出生資料與對話紀錄是你的個人資料。刪除後無法復原。
        </Text>
        <ul className="danger-list">
          <li>
            <div>
              <Text weight="semibold" display="block">刪除單一命盤</Text>
              <Text type="supporting" color="secondary" display="block">在上方清單中，每張命盤各自有刪除按鈕。</Text>
            </div>
          </li>
          <li>
            <div>
              <Text weight="semibold" display="block">清空所有命盤與對話</Text>
              <Text type="supporting" color="secondary" display="block">帳號保留，資料全部刪除。</Text>
            </div>
            <ClearCharts count={list.kind === 'ready' ? list.charts.length : 0} onDone={reload} />
          </li>
          <li>
            <div>
              <Text weight="semibold" display="block">刪除帳號</Text>
              <Text type="supporting" color="secondary" display="block">帳號與底下所有命盤、對話一併刪除。</Text>
            </div>
            <DeleteAccount user={user} onDeleted={signedOut} />
          </li>
        </ul>
      </section>
    </>
  );
}

/**
 * 帳號與命盤清單。刪除類動作集中在最下方的獨立區塊，與日常操作之間留出明顯空白，
 * 預設是外框樣式，避免誤按；真正執行前一律開確認視窗，按鈕上重述要刪的東西。
 */
export function AccountScreen() {
  const {auth, signedIn, refresh} = useAuth();
  return (
    <div className="page account-page">
      <Heading level={1}>帳號與命盤</Heading>
      {auth.kind === 'loading' && (
        <Text color="secondary" display="block">
          正在確認登入狀態…
        </Text>
      )}
      {auth.kind === 'unavailable' && (
        <div className="talk-gate">
          <Text display="block">暫時查不到登入狀態，請稍後再試。</Text>
          <Button label="重試" onClick={refresh} />
        </div>
      )}
      {auth.kind === 'anonymous' && (
        <div className="account-layout">
          <SignInForm onSignedIn={signedIn} />
        </div>
      )}
      {auth.kind === 'signed-in' && <SignedIn key={auth.user.id} user={auth.user} />}
    </div>
  );
}
