import {useCallback, useEffect, useLayoutEffect, useRef, useState} from 'react';
import type {ComponentProps, CSSProperties, Dispatch, RefObject, SetStateAction} from 'react';
import {BottomSheet} from '@astryxdesign/core/BottomSheet';
import {Button} from '@astryxdesign/core/Button';
import {Heading} from '@astryxdesign/core/Heading';
import {Layout, LayoutPanel} from '@astryxdesign/core/Layout';
import {ResizeHandle, useResizable} from '@astryxdesign/core/Resizable';
import {Text} from '@astryxdesign/core/Text';
import {SIHUA} from '@ziwei/domain';
import type {BranchId, PalaceId} from '@ziwei/domain';
import {BoardCenter} from '../chart/BoardCenter';
import {ChartBoard} from '../chart/ChartBoard';
import {PalaceDetail} from '../chart/PalaceDetail';
import {TimeAxis} from '../chart/TimeAxis';
import {SHEET_QUERY} from '../chart/layout-query';
import {palaceFullName, sihuaName, starName, stemName} from '../chart/labels';
import {applyUserUpdate, branchOf, defaultBoardState, focusPalace, resolveLayerView, selectTimeLayer, toggleSanfang, toggleSihuaPath} from '../chart/board-state';
import type {BoardState, BoardTimeLayer} from '../chart/board-state';
import {sanfangOf} from '../chart/relations';
import {MOVER_LABEL, pointerLine} from '../chart/pointer';
import {chartRevealKey, useReveal} from '../chart/reveal';
import {sihuaPathView} from '../chart/sihua-path';
import type {ChartSession} from '../chart-session';
import type {ChartDto, TimeLayersDto} from '@ziwei/contracts';
import type {LayerView} from '../chart/time-layers';
import {useChartSession} from '../chart-session';
import {ChatComposerBar} from '../agent/ChatPanel';
import {PeekBar, SaveBar, TalkPanel, TalkSection, TalkTabs, TalkTextSizeMenu, scrollerOf} from '../agent/TalkSection';
import {TalkProvider, useTalk} from '../agent/TalkProvider';
import {OverviewPanel} from '../overview/OverviewPanel';
import {sectionPanelId} from '../a2ui/overview';
import {SavedChartLoader} from './SavedChartLoader';
import {useRouter} from '../router';
import {useAuth} from '../account/auth';
import {TID, tid} from '../testids';

/** 三方四正與四化路徑的說明：點亮了哪幾宮、線從哪裡畫到哪裡；資料缺的部分明白寫出來（只給報讀器，盤上看得到線） */
function MarksCaption({chart, view, state}: {chart: ChartDto; view: LayerView; state: BoardState}) {
  const name = (b: BranchId) => palaceFullName(chart.palaceNaming, chart.palaces.find((p) => p.branch === b)!.palace);
  const sf = state.sanfang === null ? null : sanfangOf(chart, branchOf(chart, state.sanfang));
  const path = sihuaPathView(chart, view, state.sihuaPath);
  const layerName = view.kind === 'active' ? `${view.mingLabel.replace('命宮', '')}四化（${stemName(view.stem)}干）` : '生年四化';
  return (
    <div className="marks-caption visually-hidden" data-testid={TID.marksCaption}>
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

interface BoardPointerProps {
  chart: ChartDto;
  timeLayers: TimeLayersDto;
  view: LayerView;
  state: BoardState;
}

/**
 * 盤邊一行（P7-W8）：最近一次盤面變化是誰動的、動了什麼。AI 動的是花青、使用者動的是濃墨（chart-page.css）。
 * 與三方四正／四化路徑的說明共用同一個 aria-live：一次變化只報一次。使用者自己移動聚焦時不報（宮格本身已經會被讀出來），
 * 但畫面上照樣寫出來。
 */
function BoardPointer({chart, timeLayers, view, state}: BoardPointerProps) {
  const line = pointerLine(chart, timeLayers, state);
  const quietFocus = line !== null && line.by === 'user' && line.kind === 'focus';
  return (
    <div className="board-pointer-live" aria-live="polite">
      <p className="board-pointer" data-testid={TID.boardPointer} data-by={line?.by} data-kind={line?.kind} aria-hidden={quietFocus || undefined}>
        {line && (
          <span key={line.seq} className="board-pointer-step">
            <span className="board-pointer-who">{MOVER_LABEL[line.by]}</span>
            <span className="board-pointer-text">{line.text}</span>
          </span>
        )}
      </p>
      <MarksCaption chart={chart} view={view} state={state} />
    </div>
  );
}

/** sheet 版面（兩欄條件的反面，唯一決定點在 chart/layout-query.ts，CSS 逐字同一串）：解讀改成底部 sheet */
const NARROW_QUERY = SHEET_QUERY;

/**
 * 手機 sheet 的三個高度：收起、半高、全高。BottomSheet 的最高一格就是它自己的 height，
 * 所以用「目前這一格」當 height、比它低的當 snapPoints；使用者在範圍內可以拖，要更高時用標題列的按鈕或聚焦輸入框。
 * 收起＝把手（sheet 內容上緣的留白 24px）加 PeekBar 一列（44px 觸控目標＋上下氣），共 76px（W2-1 由 64 加高：64 放不下 44px 的按鈕），不露出半截內容；頁面底部留同樣高度（--sheet-peek），
 * 時間軸捲得到 sheet 上方。全高＝視窗扣掉頁首，頂端停在導覽列下方。
 */
const SHEET_PEEK = '76px';
/**
 * 半高＝視窗一半，但不低於 SHEET_HALF_MIN_PX（W2-2）：sheet 內三層（頂：標題列加大分頁、底：輸入框）本身就約 SHEET_CHROME_PX 高，
 * 320×568 特大字級的一半是 284px，中間面板只剩一行被切；380px 起面板至少放得下幾行（量值見 e2e a13）。
 */
const SHEET_HALF_MIN_PX = 380;
const SHEET_HALF = `max(50dvh, ${SHEET_HALF_MIN_PX}px)`;
/**
 * 低矮視窗（高 < SHEET_LOW_VIEWPORT_PX，例如橫向手機 844×390）不給半高這一格，收起之後直接全高：
 * 半高 195px 扣掉頂與輸入框，中間面板高度是 0（W2-2 巡檢實測）；全高（視窗扣頁首）是這種視窗唯一讀得了解讀的高度。
 * 500 的由來：半高下限 380px 在 500 高時蓋住 76%，再矮就是半高等於全高，不如不要多這一格。
 */
const SHEET_LOW_VIEWPORT_PX = 500;
const sheetFull = (navHeight: number): string => `calc(100dvh - ${navHeight}px)`;
/** 各格 sheet 實際蓋住視窗底部多少（px）。半高對視窗高度算 */
const sheetCoverPx = (stop: number, vh: number): number => (stop === 0 ? parseFloat(SHEET_PEEK) : Math.max(vh * 0.5, SHEET_HALF_MIN_PX));
/** 頁底要留多少空間，盤才捲得到 sheet 上方（CSS 的 --sheet-space） */
const sheetSpace = (stop: number): string => (stop === 0 ? SHEET_PEEK : SHEET_HALF);
/** 選中的宮與 sheet 上緣之間留的空隙 */
const SHEET_GAP_PX = 12;

/**
 * 手機（A0 審計 O9）：sheet 停在收起或半高時，把選中的宮捲到 sheet 上緣之上、完整露出來。
 * 全高時盤整個被蓋住，不動（使用者在讀 sheet，不搶捲動位置）。宮比可見區還高時以宮的上緣為準。
 */
function useKeepPalaceAboveSheet(narrow: boolean, stop: number, fullStop: number, branch: BranchId): void {
  useEffect(() => {
    if (!narrow || stop === fullStop) return;
    const cell = document.querySelector<HTMLElement>(`${tid(TID.palace)}[data-branch="${branch}"]`);
    if (cell === null) return;
    // 等 sheet 換到新高度、頁底留白生效後再量
    const raf = requestAnimationFrame(() => {
      const r = cell.getBoundingClientRect();
      const sheetTop = window.innerHeight - sheetCoverPx(stop, window.innerHeight);
      const below = r.bottom + SHEET_GAP_PX - sheetTop;
      const above = SHEET_GAP_PX - r.top;
      const dy = above > 0 ? -above : below > 0 ? Math.min(below, r.top - SHEET_GAP_PX) : 0;
      if (dy === 0) return;
      // 一律瞬間捲（W3-2a）：sheet 是一幀跳到半高，頁面若 smooth 捲 330ms，被點的宮會先被蓋住再慢慢捲上來
      window.scrollBy({top: dy, behavior: 'auto'});
    });
    return () => cancelAnimationFrame(raf);
  }, [narrow, stop, fullStop, branch]);
}

/**
 * 螢幕鍵盤（P8 W2-1）：回傳鍵盤蓋住視窗底部多少 px，0＝沒有鍵盤。
 * 為什麼自己量：Astryx BottomSheet 的鍵盤處理只在 height="tall" 時啟用，這裡的 sheet 高度是自己的三格（字串），那套不會動；
 * 而 Android Chrome 預設鍵盤只縮 visualViewport、不縮版面視窗（dvh 不變），固定在底部的 sheet 底緣會留在鍵盤後面。
 * 做法：量 visualViewport，把差額寫進 --kb-inset；輸入框 sticky 的 bottom 與欄底內距吃它，輸入框就停在鍵盤上緣。
 * 縮放（scale > 1）時 visualViewport 也會變小，乘回 scale 才不會誤判；小於 80px 的差額當成瀏覽器工具列，不是鍵盤。
 * 瀏覽器若把版面視窗一起縮（interactive-widget=resizes-content 或桌機視窗縮小），innerHeight 與 visualViewport 同步，差額是 0，這裡不動作。
 */
const KEYBOARD_MIN_PX = 80;
function useKeyboardInset(enabled: boolean): number {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!enabled || !vv) {
      setInset(0);
      return;
    }
    const measure = () => {
      const covered = window.innerHeight - vv.height * vv.scale - vv.offsetTop;
      setInset(covered >= KEYBOARD_MIN_PX ? Math.round(covered) : 0);
    };
    measure();
    vv.addEventListener('resize', measure);
    vv.addEventListener('scroll', measure);
    return () => {
      vv.removeEventListener('resize', measure);
      vv.removeEventListener('scroll', measure);
    };
  }, [enabled]);
  return inset;
}

/**
 * 手機 sheet 內只有一個捲動容器（BottomSheet 自己的捲動區，實測：內容不溢出時 scrollHeight = clientHeight，不捲）。
 * 欄要撐滿它：內容少的時候輸入框也停在 sheet 底端，而不是浮在中間。量法＝捲動區可視高度扣掉內容區的上內距（下內距由欄用負 margin 吃掉），
 * 隨捲動區（sheet 換高度、鍵盤）縮放。只設最小高度，內容多的時候照常往下長、由捲動區捲。
 */
function useFillScroller(ref: RefObject<HTMLElement | null>, enabled: boolean): void {
  useLayoutEffect(() => {
    const col = ref.current;
    const sc = enabled && col ? scrollerOf(col.parentElement ?? col) : null;
    if (!col || !sc) return;
    const fit = () => {
      const px = (el: Element | null, prop: 'paddingTop' | 'paddingBottom') => (el ? parseFloat(getComputedStyle(el)[prop]) : 0);
      const content = sc.firstElementChild;
      // 內容區的下內距讓欄吃掉（負的 margin）：否則捲到底時輸入框的自然位置比 sticky 的位置高一個內距，會跳一下
      const padBottom = px(content, 'paddingBottom');
      col.style.marginBlockEnd = `${-padBottom}px`;
      col.style.minBlockSize = `${Math.max(0, sc.clientHeight - px(sc, 'paddingTop') - px(sc, 'paddingBottom') - px(content, 'paddingTop'))}px`;
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(sc);
    return () => {
      ro.disconnect();
      col.style.minBlockSize = '';
      col.style.marginBlockEnd = '';
    };
  }, [ref, enabled]);
}

/** 頁首（role=banner）的高度：手機上導覽會折成兩行，高度跟著字級與寬度變。桌機用它算左欄高度（--banner-h），手機用它算 sheet 全高 */
function useBannerHeight(): number {
  const [h, setH] = useState(0);
  useEffect(() => {
    const el = document.querySelector('header');
    if (el === null) return;
    const ro = new ResizeObserver(() => setH(el.getBoundingClientRect().height));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return h;
}

/**
 * 桌機解讀欄的預設寬度：視窗寬的 27%，夾在 340–480px（P7-W4）。盤要橫向占滿左欄，固定 440 在 1280 寬時盤只剩一半；
 * 340 仍放得下約 20 個中文字一行。
 */
function talkDefaultWidth(): number {
  return Math.round(Math.min(480, Math.max(340, window.innerWidth * 0.27)));
}

/** 解讀欄寬度的下限：340 的預設寬再窄一點仍放得下約 18 個中文字一行 */
const TALK_MIN_WIDTH = 320;
/**
 * 解讀欄拉到最寬時，左欄的盤至少要有的邊長。盤的邊長是 min(欄寬, 100dvh - --chart-chrome 12.5rem)：
 * 矮視窗（600px 高，筆電縮放或橫放的小平板常見）下 600 - 200 = 400，欄寬低於它盤就會被擠成比高度還小的方塊、字糊在一起。
 */
const MIN_BOARD_PX = 400;
/** 左欄盤以外的橫向固定占用：頁面左右留白、左欄右緣 16、解讀欄左內距 20、分隔線與把手熱區，量到約 96，取 100 */
const TALK_CHROME_PX = 100;
/** .chart-page 的 max-width（120rem）：視窗比它寬時，多出來的是左右留白，不是欄寬可以用的空間 */
const PAGE_MAX_PX = 1920;
/** 滑鼠停上去的說明。ResizeHandle 的型別沒開放 title，但它會把其餘屬性展開到根 div，所以用物件展開帶進去 */
const TALK_RESIZE_HINT = {title: '拖曳調整寬度，按兩下回到預設'} as object;
/** localStorage 鍵（Astryx 會加 astryx-resizable: 前綴）：記住寬度與收合狀態 */
export const TALK_AUTOSAVE_ID = 'ziwei-talk-width';

/**
 * 時間軸的自然寬度（W1-7 實量 @1280：.time-segments scrollWidth 626 > 可用 516，最後兩宮被捲到看不見）：
 * 十三段（童限＋十二宮）各 minmax(3rem, 1fr) ＝ 13 × 48 ＋ 邊框與取整 4（量到 scrollWidth 628）；左側本命／大限／流年欄 4rem ＝ 64；兩者間距 12。
 * 以 16px 為 1rem（使用者放大根字級時需求更大，那時橫向捲動兜底）。
 */
const TIME_AXIS_NATURAL_PX = 13 * 48 + 4 + 64 + 12;
/** 左欄（.chart-main）比時間軸多出的左右內距，量到 16 */
const CHART_MAIN_PAD_PX = 16;
/** 欄寬加上左欄以外的橫向占用（頁面左右留白、分隔線與熱區）：實量 1280 寬 640 欄 → 左欄 608，1280 − 640 − 608 = 32 */
const STAGE_SIDE_PX = 32;
/** 視窗太窄、放不下完整時間軸時，欄至少還留這麼多可拖的範圍（此時時間軸靠橫向捲動兜底，仍可捲到每一宮） */
const TALK_RESIZE_ROOM_PX = 400;

/**
 * 解讀欄的上限：max(640px, 50vw)，但
 * ① 永遠讓盤保有 MIN_BOARD_PX；
 * ② 拖到上限時左欄放得下完整時間軸（十二宮都看得到），除非視窗窄到連這都做不到，那時退到 TALK_RESIZE_ROOM_PX 保留可拖範圍。
 * 下限 TALK_MIN_WIDTH。
 */
export function talkMaxWidth(viewportWidth: number): number {
  const page = Math.min(viewportWidth, PAGE_MAX_PX);
  const wanted = Math.max(640, viewportWidth * 0.5);
  const keepBoard = page - MIN_BOARD_PX - TALK_CHROME_PX;
  const keepAxis = Math.max(TALK_RESIZE_ROOM_PX, page - TIME_AXIS_NATURAL_PX - CHART_MAIN_PAD_PX - STAGE_SIDE_PX);
  return Math.round(Math.max(TALK_MIN_WIDTH, Math.min(wanted, keepBoard, keepAxis)));
}

function useViewportWidth(): number {
  const [w, setW] = useState(() => window.innerWidth);
  useEffect(() => {
    const on = () => setW(window.innerWidth);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return w;
}

function useViewportHeight(): number {
  const [h, setH] = useState(() => window.innerHeight);
  useEffect(() => {
    const on = () => setH(window.innerHeight);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return h;
}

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
  timeLayers: TimeLayersDto;
  view: LayerView;
  reveal: ReturnType<typeof useReveal>;
}

/**
 * 盤上的開關：文字本身就是開關，開著時字下一條墨線（與導覽列「目前頁」同一個文法），不畫 iOS 式的藥丸。
 * 原生 button 加 role=switch：空白鍵與 Enter 都會切換，名稱就是字本身。
 */
function InkSwitch({label, hint, on, onToggle}: {label: string; hint: string; on: boolean; onToggle: () => void}) {
  // hint 是滑鼠停上去的說明，也是報讀器的描述（A0 審計 W3：名詞本身對新手沒有解釋）；名稱仍是字本身
  return (
    <button type="button" role="switch" aria-checked={on} className="ink-switch" title={hint} onClick={onToggle}>
      {label}
    </button>
  );
}

/** 盤上方一列：兩個開關、四化圖例（四個色點加字）、盤邊一行（誰動了盤）、安星順序的兩個動作。安星進度只給報讀器 */
function BoardTools({board, setBoard, chart, timeLayers, view, reveal}: BoardToolsProps) {
  const current = reveal.steps[Math.max(reveal.state.step, 0)]!;
  return (
    <div className="board-tools">
      <InkSwitch label="三方四正" hint="選中的宮，加上它的對宮與兩個三合宮" on={board.sanfang !== null} onToggle={() => setBoard((s) => toggleSanfang(s, chart))} />
      <InkSwitch label="四化路徑" hint="從選中的宮畫出祿、權、科、忌落在哪一宮" on={board.sihuaPath !== null} onToggle={() => setBoard((s) => toggleSihuaPath(s, chart))} />
      <ul className="legend" aria-label="四化圖例">
        <li aria-hidden="true">四化：</li>
        {SIHUA.map((h) => (
          <li key={h.id}>
            <span className="legend-dot" data-sihua={h.id} aria-hidden="true" />
            {sihuaName(h.id)}
          </li>
        ))}
      </ul>
      <BoardPointer chart={chart} timeLayers={timeLayers} view={view} state={board} />
      <p className="visually-hidden" aria-live="polite">
        {reveal.state.playing ? `第 ${Math.max(reveal.state.step, 0) + 1}／${reveal.steps.length} 步　${current.title}：${current.detail}` : ''}
      </p>
      {/* 播放中的「跳過動畫」在盤上（中宮下緣，A0 審計 O6：原本在這一列右端不顯眼） */}
      {!reveal.state.playing && <Button label="重看排盤過程" size="sm" variant="ghost" onClick={reveal.replay} />}
    </div>
  );
}

interface TalkColumnProps {
  session: ChartSession;
  board: BoardState;
  setBoard: Dispatch<SetStateAction<BoardState>>;
  view: LayerView;
  detailBranch: BranchId;
  /** 標題列右側的動作：桌機是收起，手機是展開／收起 sheet（同一件事全站只用「展開」「收起」，A0 審計 W4） */
  action?: {label: string; onClick: () => void; testId?: string};
  /** 手機 sheet：peek＝收起那一格（只畫 PeekBar）；onOpen＝升到半高。桌機不給 */
  sheet?: {peek: boolean; onOpen: () => void};
}

/** 盤：使用者點了宮，解讀欄切到「看解讀＞宮位」。只有這條路徑會切；AI 指盤與段標題聚焦都不經過這裡（不搶使用者正在看的分頁） */
function TalkAwareBoard({onFocusPalace, ...rest}: ComponentProps<typeof ChartBoard>) {
  const {showPalace} = useTalk();
  return (
    <ChartBoard
      {...rest}
      onFocusPalace={(p) => {
        onFocusPalace?.(p);
        showPalace();
      }}
    />
  );
}

/**
 * 解讀欄（P8 W1-2）：直向三層——頂（標題列與大分頁）／中（目前分頁的面板，欄內唯一的捲動容器）／底（輸入框，永遠看得到）。
 * 「看解讀」面板是逐項看盤（八格段落格，最後一格「宮位」是聚焦宮位的詳情）；「問 AI」面板是對話。
 * 跨兩欄/sheet 斷點、手機 sheet 收掉再打開時這一層會卸載重掛；狀態都在上一層的 TalkProvider，這裡不放任何會發請求的 state。
 */
function TalkColumn({session, board, setBoard, view, detailBranch, action, sheet}: TalkColumnProps) {
  const {textSize, palaceSeq} = useTalk();
  const ref = useRef<HTMLDivElement>(null);
  const peek = sheet?.peek === true;
  useFillScroller(ref, sheet !== undefined && !peek);
  // 手機：每次點宮都把宮位詳情的頂端捲到固定的頂層（標題列與大分頁，sticky）正下方。唯一的捲動容器是 sheet 的捲動區。
  // 不能只捲回頂端：半高時可視範圍只剩約 240px，頂端是保存列與段落格，詳情在可視範圍外（W2-1 主線截圖實測）。
  useEffect(() => {
    if (palaceSeq === 0 || !sheet || peek || !ref.current) return;
    const sc = scrollerOf(ref.current.parentElement ?? ref.current);
    const panel = document.getElementById(sectionPanelId('palace'));
    if (!sc || !panel) return;
    const top = ref.current.querySelector<HTMLElement>(tid(TID.talkTop));
    // 低矮視窗的頂不黏（position: static，隨內容捲走），沒有蓋住東西，不用讓出高度
    const covered = top && getComputedStyle(top).position === 'sticky' ? top.getBoundingClientRect().bottom - sc.getBoundingClientRect().top : 0;
    sc.scrollTop += panel.getBoundingClientRect().top - sc.getBoundingClientRect().top - Math.max(0, covered);
  }, [palaceSeq]);
  if (sheet && peek && action) {
    return (
      <div className="talk-column" data-peek="" ref={ref}>
        <PeekBar session={session} onOpen={sheet.onOpen} expand={action} />
      </div>
    );
  }
  return (
    <div className="talk-column" ref={ref}>
      <div className="talk-scale" data-testid={TID.talkScale} data-text-size={textSize}>
        <div className="talk-top" data-testid={TID.talkTop}>
          <div className="talk-head">
            <Heading level={2} id="talk-heading">
              AI 解讀
            </Heading>
            <div className="talk-head-actions">
              <TalkTextSizeMenu />
              {action && <Button label={action.label} size="sm" variant="ghost" {...(action.testId ? {'data-testid': action.testId} : {})} onClick={action.onClick} />}
            </div>
          </div>
          <TalkTabs />
        </div>
        <SaveBar session={session} />
        <TalkPanel panel="read">
          <OverviewPanel session={session} board={board} setBoard={setBoard} palace={<PalaceDetail chart={session.chart} branch={detailBranch} layer={view} />} />
        </TalkPanel>
        <TalkPanel panel="ask">
          <TalkSection session={session} />
        </TalkPanel>
        <ChatComposerBar />
      </div>
    </div>
  );
}

function ChartView({session}: {session: ChartSession}) {
  const {hasSeenReveal, markRevealSeen} = useChartSession();
  const {chart, timeLayers, request, nickname} = session;
  const [board, setBoardRaw] = useState<BoardState>(() => defaultBoardState(chart));
  // 畫面上所有入口都經過這裡：沒標過誰動的變化一律算使用者動的；AI 的變化在 use-agent-chat 先標了 'ai'（board-state.ts 的 applyUserUpdate）
  const setBoard: Dispatch<SetStateAction<BoardState>> = useCallback((u) => setBoardRaw((s) => applyUserUpdate(s, u)), []);
  const key = chartRevealKey(chart);
  const markSeen = useCallback(() => markRevealSeen(key), [markRevealSeen, key]);
  const reveal = useReveal(chart, hasSeenReveal(key), markSeen);
  const view = resolveLayerView(board.timeLayer, timeLayers);
  const pendingIds = new Set(reveal.steps.filter((_, i) => i > reveal.state.step).map((s) => s.id));
  const detailBranch = board.focusPalace === null ? chart.palaces.find((p) => p.isMing)!.branch : branchOf(chart, board.focusPalace);
  const narrow = useIsNarrow();
  const viewportWidth = useViewportWidth();
  const talkMax = talkMaxWidth(viewportWidth);
  const rz = useResizable({defaultSize: Math.min(talkDefaultWidth(), talkMax), minSize: TALK_MIN_WIDTH, maxSize: talkMax, collapsible: true, autoSaveId: TALK_AUTOSAVE_ID});
  // Astryx 的按兩下是收合／展開；這裡改成回到預設寬（收合鈕另有「收起」）
  const resetTalkWidth = useCallback(() => rz.resize(Math.min(talkDefaultWidth(), talkMaxWidth(window.innerWidth))), [rz]);
  const [sheetOpen, setSheetOpen] = useState(true);
  const [rawStop, setStop] = useState(0);
  const bannerHeight = useBannerHeight();
  // 低矮視窗只有收起與全高兩格（見 SHEET_LOW_VIEWPORT_PX）；視窗在兩種高度間變動時，目前這格夾回範圍內
  const lowViewport = useViewportHeight() < SHEET_LOW_VIEWPORT_PX;
  const sheetStops = lowViewport ? [SHEET_PEEK, sheetFull(bannerHeight)] : [SHEET_PEEK, SHEET_HALF, sheetFull(bannerHeight)];
  const fullStop = sheetStops.length - 1;
  const stop = Math.min(rawStop, fullStop);
  useKeepPalaceAboveSheet(narrow, stop, fullStop, detailBranch);
  const keyboardInset = useKeyboardInset(narrow);
  const openHalf = useCallback(() => setStop((i) => (i === 0 ? 1 : i)), []);
  // 手機點宮：sheet 升到半高；切到「宮位」格由 TalkAwareBoard 的 showPalace 管，捲回頂端由 TalkColumn 管
  const onFocusPalace = (p: PalaceId) => {
    setBoard((s) => focusPalace(s, p));
    if (!narrow) return;
    setSheetOpen(true);
    openHalf();
  };

  const onSelectLayer = (layer: BoardTimeLayer) => setBoard((s) => selectTimeLayer(s, layer, chart, timeLayers));

  const stage = (
    <div className="chart-stage">
      <BoardTools board={board} setBoard={setBoard} chart={chart} timeLayers={timeLayers} view={view} reveal={reveal} />
      <div className="chart-board">
        <TalkAwareBoard
          chart={chart}
          view={view}
          state={board}
          onFocusPalace={onFocusPalace}
          isPending={(id) => pendingIds.has(id)}
          center={
            <>
              <BoardCenter chart={chart} timeLayers={timeLayers} request={request} nickname={nickname} />
              {reveal.state.playing && (
                <div className="reveal-skip">
                  <Button label="跳過動畫" size="lg" variant="ghost" onClick={reveal.skip} />
                </div>
              )}
            </>
          }
        />
      </div>
      <TimeAxis chart={chart} timeLayers={timeLayers} layer={board.timeLayer} onSelect={onSelectLayer} />
      <p className="visually-hidden" aria-live="polite">
        {view.kind === 'active' ? view.summary : view.kind === 'none' ? view.message : '本命盤'}
      </p>
    </div>
  );

  return (
    // TalkProvider 在桌機欄／手機 sheet 分支之上（P8 W1-1）：分支互換時總覽的生成、對話與草稿不跟著卸載
    <TalkProvider session={session} board={board} setBoard={setBoard}>
      <div className="page chart-page" data-narrow={narrow || undefined} data-low={(narrow && lowViewport) || undefined} data-kb={keyboardInset > 0 || undefined} style={{'--sheet-peek': SHEET_PEEK, '--sheet-space': sheetSpace(stop), '--kb-inset': `${keyboardInset}px`, ...(bannerHeight > 0 ? {'--banner-h': `${bannerHeight}px`} : {})} as CSSProperties}>
        <h1 className="visually-hidden">命盤與解讀</h1>
        {narrow ? (
          <>
            {stage}
            {sheetOpen ? (
              <BottomSheet
                isOpen
                onOpenChange={setSheetOpen}
                label="AI 解讀"
                height={sheetStops[stop]!}
                hasScrim={false}
                {...(stop > 0 ? {snapPoints: sheetStops.slice(0, stop)} : {})}
                padding={4}
              >
                {/* 輸入框或名稱欄聚焦：升到全高，才不會整個被螢幕鍵盤蓋住（鍵盤在半高 sheet 的位置） */}
                <div onFocusCapture={(e) => (e.target as HTMLElement).closest('[contenteditable], input, textarea') && setStop(fullStop)}>
                  <TalkColumn
                    session={session}
                    board={board}
                    setBoard={setBoard}
                    view={view}
                    detailBranch={detailBranch}
                    action={{label: stop === fullStop ? '收起' : '展開', onClick: () => setStop((i) => (Math.min(i, fullStop) === fullStop ? 0 : Math.min(i, fullStop) + 1))}}
                    sheet={{peek: stop === 0, onOpen: openHalf}}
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
                    <Button label="展開 AI 解讀" size="sm" variant="ghost" data-testid={TID.talkFold} onClick={rz.expand} />
                  </div>
                )}
                {stage}
              </div>
            }
            end={
              <>
                {/* Astryx 的 LayoutPanel 只管寬度、不畫把手（實測整頁 0 個 separator）：把手要自己放在盤與欄之間。
                    isReversed：欄在右邊，往左拖是變寬。把手本身 0 寬，熱區 16px；視覺是 .talk-grip（靜止就看得到） */}
                <ResizeHandle
                  resizable={rz}
                  isReversed
                  label="調整解讀欄寬度"
                  {...TALK_RESIZE_HINT}
                  {...(rz.isCollapsed ? {} : {'aria-valuetext': `解讀欄寬 ${Math.round(Math.min(Math.max(rz.size, TALK_MIN_WIDTH), talkMax))} px`})}
                  className="talk-resize"
                  data-testid={TID.talkResize}
                  onDoubleClick={resetTalkWidth}
                >
                  <span className="talk-grip" aria-hidden="true" />
                </ResizeHandle>
                <LayoutPanel resizable={rz} label="AI 解讀" padding={0}>
                  <div className="chart-talk" aria-labelledby="talk-heading" role="complementary" inert={rz.isCollapsed || undefined}>
                    <TalkColumn session={session} board={board} setBoard={setBoard} view={view} detailBranch={detailBranch} action={{label: '收起', onClick: rz.collapse, testId: TID.talkFold}} />
                  </div>
                </LayoutPanel>
              </>
            }
          />
        )}
      </div>
    </TalkProvider>
  );
}

/**
 * 還沒有命盤（A0 審計 O11、W1）：「去排盤」是主要按鈕；已登入的人另有「我的命盤」，打開保存過的盤。
 * 登入狀態還在查或查不到時不放第二個入口（不猜）。
 */
function EmptyChart() {
  const {auth} = useAuth();
  return (
    <div className="page page-narrow chart-empty">
      <Heading level={1}>命盤與解讀</Heading>
      <Text color="secondary" display="block">
        這裡還沒有命盤。先去排一張；排好的盤只留在這個分頁，重新整理就會不見。
      </Text>
      <div className="chart-empty-actions">
        {/* 有 href 的 Button 是連結（經 LinkProvider 走站內路由），外觀是按鈕 */}
        <Button label="去排盤" variant="primary" href="/" />
        {auth.kind === 'signed-in' && <Button label="我的命盤" variant="ghost" href="/account" />}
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
  if (session === null) return <EmptyChart />;
  // 換一張盤就整個重來（視覺狀態、安星順序、總覽與對話都屬於那張盤）
  return <ChartView key={chartRevealKey(session.chart)} session={session} />;
}
