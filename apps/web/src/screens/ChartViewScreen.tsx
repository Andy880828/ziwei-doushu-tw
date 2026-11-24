import {useCallback, useState} from 'react';
import {Button} from '@astryxdesign/core/Button';
import {Switch} from '@astryxdesign/core/Switch';
import {Heading} from '@astryxdesign/core/Heading';
import {Link} from '@astryxdesign/core/Link';
import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import {Text} from '@astryxdesign/core/Text';
import {SIHUA} from '@ziwei/domain';
import type {BranchId} from '@ziwei/domain';
import {BoardCenter} from '../chart/BoardCenter';
import {BRIGHTNESS_LEGEND} from '../chart/brightness';
import {ChartBoard} from '../chart/ChartBoard';
import {PalaceDetail} from '../chart/PalaceDetail';
import {branchName, palaceFullName, sihuaName, starName, stemName} from '../chart/labels';
import {
  branchOf,
  defaultBoardState,
  focusPalace,
  resolveLayerView,
  selectTimeLayer,
  tabAvailability,
  tabOf,
  timeLayerForTab,
  toggleSanfang,
  toggleSihuaPath,
} from '../chart/board-state';
import type {BoardState} from '../chart/board-state';
import {sanfangOf} from '../chart/relations';
import {chartRevealKey, useReveal} from '../chart/reveal';
import {sihuaPathView} from '../chart/sihua-path';
import type {ChartSession} from '../chart-session';
import type {ChartDto} from '@ziwei/contracts';
import {TIME_LAYER_TABS} from '../chart/time-layers';
import type {LayerView, TimeLayerTabId} from '../chart/time-layers';
import {useChartSession} from '../chart-session';
import {Pending} from '../components/Pending';
import {HEALTH_DISCLAIMER} from '../legal';
import {TalkSection} from '../agent/TalkSection';
import {SavedChartLoader} from './SavedChartLoader';
import {useRouter} from '../router';
import {TID} from '../testids';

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

/** 三方四正與四化路徑的說明：點亮了哪幾宮、線從哪裡畫到哪裡；資料缺的部分明白寫出來 */
function MarksCaption({chart, view, state}: {chart: ChartDto; view: LayerView; state: BoardState}) {
  const name = (b: BranchId) => palaceFullName(chart.palaceNaming, chart.palaces.find((p) => p.branch === b)!.palace);
  const sf = state.sanfang === null ? null : sanfangOf(chart, branchOf(chart, state.sanfang));
  const path = sihuaPathView(chart, view, state.sihuaPath);
  const layerName = view.kind === 'active' ? `${view.mingLabel.replace('命宮', '')}四化（${stemName(view.stem)}干）` : '生年四化';
  return (
    <div className="marks-caption" data-testid={TID.marksCaption} aria-live="polite">
      {sf && (
        <p>
          <span className="marks-key marks-key-sanfang" aria-hidden="true" />
          三方四正：本宮{name(sf.self)}，三合{name(sf.trines[0])}、{name(sf.trines[1])}，對宮{name(sf.opposite)}。
        </p>
      )}
      {state.sihuaPath !== null && path === null && <p>這個時間層沒有資料，畫不出四化路徑。</p>}
      {path && (
        <p>
          <span className="marks-key marks-key-sihua" aria-hidden="true" />
          {layerName}的落點，從{name(path.from)}連過去：
          {path.segments.map((s) => `${sihuaName(s.sihua)}→${starName(s.star)}（${s.to === null ? '不在盤上' : name(s.to)}）`).join('、')}。
          {path.isPalaceStemFlight ? `${name(path.from)}的宮干就是這一層的天干，這幾條線也就是${name(path.from)}的宮干飛化。` : ''}
        </p>
      )}
    </div>
  );
}

interface RevealBarProps {
  title: string;
  detail: string;
  position: string;
  playing: boolean;
  onSkip: () => void;
  onReplay: () => void;
}

/** 安星順序的說明列：正在安什麼星；播放中可跳過，播完可重播 */
function RevealBar({title, detail, position, playing, onSkip, onReplay}: RevealBarProps) {
  return (
    <div className="reveal-bar" data-playing={playing || undefined}>
      <p className="reveal-text" aria-live="polite">
        {playing ? (
          <>
            <span className="reveal-step">{position}</span>
            <strong>{title}</strong>：{detail}
          </>
        ) : (
          '安星順序：命宮與身宮、十四主星、輔星、煞星、雜曜。'
        )}
      </p>
      {playing ? <Button label="跳過" size="sm" variant="ghost" onClick={onSkip} /> : <Button label="重播安星順序" size="sm" variant="ghost" onClick={onReplay} />}
    </div>
  );
}

function ChartView({session}: {session: ChartSession}) {
  const {hasSeenReveal, markRevealSeen} = useChartSession();
  const {chart, timeLayers, request, nickname} = session;
  const [board, setBoard] = useState<BoardState>(() => defaultBoardState(chart));
  const key = chartRevealKey(chart);
  const markSeen = useCallback(() => markRevealSeen(key), [markRevealSeen, key]);
  const reveal = useReveal(chart, hasSeenReveal(key), markSeen);
  const view = resolveLayerView(board.timeLayer, timeLayers);
  const tab = tabOf(board.timeLayer);
  const unavailable = TIME_LAYER_TABS.flatMap((t) => {
    const a = tabAvailability(t.id, timeLayers);
    return a.ok ? [] : [{t, reason: a.reason}];
  });
  const current = reveal.steps[Math.max(reveal.state.step, 0)]!;
  const pendingIds = new Set(reveal.steps.filter((_, i) => i > reveal.state.step).map((s) => s.id));
  const detailBranch = board.focusPalace === null ? chart.palaces.find((p) => p.isMing)!.branch : branchOf(chart, board.focusPalace);

  const onTab = (v: string) => {
    const layer = timeLayerForTab(v as TimeLayerTabId, timeLayers);
    if (layer) setBoard((s) => selectTimeLayer(s, layer, chart, timeLayers));
  };

  return (
    <div className="page chart-page">
      <div className="chart-head">
        <Heading level={1}>命盤與解讀</Heading>
        <SegmentedControl label="時間層" value={tab} onChange={onTab}>
          {TIME_LAYER_TABS.map((t) => (
            <SegmentedControlItem key={t.id} value={t.id} label={t.label} isDisabled={!tabAvailability(t.id, timeLayers).ok} />
          ))}
        </SegmentedControl>
      </div>

      <div className="chart-layout">
        <section className="chart-board" aria-label="命盤">
          <div className="layer-bar" aria-live="polite">
            <LayerSummary view={view} />
            {unavailable.map(({t, reason}) => (
              <Text key={t.id} type="supporting" color="secondary" display="block">
                「{t.label}」不能選：{reason}
              </Text>
            ))}
          </div>
          <RevealBar
            title={current.title}
            detail={current.detail}
            position={`第 ${Math.max(reveal.state.step, 0) + 1}／${reveal.steps.length} 步`}
            playing={reveal.state.playing}
            onSkip={reveal.skip}
            onReplay={reveal.replay}
          />
          <div className="board-tools">
            <Switch label="三方四正" size="sm" value={board.sanfang !== null} onChange={() => setBoard((s) => toggleSanfang(s, chart))} />
            <Switch label="四化路徑" size="sm" value={board.sihuaPath !== null} onChange={() => setBoard((s) => toggleSihuaPath(s, chart))} />
            <Text type="supporting" color="secondary">
              兩者都以聚焦的宮位為準；切換時間層時，聚焦移到該層的命宮。
            </Text>
          </div>
          <ChartBoard
            chart={chart}
            view={view}
            state={board}
            onFocusPalace={(p) => setBoard((s) => focusPalace(s, p))}
            isPending={(id) => pendingIds.has(id)}
            center={<BoardCenter chart={chart} timeLayers={timeLayers} request={request} nickname={nickname} />}
          />
          <MarksCaption chart={chart} view={view} state={board} />
          <p className="board-legend">
            {SIHUA.map((h) => (
              <span key={h.id} className={`star-sihua sihua-${h.id}`}>
                {sihuaName(h.id)}
              </span>
            ))}
            生年四化；帶「限」「年」字的是大限、流年的四化。星名後的單字是亮度，{BRIGHTNESS_LEGEND}。
          </p>
          {board.sihuaPath !== null && (
            <Pending what="任一宮的宮干飛化（某宮的宮干使哪顆星化祿權科忌）" until="排盤結果帶上各宮的宮干四化（引擎與契約）" />
          )}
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
          <p className="talk-health" data-testid={TID.talkHealth} role="note">
            談到疾厄宮與健康時：{HEALTH_DISCLAIMER}。
          </p>
          <div className="talk-body">
            <TalkSection session={session} board={board} setBoard={setBoard} />
          </div>
        </section>
      </div>
    </div>
  );
}

/** 命盤與對話並排：寬螢幕左盤右談，窄螢幕先盤後談。 */
export function ChartViewScreen() {
  const {session} = useChartSession();
  const {search} = useRouter();
  // 保存過的命盤由網址的 ?id= 指定：重新整理或從帳號頁打開時，從後端重算（出生資料不留在瀏覽器）
  const savedId = new URLSearchParams(search).get('id');
  if (savedId !== null && session?.saved?.id !== savedId) return <SavedChartLoader key={savedId} chartId={savedId} />;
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
  // 換一張盤就整個重來（視覺狀態與安星順序都屬於那張盤）
  return <ChartView key={chartRevealKey(session.chart)} session={session} />;
}
