// 十二宮命盤。輸入是 @ziwei/contracts 的 DTO；顯示文字一律經 labels.ts 從 @ziwei/domain 取。
//
// 版面（DESIGN.md「命盤的視覺語言」）：4×4 固定地支位置，中央 2×2 放命盤資訊。每格固定家具：
//   左上 宮名與命／身標記 · 中間 星曜（主星、輔煞、雜曜三層）· 左下 大限歲數 · 右下 宮干支
// 時間層（大限、流年）的命宮與四化畫在格子上方一層（data-layer-ming 與 .star-layer-sihua），不改格子本身的顏色。
import {useMemo, useState} from 'react';
import type {KeyboardEvent} from 'react';
import type {ChartDto, ChartPalaceDto, ChartStarDto} from '@ziwei/contracts';
import type {BranchId, SihuaId, StarId} from '@ziwei/domain';
import {displayedBrightness} from './brightness';
import {branchName, ganzhiName, palaceFullName, palaceName, sihuaFullName, sihuaName, starName} from './labels';
import type {LayerView} from './time-layers';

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
}

function StarItem({star, tier, layerSihua, layerPrefix, isBorrowed = false}: StarProps) {
  const brightness = displayedBrightness(star);
  return (
    <li className={`star star-${tier}`} data-borrowed={isBorrowed || undefined}>
      <span className="star-name">{starName(star.id)}</span>
      {brightness !== null && <span className="star-brightness">{brightness}</span>}
      {star.natalSihua !== null && (
        <span className={`star-sihua sihua-${star.natalSihua}`} title={`生年${sihuaFullName(star.natalSihua)}`}>
          {sihuaName(star.natalSihua)}
        </span>
      )}
      {layerSihua !== undefined && (
        <span className={`star-sihua star-layer-sihua sihua-${layerSihua}`} title={`${layerPrefix}${sihuaFullName(layerSihua)}`}>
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
  onSelect: (b: BranchId) => void;
  onMove: (from: BranchId, key: string) => void;
}

function PalaceCell({chart, palace, view, layerSihua, isSelected, onSelect, onMove}: PalaceCellProps) {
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
      style={{gridColumn: pos.col, gridRow: pos.row}}
      tabIndex={0}
      aria-label={palaceSpeech(chart, palace, view, layerSihua)}
      aria-current={isSelected ? 'true' : undefined}
      data-branch={palace.branch}
      data-ming={palace.isMing || undefined}
      data-layer-ming={isLayerMing || undefined}
      onFocus={() => onSelect(palace.branch)}
      onClick={() => onSelect(palace.branch)}
      onKeyDown={onKeyDown}
    >
      <header className="palace-head" aria-hidden="true">
        <span className="palace-name">{palaceName(chart.palaceNaming, palace.palace)}</span>
        {palace.isShen && <span className="palace-tag">身宮</span>}
        {isLayerMing && view.kind === 'active' && <span className="palace-tag palace-tag-layer">{view.mingLabel}</span>}
      </header>
      <div className="palace-stars" aria-hidden="true">
        {palace.majorStars.length > 0 ? (
          <ul className="star-row star-row-major">
            {palace.majorStars.map((s) => (
              <StarItem key={s.id} star={s} tier="major" layerSihua={layerSihua.get(s.id)} layerPrefix={prefix} />
            ))}
          </ul>
        ) : (
          <div className="palace-borrowed">
            <span className="borrowed-tag">空宮・借{borrowed ? branchName(borrowed.branch) : ''}</span>
            {borrowed && (
              <ul className="star-row star-row-major">
                {borrowed.majorStars.map((s) => (
                  <StarItem key={s.id} star={s} tier="major" layerSihua={layerSihua.get(s.id)} layerPrefix={prefix} isBorrowed />
                ))}
              </ul>
            )}
          </div>
        )}
        {palace.auxStars.length > 0 && (
          <ul className="star-row star-row-aux">
            {palace.auxStars.map((s) => (
              <StarItem key={s.id} star={s} tier="aux" layerSihua={layerSihua.get(s.id)} layerPrefix={prefix} />
            ))}
          </ul>
        )}
        {palace.miscStars.length > 0 && (
          <ul className="star-row star-row-misc">
            {palace.miscStars.map((s) => (
              <StarItem key={s.id} star={s} tier="misc" layerSihua={layerSihua.get(s.id)} layerPrefix={prefix} />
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
  /** 選取的宮位改變時通知（宮位詳情用）；不給就只在盤內記住 */
  onSelect?: (b: BranchId) => void;
}

export function ChartBoard({chart, view, center, onSelect}: ChartBoardProps) {
  const ming = chart.palaces.find((p) => p.isMing);
  const [selected, setSelected] = useState<BranchId>(ming?.branch ?? 'yin');
  const layerSihua = useMemo(() => layerSihuaByStar(view), [view]);
  const select = (b: BranchId) => {
    setSelected(b);
    onSelect?.(b);
  };
  const move = (from: BranchId, key: string) => {
    const to = neighbor(from, key);
    if (to) document.querySelector<HTMLElement>(`.palace[data-branch="${to}"]`)?.focus();
  };
  return (
    <figure className="board" aria-labelledby="board-caption">
      <figcaption id="board-caption" className="visually-hidden">
        十二宮命盤。每一宮可以用 Tab 或方向鍵聚焦，聚焦後下方顯示這一宮的完整星曜。
      </figcaption>
      <div className="board-grid">
        {chart.palaces.map((p) => (
          <PalaceCell
            key={p.branch}
            chart={chart}
            palace={p}
            view={view}
            layerSihua={layerSihua}
            isSelected={selected === p.branch}
            onSelect={select}
            onMove={move}
          />
        ))}
        <div className="board-center">{center}</div>
      </div>
    </figure>
  );
}
