// 小結卡的渲染器（A2UI 只當線上格式，渲染器自己寫）。沒有卡片框：主題名大字楷體、宮位籤一列一個、引文左側一道花青筆觸、追問是底線按鈕。
//
// 資料來源分兩種，不可混：
//   - 宮位籤的主星與四化取自命盤 DTO（chart），不是模型給的；
//   - 引文的原文、來源與授權向 GET /charts/:id/sources 取（模型只給單元鍵）。單一則取不到只壞那一則。
import {useEffect, useState} from 'react';
import type {ReactNode} from 'react';
import {Link} from '@astryxdesign/core/Link';
import {licenseLabel, sourceDisplay} from '@ziwei/contracts';
import type {ChartDto, LicenseLabelPart, SourceUnitResult} from '@ziwei/contracts';
import {TOPICS} from '@ziwei/domain';
import type {PalaceId} from '@ziwei/domain';
import {fetchSourceCards} from '../api/account';
import {palaceName, sihuaFullName, starName} from '../chart/labels';
import {TID} from '../testids';
import type {SummaryCardModel} from './summary-card';

/**
 * 模型的回答常帶 Markdown 的粗體（**命宮**）與標題井號。只處理這兩種：粗體轉成 <strong>、行首的井號拿掉；
 * 其餘原樣當純文字（不用 innerHTML，模型的輸出不當成 HTML）。
 */
export function lightMarkdown(text: string): ReactNode[] {
  return text
    .replace(/^#{1,6}\s+/gm, '')
    .split(/(\*\*[^*\n]+\*\*)/g)
    .map((part, i) => (/^\*\*[^*\n]+\*\*$/.test(part) ? <strong key={i}>{part.slice(2, -2)}</strong> : part));
}

/** 授權標示（contracts 的 licenseLabel 決定文字，這裡只負責把有連結的部分畫成連結） */
function LicenseParts({parts}: {parts: readonly LicenseLabelPart[]}) {
  return (
    <>
      {parts.map((p, i) =>
        p.url ? (
          <Link key={i} href={p.url} isExternalLink type="inherit">
            {p.text}
          </Link>
        ) : (
          p.text
        ),
      )}
    </>
  );
}

type FailReason = 'transient' | 'mismatch' | 'missing-chart';
export type UnitsLoad = {kind: 'loading'} | {kind: 'ready'; byKey: Map<string, SourceUnitResult>} | {kind: 'failed'; reason: FailReason};

export const FAILED_TEXT: Record<FailReason, string> = {
  transient: '出處載入失敗，請按重試。',
  mismatch: '這些出處已經對不上目前的斷語資料，請再問一次 AI。',
  'missing-chart': '找不到這張命盤，出處無法顯示。',
};

/** 取這張卡所有引文的內容（一次一個請求）；asOf 用卡片操作裡的值，所以跨日重整後查到的仍是當時那份讀本 */
export function useQuoteUnits(chartId: string, topic: string, asOf: string, units: readonly string[]): {load: UnitsLoad; retry: () => void} {
  const [load, setLoad] = useState<UnitsLoad>({kind: 'loading'});
  const [attempt, setAttempt] = useState(0);
  const unitsKey = units.join(',');
  useEffect(() => {
    if (units.length === 0) return setLoad({kind: 'ready', byKey: new Map()});
    const ac = new AbortController();
    setLoad({kind: 'loading'});
    void fetchSourceCards(chartId, {topic, asOf, units}, {signal: ac.signal})
      .then((out) => {
        if (out.kind === 'response') return setLoad({kind: 'ready', byKey: new Map(out.response.cards.map((c) => [c.key, c]))});
        if (out.kind === 'rejected' && out.status === 404) return setLoad({kind: 'failed', reason: 'missing-chart'});
        // 400：單元不在讀本裡（例如倪師層設定改了）；其餘（網路、5xx、限流、回應形狀不符）視為暫時
        if (out.kind === 'invalid') return setLoad({kind: 'failed', reason: 'mismatch'});
        return setLoad({kind: 'failed', reason: 'transient'});
      })
      .catch((err: unknown) => {
        if (!(err instanceof DOMException && err.name === 'AbortError')) throw err;
      });
    return () => ac.abort();
    // units 以內容比較（unitsKey）
  }, [chartId, topic, asOf, unitsKey, attempt]);
  return {load, retry: () => setAttempt((n) => n + 1)};
}

export function QuoteView({unitKey, result, failed}: {unitKey: string; result: SourceUnitResult | undefined; failed: string | null}) {
  if (failed !== null || result === undefined || result.status === 'unavailable') {
    return (
      <blockquote className="card-quote" data-testid={TID.cardQuote} data-state="unavailable" data-unit={unitKey}>
        <p className="card-quote-text card-quote-missing">{failed ?? '這一則出處取不到。'}</p>
      </blockquote>
    );
  }
  const src = sourceDisplay(result.source.name);
  return (
    <blockquote className="card-quote" data-testid={TID.cardQuote} data-state="ok" data-unit={unitKey} data-ni={result.niContent || undefined}>
      <p className="card-quote-text">{lightMarkdown(result.text)}</p>
      <cite className="card-quote-cite">
        <span data-registered={src.registered}>{src.name}</span>
        <span aria-hidden="true">・</span>
        <span data-testid={TID.cardLicense}>
          <LicenseParts parts={licenseLabel(result.license, result.nc)} />
        </span>
        {result.niContent && <span className="card-quote-ni">倪師內容</span>}
        {result.ncFree && <span className="card-quote-ni">已換成去倪師版本</span>}
      </cite>
    </blockquote>
  );
}

function PalaceTag({chart, palace, order, focused, onFocus}: {chart: ChartDto; palace: PalaceId; order: number; focused: boolean; onFocus: () => void}) {
  const p = chart.palaces.find((x) => x.palace === palace);
  return (
    <li>
      <button type="button" className="card-palace" data-testid={TID.cardPalace} data-palace={palace} data-focused={focused || undefined} aria-pressed={focused} onClick={onFocus}>
        <span className="card-palace-no" aria-hidden="true">
          {order}
        </span>
        <span className="card-palace-name">{palaceName(chart.palaceNaming, palace)}</span>
        <span className="card-palace-stars">
          {p === undefined || p.majorStars.length === 0
            ? '無主星'
            : p.majorStars.map((s) => (
                <span key={s.id} className="card-palace-star">
                  {starName(s.id)}
                  {s.natalSihua && (
                    <span className={`star-sihua sihua-${s.natalSihua}`} aria-label={sihuaFullName(s.natalSihua)}>
                      {sihuaFullName(s.natalSihua).slice(1)}
                    </span>
                  )}
                </span>
              ))}
        </span>
      </button>
    </li>
  );
}

export interface SummaryCardViewProps {
  card: SummaryCardModel;
  chart: ChartDto;
  chartId: string;
  focusPalace: PalaceId | null;
  /** 追問能不能按：回答進行中或有反問待答時是 false */
  canAsk: boolean;
  onFocusPalace: (palace: PalaceId) => void;
  onAsk: (text: string) => void;
}

export function SummaryCardView({card, chart, chartId, focusPalace, canAsk, onFocusPalace, onAsk}: SummaryCardViewProps) {
  // 引文自己宣告的主題或 asOf 與卡不同（schema 沒有強制相等）：不拿卡的查詢去查它，直接當取不到
  const consistent = card.quotes.filter((q) => q.topic === card.topic && q.asOf === card.asOf);
  const {load, retry} = useQuoteUnits(chartId, card.topic, card.asOf, consistent.map((q) => q.unitKey));
  const topicName = TOPICS.find((t) => t.id === card.topic)?.name ?? card.topic;
  return (
    <section className="summary-card" data-testid={TID.summaryCard} data-surface={card.surfaceId} aria-label={`${topicName}小結`}>
      <h3 className="card-topic">{topicName}</h3>
      <ol className="card-palaces">
        {card.palaces.map((p) => (
          <PalaceTag key={p.palace} chart={chart} palace={p.palace} order={p.order} focused={focusPalace === p.palace} onFocus={() => onFocusPalace(p.palace)} />
        ))}
      </ol>
      {card.quotes.length > 0 && (
        <div className="card-quotes">
          {card.quotes.map((q) => {
            const inconsistent = !consistent.includes(q);
            if (load.kind === 'loading' && !inconsistent) {
              return (
                <p key={q.unitKey} className="card-quote-loading" aria-busy="true">
                  …
                </p>
              );
            }
            const failed = inconsistent ? '這一則出處取不到。' : load.kind === 'failed' ? FAILED_TEXT[load.reason] : null;
            return <QuoteView key={q.unitKey} unitKey={q.unitKey} result={load.kind === 'ready' ? load.byKey.get(q.unitKey) : undefined} failed={failed} />;
          })}
          {load.kind === 'failed' && load.reason === 'transient' && (
            <button type="button" className="card-retry" onClick={retry}>
              重試
            </button>
          )}
        </div>
      )}
      {card.followUps.length > 0 && (
        <ul className="card-followups">
          {card.followUps.map((text) => (
            <li key={text}>
              <button type="button" className="card-followup" data-testid={TID.cardFollowUp} disabled={!canAsk} onClick={() => onAsk(text)}>
                {text}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
