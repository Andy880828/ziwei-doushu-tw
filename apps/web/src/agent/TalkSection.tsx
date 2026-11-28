// 命盤頁右側的 AI 解讀區：依登入、保存與對話紀錄的載入狀態決定畫什麼。
//   沒登入        → 請先登入（AI 解讀與對話紀錄都掛在保存的命盤上）
//   登入、沒保存  → 保存這張命盤
//   已保存        → 對話紀錄載入中／載入失敗／對話（ChatPanel）
// 載入與對話本身都在 TalkProvider（解讀欄之上），這裡只畫，跨 60rem 重掛不重抓、不中斷。
import {useState} from 'react';
import {Button} from '@astryxdesign/core/Button';
import {Link} from '@astryxdesign/core/Link';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {NEW_ACCOUNT_AI_TEXT, saveChart} from '../api/account';
import {useAuth} from '../account/auth';
import type {ChartSession} from '../chart-session';
import {useChartSession} from '../chart-session';
import {useRouter} from '../router';
import {ChatPanel} from './ChatPanel';
import {useTalk} from './TalkProvider';
import {TID} from '../testids';

/** 命盤名稱的上限（apps/api charts.controller.ts 的 nameSchema） */
const CHART_NAME_MAX = 60;
const DEFAULT_CHART_NAME = '我的命盤';

function SaveChart({session, onSaved}: {session: ChartSession; onSaved: () => void}) {
  const {setSession} = useChartSession();
  const {replace} = useRouter();
  const [name, setName] = useState(session.nickname.trim() || DEFAULT_CHART_NAME);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setError(null);
    const out = await saveChart({name: name.trim(), profile: session.chart.profile, birth: session.request.birth});
    if (out.kind === 'response') {
      onSaved();
      setSession({...session, nickname: out.response.name, saved: {id: out.response.id, name: out.response.name}});
      replace(`/chart?id=${out.response.id}`);
      return;
    }
    if (out.kind === 'invalid') setError(out.fields.find((f) => f.path === 'name')?.message ?? '這張命盤存不進去，請回排盤頁重新送出。');
    else if (out.kind === 'rejected' && out.status === 401) setError('登入已經失效，請重新登入。');
    else setError('暫時存不進去，請稍後再試。');
  };
  return (
    <div className="talk-gate">
      <Text display="block">保存這張命盤後就能請 AI 解讀；對話紀錄跟著命盤保存，可以在帳號頁刪除。</Text>
      <TextInput
        label="命盤名稱"
        value={name}
        onChange={(v) => setName(v.slice(0, CHART_NAME_MAX))}
        {...(error ? {status: {type: 'error' as const, message: error}} : {})}
        onEnter={() => void save()}
      />
      <Button label="保存命盤" variant="primary" isDisabled={name.trim().length === 0} clickAction={save} />
    </div>
  );
}

/** 已保存的盤：對話紀錄的載入狀態（TalkProvider 載入）→ 畫面 */
function SavedTalk() {
  const {load, retryLoad} = useTalk();
  if (load.kind === 'loading' || load.kind === 'none') {
    return (
      <Text type="supporting" color="secondary" display="block">
        正在載入對話紀錄…
      </Text>
    );
  }
  if (load.kind === 'failed') {
    return (
      <div className="talk-gate">
        <Text display="block">對話紀錄暫時載不下來。</Text>
        <Button label="重試" onClick={retryLoad} />
      </div>
    );
  }
  return <ChatPanel />;
}

export function TalkSection({session}: {session: ChartSession}) {
  const {auth, refresh} = useAuth();
  const {markJustSaved} = useTalk();
  if (auth.kind === 'loading') {
    return (
      <Text type="supporting" color="secondary" display="block">
        正在確認登入狀態…
      </Text>
    );
  }
  if (auth.kind === 'unavailable') {
    return (
      <div className="talk-gate">
        <Text display="block">暫時查不到登入狀態，AI 解讀先不能用；命盤照常可看。</Text>
        <Button label="重試" onClick={refresh} />
      </div>
    );
  }
  if (auth.kind === 'anonymous') {
    return (
      <div className="talk-gate talk-guest" data-testid={TID.talkGuest}>
        <p className="talk-guest-text">要讓 AI 解讀這張盤：先登入，再保存命盤。</p>
        <Link href="/account" className="talk-guest-link">
          登入或註冊
        </Link>
        <Text type="supporting" color="secondary" display="block">
          看盤不用登入。{NEW_ACCOUNT_AI_TEXT}
        </Text>
      </div>
    );
  }
  if (session.saved === null) return <SaveChart session={session} onSaved={markJustSaved} />;
  return <SavedTalk />;
}
