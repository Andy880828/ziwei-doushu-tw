// 打開保存的命盤（/chart?id=…）：讀出生輸入與名稱、用今天的日期重算，放進這次瀏覽的命盤 session。
// 兩個請求互不相依，平行送出。
import {useEffect, useState} from 'react';
import {Heading} from '@astryxdesign/core/Heading';
import {Link} from '@astryxdesign/core/Link';
import {Text} from '@astryxdesign/core/Text';
import {computeSavedChart, getSavedChart} from '../api/account';
import {localDateAsOf} from '../api/as-of';
import {useAuth} from '../account/auth';
import {useChartSession} from '../chart-session';

type LoadError = 'sign-in' | 'not-found' | 'retry-later' | 'unchartable';

const ERROR_TEXT: Record<LoadError, string> = {
  'sign-in': '要先登入才能打開保存的命盤。',
  'not-found': '找不到這張命盤，可能已經被刪除。',
  'retry-later': '命盤載入失敗，請重新整理頁面再試。',
  unchartable: '這張命盤目前排不出來，請回排盤頁重新輸入出生資料。',
};

export function SavedChartLoader({chartId}: {chartId: string}) {
  const {auth} = useAuth();
  const {setSession} = useChartSession();
  const [error, setError] = useState<LoadError | null>(null);

  useEffect(() => {
    if (auth.kind !== 'signed-in') return;
    const ac = new AbortController();
    const asOf = localDateAsOf(new Date());
    void Promise.all([getSavedChart(chartId, {signal: ac.signal}), computeSavedChart(chartId, asOf, {signal: ac.signal})])
      .then(([saved, computed]) => {
        for (const out of [saved, computed]) {
          if (out.kind === 'rejected' && out.status === 401) return setError('sign-in');
          if (out.kind === 'rejected' && out.status === 404) return setError('not-found');
          if (out.kind !== 'response') return setError('retry-later');
        }
        if (saved.kind !== 'response' || computed.kind !== 'response') return;
        const r = computed.response;
        if (r.kind !== 'chart') return setError('unchartable');
        const c = saved.response;
        setSession({
          request: {birth: c.birth, profile: c.profile, asOf},
          chart: r.chart,
          timeLayers: r.timeLayers,
          nickname: c.name,
          saved: {id: c.id, name: c.name},
        });
      })
      .catch((err: unknown) => {
        if (!(err instanceof DOMException && err.name === 'AbortError')) throw err;
      });
    return () => ac.abort();
  }, [auth.kind, chartId, setSession]);

  const message =
    auth.kind === 'anonymous' ? ERROR_TEXT['sign-in'] : auth.kind === 'unavailable' ? ERROR_TEXT['retry-later'] : error ? ERROR_TEXT[error] : '正在載入命盤…';
  return (
    <div className="page page-narrow">
      <Heading level={1}>命盤與解讀</Heading>
      <Text color="secondary" display="block">
        {message}
      </Text>
      <p>
        <Link href="/account">到我的命盤</Link>
      </p>
    </div>
  );
}
