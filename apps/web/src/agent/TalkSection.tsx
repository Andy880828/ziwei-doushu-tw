// 命盤頁右側的 AI 解讀區：決定現在能不能對話，能的話把對話紀錄從後端載回來再交給 ChatPanel。
//   沒登入        → 請先登入（AI 解讀與對話紀錄都掛在保存的命盤上）
//   登入、沒保存  → 保存這張命盤
//   已保存        → 載入這張盤最近的一段對話（對話紀錄以後端為準）；沒有就開新的 thread
import {useEffect, useRef, useState} from 'react';
import type {Dispatch, SetStateAction} from 'react';
import {Button} from '@astryxdesign/core/Button';
import {Link} from '@astryxdesign/core/Link';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {getConversation, listConversations, saveChart} from '../api/account';
import {useAuth} from '../account/auth';
import type {BoardState} from '../chart/board-state';
import type {ChartSession} from '../chart-session';
import {useChartSession} from '../chart-session';
import {useRouter} from '../router';
import {emptyChat} from './chat-state';
import type {ChatState} from './chat-state';
import {ChatPanel} from './ChatPanel';
import {chatFromConversation} from './transcript';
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

type Loaded = {kind: 'loading'} | {kind: 'ready'; threadId: string; initial: ChatState} | {kind: 'failed'};

interface SavedTalkProps {
  session: ChartSession;
  chartId: string;
  board: BoardState;
  setBoard: Dispatch<SetStateAction<BoardState>>;
  /** 剛按下「保存命盤」：保存按鈕消失後焦點會掉到 body，改放到對話輸入框 */
  focusComposer: boolean;
}

function SavedTalk({session, chartId, board, setBoard, focusComposer}: SavedTalkProps) {
  const {quota, refreshQuota} = useAuth();
  const [loaded, setLoaded] = useState<Loaded>({kind: 'loading'});
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const ac = new AbortController();
    void (async () => {
      setLoaded({kind: 'loading'});
      const list = await listConversations(chartId, {signal: ac.signal});
      if (list.kind !== 'response') return setLoaded({kind: 'failed'});
      // 後端依最近更新排序；只接得上經由 AI 端點建立的對話（有 threadId 的）
      const latest = list.response.find((c) => c.threadId !== null);
      if (!latest) return setLoaded({kind: 'ready', threadId: crypto.randomUUID(), initial: emptyChat()});
      const conv = await getConversation(latest.id, {signal: ac.signal});
      if (conv.kind !== 'response' || conv.response.threadId === null) return setLoaded({kind: 'failed'});
      setLoaded({kind: 'ready', threadId: conv.response.threadId, initial: chatFromConversation(conv.response.messages, conv.response.pendingInterrupts, conv.response.activities)});
    })().catch((err: unknown) => {
      if (!(err instanceof DOMException && err.name === 'AbortError')) throw err;
    });
    return () => ac.abort();
  }, [chartId, attempt]);

  if (loaded.kind === 'loading') {
    return (
      <Text type="supporting" color="secondary" display="block">
        正在載入對話紀錄…
      </Text>
    );
  }
  if (loaded.kind === 'failed') {
    return (
      <div className="talk-gate">
        <Text display="block">對話紀錄暫時載不下來。</Text>
        <Button label="重試" onClick={() => setAttempt((n) => n + 1)} />
      </div>
    );
  }
  return (
    <ChatPanel
      key={loaded.threadId}
      chartId={chartId}
      threadId={loaded.threadId}
      initial={loaded.initial}
      chart={session.chart}
      board={board}
      setBoard={setBoard}
      quota={quota}
      onSettled={refreshQuota}
      focusComposer={focusComposer}
    />
  );
}

interface TalkSectionProps {
  session: ChartSession;
  board: BoardState;
  setBoard: Dispatch<SetStateAction<BoardState>>;
}

export function TalkSection({session, board, setBoard}: TalkSectionProps) {
  const {auth, refresh} = useAuth();
  const justSaved = useRef(false);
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
        <p className="talk-guest-text">
          想請 AI 解讀這張盤，先
          <Link href="/account" className="talk-guest-link">
            登入或註冊
          </Link>
          ，再保存命盤。
        </p>
        <Text type="supporting" color="secondary" display="block">
          新帳號要等管理員開通 AI 額度；看盤不需要登入。
        </Text>
      </div>
    );
  }
  if (session.saved === null) return <SaveChart session={session} onSaved={() => (justSaved.current = true)} />;
  return <SavedTalk session={session} chartId={session.saved.id} board={board} setBoard={setBoard} focusComposer={justSaved.current} />;
}
