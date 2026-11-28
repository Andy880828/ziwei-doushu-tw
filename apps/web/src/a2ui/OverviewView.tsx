// 命盤總覽的渲染器（A2UI 只當線上格式，渲染器自己寫）。沒有卡片框：段落之間一條淡墨細線，
// 段標是楷體、盤面事實是小字清單、白話是黑體、關鍵詞是墨點字、引文沿用小結卡的引文元件（楷體加左側花青筆觸、出處與授權短標）。
//
// 資料來源分兩種，不可混：
//   - 盤面事實（factText）來自引擎算好的事實，不是模型寫的；
//   - 白話、關鍵詞、重點是模型的自由文字（上限由 contracts 的 zod 把關）；引文只有單元鍵，原文與授權向 /sources 取。
// 點段落標題＝使用者自己的動作：盤面聚焦該宮並點亮三方四正（用濃墨，不是 AI 的花青）。
import {licenseLabelText, sourceDisplay} from '@ziwei/contracts';
import type {ChartDto, OverviewSectionMeta, StaleReason} from '@ziwei/contracts';
import {Collapsible} from '@astryxdesign/core/Collapsible';
import {Text} from '@astryxdesign/core/Text';
import type {OverviewSectionId} from '@ziwei/contracts';
import type {PalaceId} from '@ziwei/domain';
import {TID} from '../testids';
import {SECTION_FOLLOW_UPS} from '../overview/follow-ups';
import type {Ask, TalkSectionTab} from '../agent/TalkProvider';
import {factText, sectionFocusPalace, sectionPanelId, sectionTabId, sectionTitle} from './overview';
import type {OverviewModel, OverviewSectionModel} from './overview';
import {FAILED_TEXT, QuoteView, useQuoteUnits} from './SummaryCardView';
import type {UnitsLoad} from './SummaryCardView';

const STALE_TEXT: Record<StaleReason, string> = {
  decadal_changed: '已經換了大限，這段白話是上一個大限寫的。',
  ni_layer_off: '倪師內容已經關閉，這段白話有些引文已失效。',
  quotes_unavailable: '有些引文已經不在現在的讀本裡。',
};

/**
 * 收合列上的「來源・授權」：取已載入的引文去重（同一來源同一授權只列一次，不同的逐一列出）。
 * unitKey 只有「類別:id」，看不出來源，所以來源要等 /sources 回來才知道；載入中、失敗或取不到的單元不列（不猜）。
 * 文字一律取 contracts 的 sourceDisplay／licenseLabelText。
 */
function quoteSourceLabels(load: UnitsLoad): string[] {
  if (load.kind !== 'ready') return [];
  const out = new Set<string>();
  for (const r of load.byKey.values()) {
    if (r.status === 'unavailable') continue;
    out.add(`${sourceDisplay(r.source.name).name}・${licenseLabelText(r.license, r.nc)}`);
  }
  return [...out];
}

function SectionQuotes({chartId, section}: {chartId: string; section: OverviewSectionModel}) {
  const first = section.quotes[0];
  // 引文自己宣告的主題或 asOf 與第一則不同（schema 沒有強制相等）：不拿同一個查詢去查它，直接當取不到
  const consistent = section.quotes.filter((q) => first !== undefined && q.topic === first.topic && q.asOf === first.asOf);
  const {load, retry} = useQuoteUnits(chartId, first?.topic ?? '', first?.asOf ?? '', consistent.map((q) => q.unitKey));
  if (first === undefined) return null;
  const labels = quoteSourceLabels(load);
  const trigger = (
    <span className="ov-quotes-head">
      <Text type="supporting" color="secondary">
        依據 {section.quotes.length} 則原文
      </Text>
      {labels.length > 0 && (
        <span className="ov-quotes-sources" data-testid={TID.overviewQuoteSources}>
          {labels.map((l) => (
            <span key={l} data-source={l}>
              {l}
            </span>
          ))}
        </span>
      )}
    </span>
  );
  // 預設收合；引文與出處仍掛著（要靠 /sources 才知道來源），只是看不到
  return (
    <Collapsible className="ov-quotes-fold" defaultIsOpen={false} trigger={trigger}>
      <div className="card-quotes ov-quotes">
        {section.quotes.map((q) => {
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
    </Collapsible>
  );
}

export interface OverviewViewProps {
  model: OverviewModel;
  chart: ChartDto;
  chartId: string | null;
  metas: ReadonlyMap<OverviewSectionId, OverviewSectionMeta>;
  /** 這一輪還在等的段落 */
  pending: ReadonlySet<OverviewSectionId>;
  focusPalace: PalaceId | null;
  /** 段落格目前選的那一格：只有那一段的面板看得到，其餘 hidden（都還掛著，引文照常載入、不重掛） */
  active: TalkSectionTab;
  /** 對話面板登記的追問入口；null＝現在沒有對話面板，追問停用 */
  ask: Ask | null;
  /** 能不能重生（已登入、已保存、這一輪沒在跑）；year 段沒有這個操作 */
  canRegenerate: boolean;
  onFocusSection: (palace: PalaceId) => void;
  onRegenerate: (section: Exclude<OverviewSectionId, 'year'>) => void;
}

function SectionView({section, chart, chartId, meta, isPending, focusPalace, ask, canRegenerate, onFocusSection, onRegenerate}: {section: OverviewSectionModel; meta: OverviewSectionMeta | undefined; isPending: boolean} & Omit<OverviewViewProps, 'model' | 'metas' | 'pending' | 'active'>) {
  const title = sectionTitle(section.id);
  const palace = sectionFocusPalace(section);
  const focused = palace !== null && focusPalace === palace;
  const headId = `ov-head-${section.id}`;
  const hasText = section.state === 'ready' || section.state === 'stale';
  const regen = section.id === 'year' ? null : section.id;
  const askable = ask !== null && ask.canAsk;
  return (
    <section className="ov-section" data-testid={TID.overviewSection} data-section={section.id} data-state={isPending ? 'pending' : section.state} aria-labelledby={headId}>
      <h4 className="ov-title" id={headId}>
        {palace === null ? (
          title
        ) : (
          <button type="button" className="ov-title-btn" aria-pressed={focused} data-focused={focused || undefined} onClick={() => onFocusSection(palace)}>
            {title}
          </button>
        )}
      </h4>
      {section.facts.length > 0 && (
        <ul className="ov-facts" aria-label={`${title}的盤面事實`}>
          {section.facts.map((f, i) => (
            <li key={i} data-testid={TID.overviewFact} data-fact={f.fact}>
              {factText(chart.palaceNaming, f)}
            </li>
          ))}
        </ul>
      )}
      {isPending && (
        <p className="ov-pending" data-testid={TID.overviewPending} role="status">
          <span className="ov-pending-dot" aria-hidden="true" />
          正在寫白話…
        </p>
      )}
      {!isPending && section.state === 'failed' && (
        <p className="ov-note" data-testid={TID.overviewNote} data-kind="failed">
          這一段沒寫完，請按重試。
          {regen !== null && canRegenerate && (
            <button type="button" className="card-retry ov-action" data-testid={TID.overviewRetry} onClick={() => onRegenerate(regen)}>
              重試
            </button>
          )}
        </p>
      )}
      {hasText && section.prose !== null && (
        <>
          {section.state === 'stale' && (
            <p className="ov-note" data-testid={TID.overviewNote} data-kind="stale">
              {(meta?.staleReasons ?? []).map((r) => STALE_TEXT[r]).join('') || '這段白話已經過期。'}
              {regen !== null && canRegenerate && (
                <button type="button" className="card-retry ov-action" data-testid={TID.overviewRefresh} onClick={() => onRegenerate(regen)}>
                  更新今年
                </button>
              )}
            </p>
          )}
          <p className="ov-prose">{section.prose}</p>
          {section.keywords.length > 0 && (
            <ul className="ov-keywords" aria-label="關鍵字">
              {section.keywords.map((k) => (
                <li key={k} className="ov-keyword" data-testid={TID.overviewKeyword}>
                  <span className="ov-dot" aria-hidden="true" />
                  {k}
                </li>
              ))}
            </ul>
          )}
          {section.points.length > 0 && (
            <ul className="ov-points">
              {section.points.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}
          {chartId !== null && section.quotes.length > 0 && <SectionQuotes chartId={chartId} section={section} />}
        </>
      )}
      <ul className="card-followups ov-followups">
        {SECTION_FOLLOW_UPS[section.id].map((text) => (
          <li key={text}>
            <button type="button" className="card-followup" data-testid={TID.overviewFollowUp} disabled={!askable} onClick={() => ask?.send(text)}>
              {text}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function OverviewView({model, metas, pending, active, ...rest}: OverviewViewProps) {
  return (
    <div className="ov-sections" data-rejected={model.rejected.length > 0 ? model.rejected.join(',') : undefined}>
      {model.sections.map((s) => (
        <div key={s.id} id={sectionPanelId(s.id)} role="tabpanel" aria-labelledby={sectionTabId(s.id)} hidden={active !== s.id}>
          <SectionView section={s} meta={metas.get(s.id)} isPending={pending.has(s.id)} {...rest} />
        </div>
      ))}
    </div>
  );
}
