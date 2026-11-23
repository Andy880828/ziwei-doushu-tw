import {useState} from 'react';
import {ChatComposer} from '@astryxdesign/core/Chat';
import {Heading} from '@astryxdesign/core/Heading';
import {Link} from '@astryxdesign/core/Link';
import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import {Text} from '@astryxdesign/core/Text';
import {SIHUA} from '@ziwei/domain';
import type {BranchId} from '@ziwei/domain';
import {BoardCenter} from '../chart/BoardCenter';
import {ChartBoard} from '../chart/ChartBoard';
import {PalaceDetail} from '../chart/PalaceDetail';
import {branchName, sihuaName, starName, stemName} from '../chart/labels';
import {TIME_LAYER_TABS, layerView} from '../chart/time-layers';
import type {LayerView, TimeLayerTabId} from '../chart/time-layers';
import {useChartSession} from '../chart-session';
import {Pending} from '../components/Pending';
import {HEALTH_DISCLAIMER} from '../legal';

/** 時間層的說明列：這一層的範圍、天干、四化落在哪裡 */
function LayerSummary({view}: {view: LayerView}) {
  if (view.kind === 'natal') {
    return (
      <Text type="supporting" color="secondary" display="block">
        本命盤：出生時的十二宮與生年四化。
      </Text>
    );
  }
  if (view.kind === 'none') {
    return (
      <Text type="supporting" color="secondary" display="block">
        {view.message}
      </Text>
    );
  }
  return (
    <div className="layer-summary">
      <p>
        <strong>{view.summary}</strong>，{stemName(view.stem)}干四化：
      </p>
      <ul className="layer-transforms">
        {view.transforms.map((t) => (
          <li key={t.sihua}>
            <span className={`star-sihua star-layer-sihua sihua-${t.sihua}`}>
              {view.prefix}
              {sihuaName(t.sihua)}
            </span>
            {starName(t.star)}
            {t.palaceBranch === null ? '（不在盤上）' : `（${branchName(t.palaceBranch)}宮）`}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** 命盤與對話並排：寬螢幕左盤右談，窄螢幕先盤後談。 */
export function ChartViewScreen() {
  const {session} = useChartSession();
  const [tab, setTab] = useState<TimeLayerTabId>('natal');
  const [selected, setSelected] = useState<BranchId | null>(null);

  if (session === null) {
    return (
      <div className="page page-narrow">
        <Heading level={1}>命盤與解讀</Heading>
        <Text color="secondary" display="block">
          還沒有排盤。命盤只留在這個分頁的記憶體裡，重新整理頁面後要重新排一次。
        </Text>
        <p>
          <Link href="/">去排盤</Link>
        </p>
      </div>
    );
  }

  const {chart, timeLayers, request, nickname} = session;
  const view = layerView(tab, timeLayers);
  const ming = chart.palaces.find((p) => p.isMing);
  const detailBranch = selected ?? ming?.branch ?? 'yin';

  return (
    <div className="page chart-page">
      <div className="chart-head">
        <Heading level={1}>命盤與解讀</Heading>
        <SegmentedControl label="時間層" value={tab} onChange={(v) => setTab(v as TimeLayerTabId)}>
          {TIME_LAYER_TABS.map((t) => (
            <SegmentedControlItem key={t.id} value={t.id} label={t.label} />
          ))}
        </SegmentedControl>
      </div>

      <div className="chart-layout">
        <section className="chart-board" aria-label="命盤">
          <div className="layer-bar" aria-live="polite">
            <LayerSummary view={view} />
          </div>
          <ChartBoard
            chart={chart}
            view={view}
            onSelect={setSelected}
            center={<BoardCenter chart={chart} timeLayers={timeLayers} request={request} nickname={nickname} />}
          />
          <p className="board-legend">
            {SIHUA.map((h) => (
              <span key={h.id} className={`star-sihua sihua-${h.id}`}>
                {sihuaName(h.id)}
              </span>
            ))}
            生年四化；帶「限」「年」字的是大限、流年的四化。星名後的單字是亮度（上游亮度表）。
          </p>
          {tab !== 'natal' && (
            <Pending what="大限、流年的十二宮宮名（命宮移位後每一格叫什麼宮）" until="引擎補上運限宮名並加上差分關卡" />
          )}
          <PalaceDetail chart={chart} branch={detailBranch} layer={view} />
        </section>

        <section className="chart-talk" aria-labelledby="talk-heading">
          <div className="talk-head">
            <Heading level={2} id="talk-heading">
              AI 解讀
            </Heading>
            <Text type="supporting" color="secondary" display="block">
              每一句斷語都附出處；講到哪一宮，盤上就標出哪一宮。
            </Text>
          </div>
          <div className="talk-body">
            <Pending what="AI 解讀對話、指盤與出處卡" until="P4 對話介面與出處卡">
              <p className="pending-note">新帳號要等管理員核可 AI 額度後才能使用；排盤與查看斷語不需要核可。</p>
            </Pending>
          </div>
          <p className="talk-health" role="note">
            談到疾厄宮與健康時：{HEALTH_DISCLAIMER}。
          </p>
          <ChatComposer onSubmit={() => undefined} isDisabled placeholder="AI 解讀尚未接上" elevation="none" />
        </section>
      </div>
    </div>
  );
}
