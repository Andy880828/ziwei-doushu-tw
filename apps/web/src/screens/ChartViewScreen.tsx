import {useCallback, useEffect, useState} from 'react';
import type {Dispatch, SetStateAction} from 'react';
import {BottomSheet} from '@astryxdesign/core/BottomSheet';
import {Button} from '@astryxdesign/core/Button';
import {Heading} from '@astryxdesign/core/Heading';
import {Layout, LayoutPanel} from '@astryxdesign/core/Layout';
import {Link} from '@astryxdesign/core/Link';
import {useResizable} from '@astryxdesign/core/Resizable';
import {Switch} from '@astryxdesign/core/Switch';
import {Text} from '@astryxdesign/core/Text';
import {SIHUA} from '@ziwei/domain';
import type {BranchId} from '@ziwei/domain';
import {BoardCenter} from '../chart/BoardCenter';
import {ChartBoard} from '../chart/ChartBoard';
import {PalaceDetail} from '../chart/PalaceDetail';
import {TimeAxis} from '../chart/TimeAxis';
import {palaceFullName, sihuaName, starName, stemName} from '../chart/labels';
import {branchOf, defaultBoardState, focusPalace, resolveLayerView, selectTimeLayer, toggleSanfang, toggleSihuaPath} from '../chart/board-state';
import type {BoardState, BoardTimeLayer} from '../chart/board-state';
import {sanfangOf} from '../chart/relations';
import {chartRevealKey, useReveal} from '../chart/reveal';
import {sihuaPathView} from '../chart/sihua-path';
import type {ChartSession} from '../chart-session';
import type {ChartDto} from '@ziwei/contracts';
import type {LayerView} from '../chart/time-layers';
import {useChartSession} from '../chart-session';
import {TalkSection} from '../agent/TalkSection';
import {SavedChartLoader} from './SavedChartLoader';
import {useRouter} from '../router';
import {TID} from '../testids';

/** 三方四正與四化路徑的說明：點亮了哪幾宮、線從哪裡畫到哪裡；資料缺的部分明白寫出來 */
function MarksCaption({chart, view, state}: {chart: ChartDto; view: LayerView; state: BoardState}) {
  const name = (b: BranchId) => palaceFullName(chart.palaceNaming, chart.palaces.find((p) => p.branch === b)!.palace);
  const sf = state.sanfang === null ? null : sanfangOf(chart, branchOf(chart, state.sanfang));
  const path = sihuaPathView(chart, view, state.sihuaPath);
  const layerName = view.kind === 'active' ? `${view.mingLabel.replace('命宮', '')}四化（${stemName(view.stem)}干）` : '生年四化';
  return (
    <div className="marks-caption visually-hidden" data-testid={TID.marksCaption} aria-live="polite">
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

/** 窄螢幕（與 chart-page.css 的 60rem 斷點同一個）：解讀改成底部 sheet */
const NARROW_QUERY = '(max-width: 60rem)';

/**
 * 手機 sheet 的三個高度：露出輸入框一行、半高、全高。BottomSheet 的最高一格就是它自己的 height，
 * 所以用「目前這一格」當 height、比它低的當 snapPoints；使用者在範圍內可以拖，要更高時用標題列的按鈕或聚焦輸入框。
 */
const SHEET_STOPS = ['120px', '50%', '92%'] as const;

function useIsNarrow(): boolean {
  const [narrow, setNarrow] = useState(() => window.matchMedia(NARROW_QUERY).matches);
  useEffect(() => {
    const mql = window.matchMedia(NARROW_QUERY);
    const on = () => setNarrow(mql.matches);
    mql.addEventListener('change', on);
    return () => mql.removeEventListener('change', on);
  }, []);
  return narrow;
}

interface BoardToolsProps {
  board: BoardState;
  setBoard: Dispatch<SetStateAction<BoardState>>;
  chart: ChartDto;
  reveal: ReturnType<typeof useReveal>;
}

/** 盤上方一列：兩個開關、四化圖例（四個色點加字）、安星順序的兩個動作。安星進度只給報讀器 */
function BoardTools({board, setBoard, chart, reveal}: BoardToolsProps) {
  const current = reveal.steps[Math.max(reveal.state.step, 0)]!;
  return (
    <div className="board-tools">
      <Switch label="三方四正" size="sm" value={board.sanfang !== null} onChange={() => setBoard((s) => toggleSanfang(s, chart))} />
      <Switch label="四化路徑" size="sm" value={board.sihuaPath !== null} onChange={() => setBoard((s) => toggleSihuaPath(s, chart))} />
      <ul className="legend" aria-label="四化圖例">
        {SIHUA.map((h) => (
          <li key={h.id}>
            <span className="legend-dot" data-sihua={h.id} aria-hidden="true" />
            {sihuaName(h.id)}
          </li>
        ))}
      </ul>
      <p className="visually-hidden" aria-live="polite">
        {reveal.state.playing ? `第 ${Math.max(reveal.state.step, 0) + 1}／${reveal.steps.length} 步　${current.title}：${current.detail}` : ''}
      </p>
      {reveal.state.playing ? (
        <Button label="跳過" size="sm" variant="ghost" onClick={reveal.skip} />
      ) : (
        <Button label="重播安星順序" size="sm" variant="ghost" onClick={reveal.replay} />
      )}
    </div>
  );
}

interface TalkColumnProps {
  session: ChartSession;
  board: BoardState;
  setBoard: Dispatch<SetStateAction<BoardState>>;
  view: LayerView;
  detailBranch: BranchId;
  /** 標題列右側的動作：桌機是收合，手機是展開／縮小 sheet */
  action?: {label: string; onClick: () => void; testId?: string};
}

/** 解讀欄的內容：頂部是聚焦宮位的詳情（窄盤隱藏雜曜時它是唯一的完整清單），其下是對話。 */
function TalkColumn({session, board, setBoard, view, detailBranch, action}: TalkColumnProps) {
  return (
    <div className="talk-column">
      <div className="talk-head">
        <Heading level={2} id="talk-heading">
          AI 解讀
        </Heading>
        {action && <Button label={action.label} size="sm" variant="ghost" {...(action.testId ? {'data-testid': action.testId} : {})} onClick={action.onClick} />}
      </div>
      <PalaceDetail chart={session.chart} branch={detailBranch} layer={view} />
      <div className="talk-body">
        <TalkSection session={session} board={board} setBoard={setBoard} />
      </div>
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
  const pendingIds = new Set(reveal.steps.filter((_, i) => i > reveal.state.step).map((s) => s.id));
  const detailBranch = board.focusPalace === null ? chart.palaces.find((p) => p.isMing)!.branch : branchOf(chart, board.focusPalace);
  const narrow = useIsNarrow();
  const rz = useResizable({defaultSize: 440, minSize: 320, maxSize: 640, collapsible: true});
  const [sheetOpen, setSheetOpen] = useState(true);
  const [stop, setStop] = useState(0);

  const onSelectLayer = (layer: BoardTimeLayer) => setBoard((s) => selectTimeLayer(s, layer, chart, timeLayers));

  const stage = (
    <div className="chart-stage">
      <BoardTools board={board} setBoard={setBoard} chart={chart} reveal={reveal} />
      <div className="chart-board">
        <ChartBoard
          chart={chart}
          view={view}
          state={board}
          onFocusPalace={(p) => setBoard((s) => focusPalace(s, p))}
          isPending={(id) => pendingIds.has(id)}
          center={<BoardCenter chart={chart} timeLayers={timeLayers} request={request} nickname={nickname} />}
        />
      </div>
      <MarksCaption chart={chart} view={view} state={board} />
      <TimeAxis chart={chart} timeLayers={timeLayers} layer={board.timeLayer} onSelect={onSelectLayer} />
      <p className="visually-hidden" aria-live="polite">
        {view.kind === 'active' ? view.summary : view.kind === 'none' ? view.message : '本命盤'}
      </p>
    </div>
  );

  return (
    <div className="page chart-page" data-narrow={narrow || undefined}>
      <h1 className="visually-hidden">命盤與解讀</h1>
      {narrow ? (
        <>
          {stage}
          {sheetOpen ? (
            <BottomSheet
              isOpen
              onOpenChange={setSheetOpen}
              label="AI 解讀"
              height={SHEET_STOPS[stop]!}
              hasScrim={false}
              {...(stop > 0 ? {snapPoints: SHEET_STOPS.slice(0, stop)} : {})}
              padding={4}
            >
              <div onFocusCapture={(e) => (e.target as HTMLElement).closest('[contenteditable], input, textarea') && setStop(SHEET_STOPS.length - 1)}>
                <TalkColumn
                  session={session}
                  board={board}
                  setBoard={setBoard}
                  view={view}
                  detailBranch={detailBranch}
                  action={{label: stop === SHEET_STOPS.length - 1 ? '縮小' : '展開', onClick: () => setStop((i) => (i === SHEET_STOPS.length - 1 ? 0 : i + 1))}}
                />
              </div>
            </BottomSheet>
          ) : (
            <div className="sheet-reopen">
              <Button label="AI 解讀" variant="primary" onClick={() => setSheetOpen(true)} />
            </div>
          )}
        </>
      ) : (
        <Layout
          height="auto"
          content={
            <div className="chart-main" data-folded={rz.isCollapsed || undefined}>
              {rz.isCollapsed && (
                <div className="talk-unfold">
                  <Button label="展開解讀" size="sm" variant="ghost" data-testid={TID.talkFold} onClick={rz.expand} />
                </div>
              )}
              {stage}
            </div>
          }
          end={
            <LayoutPanel resizable={rz} label="AI 解讀" padding={0}>
              <div className="chart-talk" aria-labelledby="talk-heading" role="region" inert={rz.isCollapsed || undefined}>
                <TalkColumn session={session} board={board} setBoard={setBoard} view={view} detailBranch={detailBranch} action={{label: '收合', onClick: rz.collapse, testId: TID.talkFold}} />
              </div>
            </LayoutPanel>
          }
        />
      )}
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
