// 十二宮命盤。輸入是 @ziwei/contracts 的 DTO；顯示文字一律經 labels.ts 從 @ziwei/domain 取。
//
// 版面（DESIGN.md「命盤的視覺語言」）：4×4 固定地支位置，中央 2×2 放命盤資訊。每格固定家具：
//   左上 宮名與命／身標記 · 中間 星曜（主星、輔煞、雜曜三層）· 左下 大限歲數 · 右下 宮干支
// 時間層（大限、流年）的命宮與四化畫在格子上方一層（data-layer-ming 與 .star-layer-sihua），不改格子本身的顏色。
//
// 水墨（P6-W5）：格子沒有填色，界格與外框是墨線；主星的墨色依亮度（brightness.ts 的對應表）。
// 連線、暈染都在 BoardOverlay 的 SVG 裡，畫在文字底下。AI 註記（state.annotations）＝花青暈染＋編號墨點；
// 新落的註記帶 data-fresh，使用者聚焦、點選或滑過那一宮之後才「乾」。使用者自己的聚焦（aria-current）是濃墨細框，不用花青。
import {useId, useMemo, useRef, useState} from 'react';
import type {KeyboardEvent} from 'react';
import type {ChartDto, ChartPalaceDto, ChartStarDto} from '@ziwei/contracts';
import type {BranchId, PalaceId, SihuaId, StarId} from '@ziwei/domain';
import {displayedBrightness, starInk, starInkDark} from './brightness';
import {branchName, ganzhiName, palaceFullName, palaceName, sihuaFullName, sihuaName, starName} from './labels';
import type {LayerView} from './time-layers';
import {BoardOverlay} from './BoardOverlay';
import {defaultBoardState, focusPalace} from './board-state';
import type {BoardState} from './board-state';
import {sanfangOf} from './relations';
import {starStep} from './reveal';
import type {RevealStepId} from './reveal';
import {TID, tid} from '../testids';

/**
 * 十二地支在 4×4 盤面上的固定位置（巳午未申在上排，寅在左下，順時針）。
 * 這是盤面慣例，與哪一宮落在哪裡無關。
 */
export const BRANCH_CELLS: Readonly<Record<BranchId, {col: number; row: number}>> = {
  si: {col: 1, row: 1},
  wu: {col: 2, row: 1},
  wei: {col: 3, row: 1},
  shen: {col: 4, row: 1},
  you: {col: 4, row: 2},
  xu: {col: 4, row: 3},
  hai: {col: 4, row: 4},
  zi: {col: 3, row: 4},
  chou: {col: 2, row: 4},
  yin: {col: 1, row: 4},
  mao: {col: 1, row: 3},
  chen: {col: 1, row: 2},
};

/** 方向鍵在盤面上移動焦點：依格位找上下左右最近的一格（中央 2×2 不是宮位，直接跳過） */
function neighbor(from: BranchId, key: string): BranchId | null {
  const d = {ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0]}[key];
  if (!d) return null;
  const pos = BRANCH_CELLS[from];
  for (let step = 1; step <= 3; step++) {
    const col = pos.col + d[0]! * step;
    const row = pos.row + d[1]! * step;
    const hit = (Object.keys(BRANCH_CELLS) as BranchId[]).find((b) => BRANCH_CELLS[b].col === col && BRANCH_CELLS[b].row === row);
    if (hit) return hit;
  }
  return null;
}

/** 時間層四化：星 id → 這一層的四化（一顆星至多一個） */
function layerSihuaByStar(view: LayerView): ReadonlyMap<StarId, SihuaId> {
  if (view.kind !== 'active') return new Map();
  return new Map(view.transforms.map((t) => [t.star, t.sihua]));
}

interface StarProps {
  star: ChartStarDto;
  tier: 'major' | 'aux' | 'misc';
  layerSihua: SihuaId | undefined;
  layerPrefix: string;
  isBorrowed?: boolean;
  /** 安星順序播放中：這顆星所屬的步驟還沒到 */
  isPending: (step: RevealStepId) => boolean;
  /** 同一步內的出場順序（宮序），錯開出現 */
  order: number;
}

function StarItem({star, tier, layerSihua, layerPrefix, isBorrowed = false, isPending, order}: StarProps) {
  const brightness = displayedBrightness(star);
  return (
    <li
      className={`star star-${tier}`}
      data-testid={TID.star}
      data-tier={tier}
      data-star={star.id}
      data-borrowed={isBorrowed || undefined}
      data-ink={starInk(star, tier, isBorrowed)}
      data-ink-dark={starInkDark(tier, isBorrowed) ?? undefined}
      data-reveal={isPending(starStep(tier, star.id)) ? 'pending' : undefined}
      style={{'--reveal-order': order} as React.CSSProperties}
    >
      <span className="star-name" data-testid={TID.starName}>{starName(star.id)}</span>
      {brightness !== null && <span className="star-brightness">{brightness}</span>}
      {star.natalSihua !== null && (
        <span className={`star-sihua sihua-${star.natalSihua}`} data-testid={TID.starSihua} title={`生年${sihuaFullName(star.natalSihua)}`}>
          {sihuaName(star.natalSihua)}
        </span>
      )}
      {layerSihua !== undefined && (
        <span key={layerPrefix} className={`star-sihua star-layer-sihua sihua-${layerSihua}`} data-testid={TID.starLayerSihua} title={`${layerPrefix}${sihuaFullName(layerSihua)}`}>
          {layerPrefix}
          {sihuaName(layerSihua)}
        </span>
      )}
    </li>
  );
}

/** 一顆星的口語描述（aria-label 用）：「紫微，廟，生年化祿」 */
function starSpeech(star: ChartStarDto, layerSihua: SihuaId | undefined, layerPrefix: string): string {
  const parts = [starName(star.id)];
  const b = displayedBrightness(star);
  if (b !== null) parts.push(b);
  if (star.natalSihua !== null) parts.push(`生年${sihuaFullName(star.natalSihua)}`);
  if (layerSihua !== undefined) parts.push(`${layerPrefix}${sihuaFullName(layerSihua)}`);
  return parts.join('，');
}

/** 宮位的 aria-label：宮名、干支、命身與時間層標記、主星（空宮說明借自哪一宮） */
export function palaceSpeech(chart: ChartDto, palace: ChartPalaceDto, view: LayerView, layerSihua: ReadonlyMap<StarId, SihuaId>): string {
  const prefix = view.kind === 'active' ? view.prefix : '';
  const parts = [palaceFullName(chart.palaceNaming, palace.palace), ganzhiName(palace.stem, palace.branch)];
  if (palace.isShen) parts.push('身宮在此');
  if (view.kind === 'active' && view.palaceBranch === palace.branch) parts.push(view.mingLabel);
  const speak = (stars: readonly ChartStarDto[]) => stars.map((s) => starSpeech(s, layerSihua.get(s.id), prefix)).join('；');
  if (palace.majorStars.length > 0) {
    parts.push(`主星：${speak(palace.majorStars)}`);
  } else {
    const from = palace.borrowedFromBranch === null ? null : chart.palaces.find((p) => p.branch === palace.borrowedFromBranch);
    parts.push(from ? `空宮，借對宮${branchName(from.branch)}宮主星：${speak(from.majorStars)}` : '空宮');
  }
  parts.push(`大限 ${palace.decadal.startAge} 到 ${palace.decadal.endAge} 歲`);
  return parts.join('。');
}

interface PalaceCellProps {
  chart: ChartDto;
  palace: ChartPalaceDto;
  view: LayerView;
  layerSihua: ReadonlyMap<StarId, SihuaId>;
  isSelected: boolean;
  /** 盤面唯一的 Tab 停駐點（roving tabindex）：聚焦的宮，沒有聚焦時是命宮 */
  isTabStop: boolean;
  /** 三方四正中的角色；不在三方四正裡是 undefined */
  sanfangRole: 'self' | 'trine' | 'opposite' | undefined;
  isPending: (step: RevealStepId) => boolean;
  order: number;
  /** AI 註記：編號（從 1 起）與是否新落；沒有註記是 null */
  annotation: {n: number; fresh: boolean} | null;
  /** 註記說明（給輔助技術）的元素 id；aria-label 本身不動，用 aria-describedby 補 */
  annotationDescId: string;
  onSelect: (b: BranchId) => void;
  onMove: (from: BranchId, key: string) => void;
  /** 使用者看過這一宮（滑過、聚焦、點選）：新落的註記轉乾 */
  onSeen: (b: BranchId) => void;
}

function PalaceCell({chart, palace, view, layerSihua, isSelected, isTabStop, sanfangRole, isPending, order, annotation, annotationDescId, onSelect, onMove, onSeen}: PalaceCellProps) {
  const pos = BRANCH_CELLS[palace.branch];
  const prefix = view.kind === 'active' ? view.prefix : '';
  const isLayerMing = view.kind === 'active' && view.palaceBranch === palace.branch;
  const borrowed = palace.isEmpty && palace.borrowedFromBranch !== null ? chart.palaces.find((p) => p.branch === palace.borrowedFromBranch) : undefined;
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key.startsWith('Arrow')) {
      e.preventDefault();
      onMove(palace.branch, e.key);
    }
  };
  return (
    <section
      className="palace"
      data-testid={TID.palace}
      tabIndex={isTabStop ? 0 : -1}
      aria-label={palaceSpeech(chart, palace, view, layerSihua)}
      aria-current={isSelected ? 'true' : undefined}
      data-branch={palace.branch}
      data-ming={palace.isMing || undefined}
      data-layer-ming={isLayerMing || undefined}
      data-sanfang={sanfangRole}
      data-annotation={annotation?.n}
      data-fresh={annotation?.fresh || undefined}
      aria-describedby={annotation ? annotationDescId : undefined}
      style={{gridColumn: pos.col, gridRow: pos.row, '--reveal-order': order} as React.CSSProperties}
      onFocus={() => {
        onSeen(palace.branch);
        onSelect(palace.branch);
      }}
      onClick={() => {
        onSeen(palace.branch);
        onSelect(palace.branch);
      }}
      onPointerEnter={() => onSeen(palace.branch)}
      onKeyDown={onKeyDown}
    >
      <header className="palace-head" data-testid={TID.palaceHead} aria-hidden="true" data-reveal={isPending('frame') ? 'pending' : undefined}>
        <span className="palace-name" data-testid={TID.palaceName}>{palaceName(chart.palaceNaming, palace.palace)}</span>
        {palace.isShen && <span className="palace-tag" data-testid={TID.palaceTag}>身宮</span>}
        {isLayerMing && view.kind === 'active' && (
          <span key={view.layer} className="palace-tag palace-tag-layer">
            {view.mingLabel}
          </span>
        )}
        {annotation && (
          <span className="palace-anno" data-testid={TID.annotationMark} data-fresh={annotation.fresh || undefined}>
            {annotation.n}
          </span>
        )}
      </header>
      {annotation && (
        <span id={annotationDescId} className="visually-hidden">
          AI 註記第 {annotation.n} 處
        </span>
      )}
      <div className="palace-stars" aria-hidden="true">
        {palace.majorStars.length > 0 ? (
          <ul className="star-row star-row-major">
            {palace.majorStars.map((s) => (
              <StarItem key={s.id} star={s} tier="major" layerSihua={layerSihua.get(s.id)} layerPrefix={prefix} isPending={isPending} order={order} />
            ))}
          </ul>
        ) : (
          <div className="palace-borrowed">
            <span className="borrowed-tag" data-testid={TID.borrowedTag} data-reveal={isPending('major') ? 'pending' : undefined}>空宮・借{borrowed ? branchName(borrowed.branch) : ''}</span>
            {borrowed && (
              <ul className="star-row star-row-major">
                {borrowed.majorStars.map((s) => (
                  <StarItem key={s.id} star={s} tier="major" layerSihua={layerSihua.get(s.id)} layerPrefix={prefix} isBorrowed isPending={isPending} order={order} />
                ))}
              </ul>
            )}
          </div>
        )}
        {palace.auxStars.length > 0 && (
          <ul className="star-row star-row-aux">
            {palace.auxStars.map((s) => (
              <StarItem key={s.id} star={s} tier="aux" layerSihua={layerSihua.get(s.id)} layerPrefix={prefix} isPending={isPending} order={order} />
            ))}
          </ul>
        )}
        {palace.miscStars.length > 0 && (
          <ul className="star-row star-row-misc">
            {palace.miscStars.map((s) => (
              <StarItem key={s.id} star={s} tier="misc" layerSihua={layerSihua.get(s.id)} layerPrefix={prefix} isPending={isPending} order={order} />
            ))}
          </ul>
        )}
      </div>
      <footer className="palace-foot" aria-hidden="true">
        <span className="palace-decadal">
          {palace.decadal.startAge}–{palace.decadal.endAge}
        </span>
        <span className="palace-ganzhi">{ganzhiName(palace.stem, palace.branch)}</span>
      </footer>
    </section>
  );
}

interface ChartBoardProps {
  chart: ChartDto;
  view: LayerView;
  /** 中央 2×2 的內容（五行局、四柱、出生資料回顯） */
  center: React.ReactNode;
  /**
   * 視覺狀態（聚焦宮位、四化路徑、三方四正；時間層由 view 帶入）。形狀同 AG-UI 共享狀態，見 board-state.ts。
   * 不給就由盤內自己記住聚焦（測試與只看盤的場合）。
   */
  state?: BoardState;
  /** 使用者聚焦（點選、Tab、方向鍵）某一宮 */
  onFocusPalace?: (p: PalaceId) => void;
  /** 安星順序播放中，哪些步驟還沒到；不給＝全部顯示 */
  isPending?: (step: RevealStepId) => boolean;
}

const NEVER_PENDING = () => false;

export function ChartBoard({chart, view, center, state: controlled, onFocusPalace, isPending = NEVER_PENDING}: ChartBoardProps) {
  const [local, setLocal] = useState<BoardState>(() => defaultBoardState(chart));
  const state = controlled ?? local;
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');

  // AI 註記的乾濕：這一組註記裡使用者已經看過的宮。註記換了一組時，新加入的宮是濕的，留下來的維持原狀
  //（在 render 中依註記內容調整，不等 effect，換組的第一個畫面就是對的）
  const annotations = state.annotations ?? [];
  const annoKey = annotations.join(',');
  const [dry, setDry] = useState<{key: string; seen: ReadonlySet<PalaceId>}>(() => ({key: annoKey, seen: new Set()}));
  let seen = dry.seen;
  if (dry.key !== annoKey) {
    seen = new Set([...dry.seen].filter((p) => annotations.includes(p)));
    setDry({key: annoKey, seen});
  }
  const markSeen = (b: BranchId) => {
    const p = chart.palaces.find((x) => x.branch === b)!.palace;
    if (!annotations.includes(p) || seen.has(p)) return;
    setDry((d) => (d.key === annoKey ? {key: annoKey, seen: new Set([...d.seen, p])} : d));
  };
  const annotationOf = (p: PalaceId) => {
    const i = annotations.indexOf(p);
    return i < 0 ? null : {n: i + 1, fresh: !seen.has(p)};
  };
  const gridRef = useRef<HTMLDivElement>(null);
  const layerSihua = useMemo(() => layerSihuaByStar(view), [view]);
  const focusedBranch = state.focusPalace === null ? null : (chart.palaces.find((p) => p.palace === state.focusPalace)?.branch ?? null);
  // 十二宮只佔一個 Tab 停駐點，宮與宮之間用方向鍵移動：不然從排盤工具到對話要按 12 次 Tab（P4-5 鍵盤走查）
  const tabStopBranch = focusedBranch ?? chart.palaces.find((p) => p.isMing)!.branch;
  const sf = state.sanfang === null ? null : sanfangOf(chart, chart.palaces.find((p) => p.palace === state.sanfang)!.branch);
  const roleOf = (b: BranchId) => (sf === null ? undefined : sf.self === b ? 'self' : sf.opposite === b ? 'opposite' : sf.trines.includes(b) ? 'trine' : undefined);
  const select = (b: BranchId) => {
    const p = chart.palaces.find((x) => x.branch === b)!.palace;
    if (controlled) onFocusPalace?.(p);
    else setLocal((s) => focusPalace(s, p));
  };
  const move = (from: BranchId, key: string) => {
    const to = neighbor(from, key);
    if (to) gridRef.current?.querySelector<HTMLElement>(`${tid(TID.palace)}[data-branch="${to}"]`)?.focus();
  };
  return (
    <figure className="board" data-testid={TID.board} aria-labelledby="board-caption" data-sanfang-on={sf !== null || undefined}>
      <figcaption id="board-caption" className="visually-hidden">
        十二宮命盤。用 Tab 進入命盤，再用方向鍵在宮位間移動；聚焦後下方顯示這一宮的完整星曜。
      </figcaption>
      <div className="board-grid" ref={gridRef}>
        {chart.palaces.map((p, i) => (
          <PalaceCell
            key={p.branch}
            chart={chart}
            palace={p}
            view={view}
            layerSihua={layerSihua}
            isSelected={focusedBranch === p.branch}
            isTabStop={tabStopBranch === p.branch}
            sanfangRole={roleOf(p.branch)}
            isPending={isPending}
            order={i}
            annotation={annotationOf(p.palace)}
            annotationDescId={`${uid}-anno-${p.branch}`}
            onSelect={select}
            onMove={move}
            onSeen={markSeen}
          />
        ))}
        <div className="board-center">{center}</div>
        <BoardOverlay
          chart={chart}
          view={view}
          state={state}
          annotations={annotations.map((p) => ({branch: chart.palaces.find((x) => x.palace === p)!.branch, fresh: !seen.has(p)}))}
        />
      </div>
    </figure>
  );
}
