// 命盤的註記層（P6-W5）：一個蓋住整盤的 <svg>，畫在宮格文字的**底下**（z-index 低於宮格，宮格沒有填色）。
// 由下到上：AI 註記的花青暈染 → 三方四正的乾筆連線 → 四化路徑的設色筆觸與落點圓 → 時間層命宮的外框 → AI 指盤的花青外框。
// 「語義在 SVG，裝飾在 shader」：這些線與暈染都是看了才懂盤的東西，W8 的 shader 只能疊在同一位置當裝飾。
// 座標是 CSS px（svg 不設 viewBox，使用者座標＝px），由 measure() 量宮格與星名的外框。
//
// 動效只有「落下、暈開、乾掉」三種，只動 transform、opacity：外框以 translate＋scale 滑到新的命宮（線寬用
// non-scaling-stroke 保持不變）；四化線以 scaleX 拉到長度，起點或終點改變時 transform 過渡過去（可中斷）；
// 暈染從宮中心暈開，使用者看過後淡下來（乾）。時間與曲線全部取 Astryx 的 --duration-*／--ease-*；
// reduced-motion 時過渡與動畫都歸零（responsive.css），直接出現。
//
// AI 指盤（P7-W8）：最近一步是 AI 動的（state.move.by）時，聚焦的宮多一圈花青外框，跟時間層外框同一個手法滑到新的宮；
// 使用者自己的聚焦仍是宮格的濃墨細框（board.css 依 svg 的 data-mover 二選一，不會兩個框同時出現）。
// fx 能力閘門不成立時，「盤在動」就靠這個外框與時間層外框的滑動；fx 在時另有暈墨與掃過（fx/engine.ts）。
//
// 四化線從起點宮的**邊上**出發（W4 交接：從宮中心出發會穿過起點宮自己的星名）：起點是「宮中心往落點的方向」
// 碰到宮格外框的那一點，那裡放一個空心的設色小環當起筆；落點在起點宮自己裡面時才從中心出發。
import {useId, useLayoutEffect, useRef, useState} from 'react';
import type {CSSProperties} from 'react';
import type {BranchId, SihuaId, StarId} from '@ziwei/domain';
import type {ChartDto} from '@ziwei/contracts';
import {branchOf, layerMingBranch} from './board-state';
import type {BoardState} from './board-state';
import {sanfangOf} from './relations';
import {laneOf, lineBetween, sihuaPathView, stopOutside} from './sihua-path';
import type {Box, LineGeometry, Point} from './sihua-path';
import type {LayerView} from './time-layers';
import {TID, tid} from '../testids';
import {exposeBoard} from '../fx/bus';

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Geometry {
  cells: Partial<Record<BranchId, Rect>>;
  /** 星名的外框（`${branch}:${star}`）；格內沒顯示（窄螢幕的雜曜）就沒有，改用格子中心 */
  stars: Record<string, Box>;
  /** 線的落點與星名之間留的空隙（px）：主題的 --spacing-2 */
  gap: number;
}

/** 把長度變數（rem 或 px）換成 px；讀不到就回 0（落點貼著星名外框，仍不壓字中心） */
function lengthPx(el: HTMLElement, name: string): number {
  const raw = getComputedStyle(el).getPropertyValue(name).trim();
  const m = /^([\d.]+)(rem|px)$/.exec(raw);
  if (!m) return 0;
  return m[2] === 'rem' ? Number(m[1]) * parseFloat(getComputedStyle(document.documentElement).fontSize) : Number(m[1]);
}

const center = (r: Rect): Point => ({x: r.x + r.w / 2, y: r.y + r.h / 2});

function measure(grid: HTMLElement): Geometry {
  const base = grid.getBoundingClientRect();
  const cells: Geometry['cells'] = {};
  const stars: Geometry['stars'] = {};
  for (const el of grid.querySelectorAll<HTMLElement>(`${tid(TID.palace)}[data-branch]`)) {
    const r = el.getBoundingClientRect();
    const b = el.dataset.branch as BranchId;
    cells[b] = {x: r.left - base.left, y: r.top - base.top, w: r.width, h: r.height};
    for (const s of el.querySelectorAll<HTMLElement>(`${tid(TID.star)}[data-star]:not([data-borrowed]) ${tid(TID.starName)}`)) {
      const sr = s.getBoundingClientRect();
      if (sr.width === 0) continue;
      stars[`${b}:${s.closest<HTMLElement>(tid(TID.star))!.dataset.star}`] = {x: sr.left - base.left + sr.width / 2, y: sr.top - base.top + sr.height / 2, hw: sr.width / 2, hh: sr.height / 2};
    }
  }
  return {cells, stars, gap: lengthPx(grid, '--spacing-2')};
}

const px = (n: number) => `${n.toFixed(1)}px`;

/** 時間層命宮外框的線寬（px）。外框是 1×1 的 rect 以 scale 拉成格子大小，所以內縮半個線寬才不被格線蓋住 */
const FRAME_STROKE = 3;
/** AI 指盤外框內縮多少（px）：落在時間層命宮外框（3px）的內側，同一格兩個框都看得到 */
const AI_FRAME_INSET = FRAME_STROKE + 2;

function trackStyle(g: LineGeometry, extra: Record<string, string | number>): CSSProperties {
  return {'--x': px(g.x), '--y': px(g.y), '--a': `${g.angle.toFixed(2)}deg`, '--len': g.length.toFixed(1), ...extra} as CSSProperties;
}

/** AI 註記：哪一宮、是否新落（還沒被使用者看過） */
export interface OverlayAnnotation {
  branch: BranchId;
  fresh: boolean;
}

interface BoardOverlayProps {
  chart: ChartDto;
  view: LayerView;
  state: BoardState;
  /** AI 註記（順序即編號；ChartBoard 依 state.annotations 與乾濕狀態算好） */
  annotations: readonly OverlayAnnotation[];
}

export function BoardOverlay({chart, view, state, annotations}: BoardOverlayProps) {
  // 量的是 svg 的父元素（.board-grid）。不從父元件傳 ref 進來：子元件的 layout effect 比父元素的 ref 先執行，
  // 第一次掛載時父元素的 ref 還是 null，ResizeObserver 會掛不上（P6-W5 寫測試時發現）
  const svgRef = useRef<SVGSVGElement>(null);
  const [geo, setGeo] = useState<Geometry | null>(null);
  const [resizeTick, setResizeTick] = useState(0);
  const angles = useRef(new Map<SihuaId, number>());
  // 同一頁可能有兩張盤：filter 與漸層的 id 要唯一（useId 的冒號、書名號不能放進 url(#…)）
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const dryId = `${uid}-dry`;
  const washId = `${uid}-wash`;

  useLayoutEffect(() => {
    const grid = svgRef.current?.parentElement;
    if (!grid || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setResizeTick((n) => n + 1));
    ro.observe(grid);
    return () => ro.disconnect();
  }, []);

  // 版面在狀態改變後才確定（四化標籤、註記編號會改變格內排版），所以每次狀態改變都重新量一次
  useLayoutEffect(() => {
    const grid = svgRef.current?.parentElement;
    if (grid) setGeo(measure(grid));
  }, [chart, view, state, annotations.length, resizeTick]);

  // fx 層的幾何出口（P6-W8）：同一份 measure() 結果與註記交給 src/fx。fx 沒載入（閘門不成立）時只是存著。
  // P7-W8 加上聚焦（誰動的）與時間層：fx 比對前後，聚焦換了就在那一格暈墨、時間層換了就從舊命宮掃到新命宮
  const focusBranch = state.focusPalace === null ? null : branchOf(chart, state.focusPalace);
  const mover = state.move?.by ?? null;
  const layerMing = layerMingBranch(chart, view);
  const layerKey = JSON.stringify(state.timeLayer);
  const layerKind = view.kind === 'active' ? view.layer : view.kind;
  useLayoutEffect(() => {
    const svg = svgRef.current;
    if (!svg || !geo) return;
    exposeBoard(svg, {
      cells: geo.cells,
      annotations,
      focus: focusBranch === null ? null : {branch: focusBranch, by: mover},
      layer: {kind: layerKind, mingBranch: layerMing, key: layerKey},
    });
    return () => exposeBoard(svg, null);
  }, [geo, annotations, focusBranch, mover, layerMing, layerKey, layerKind]);

  // 還沒量到之前只放一張空的 svg（要先有它，才量得到它的父元素）
  if (geo === null) return <svg ref={svgRef} className="board-overlay" aria-hidden="true" focusable="false" data-mover={mover ?? undefined} />;

  // 時間層命宮的外框：本命時停在命宮但看不見，切到大限時從命宮滑過去
  const mingBranch = layerMingBranch(chart, view) ?? branchOf(chart, chart.palaces.find((p) => p.isMing)!.palace);
  const mingRect = geo.cells[mingBranch];

  const path = sihuaPathView(chart, view, state.sihuaPath);
  const fromRect = path ? geo.cells[path.from] : undefined;
  const drawn = path && fromRect ? path.segments.filter((s): s is typeof s & {to: BranchId} => s.to !== null) : [];

  const sf = state.sanfang === null ? null : sanfangOf(chart, branchOf(chart, state.sanfang));
  const sfLines: [BranchId, BranchId][] = sf ? [[sf.self, sf.trines[0]], [sf.trines[0], sf.trines[1]], [sf.trines[1], sf.self], [sf.self, sf.opposite]] : [];

  const starPoint = (from: Point, b: BranchId, star: StarId): Point => {
    const box = geo.stars[`${b}:${star}`];
    return box ? stopOutside(from, box, geo.gap) : center(geo.cells[b]!);
  };
  /** 起筆：從起點宮中心往 toward 走，碰到宮格外框的那一點（見檔頭） */
  const edgeOf = (r: Rect, toward: Point): Point => stopOutside(toward, {x: r.x + r.w / 2, y: r.y + r.h / 2, hw: r.w / 2, hh: r.h / 2}, 0);
  const focusRect = focusBranch === null ? undefined : geo.cells[focusBranch];

  return (
    <svg ref={svgRef} className="board-overlay" aria-hidden="true" focusable="false" data-mover={mover ?? undefined}>
      <defs>
        {/* 乾筆：線的邊緣以雜訊位移打毛。用 userSpaceOnUse 的整盤範圍：水平或垂直線的外框高度是 0，預設的濾鏡範圍會把線裁掉 */}
        <filter id={dryId} filterUnits="userSpaceOnUse" x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves={2} seed={7} result="grain" />
          <feDisplacementMap in="SourceGraphic" in2="grain" scale={5} xChannelSelector="R" yChannelSelector="G" />
        </filter>
        {/* 花青暈染：中心偏左一點，邊緣化開（草圖 r2-pick 的 .anno） */}
        <radialGradient id={washId} cx="0.46" cy="0.52" r="0.62">
          <stop offset="0" className="wash-stop" />
          <stop offset="0.58" className="wash-stop" stopOpacity={0.42} />
          <stop offset="0.8" className="wash-stop" stopOpacity={0} />
        </radialGradient>
      </defs>

      <g className="anno-layer">
        {annotations.map((a) => {
          const r = geo.cells[a.branch];
          if (!r) return null;
          return (
            <rect
              key={a.branch}
              className="anno-wash"
              data-testid={TID.annotationWash}
              data-branch={a.branch}
              data-fresh={a.fresh || undefined}
              x={r.x}
              y={r.y}
              width={r.w}
              height={r.h}
              fill={`url(#${washId})`}
            />
          );
        })}
      </g>

      {sf && (
        <g key={sf.self} className="sanfang-lines" filter={`url(#${dryId})`}>
          {sfLines.map(([a, b], i) => {
            const ra = geo.cells[a];
            const rb = geo.cells[b];
            if (!ra || !rb) return null;
            const p = center(ra);
            const q = center(rb);
            return <line key={i} className="sanfang-line" data-testid={TID.sanfangLine} data-kind={i === 3 ? 'opposite' : 'trine'} x1={p.x} y1={p.y} x2={q.x} y2={q.y} />;
          })}
        </g>
      )}

      {drawn.map((s) => {
        const i = path!.segments.indexOf(s);
        const mid = center(fromRect!);
        const land = starPoint(mid, s.to, s.star);
        // 落點在別宮：從起點宮的邊上起筆；落在起點宮自己裡面才從中心出發
        const from = s.to === path!.from ? mid : edgeOf(fromRect!, land);
        const g = lineBetween(from, land, angles.current.get(s.sihua));
        angles.current.set(s.sihua, g.angle);
        const style = trackStyle(g, {'--lane': laneOf(i, path!.segments.length), '--i': i});
        return (
          <g key={s.sihua} className={`sihua-track sihua-${s.sihua}`} data-self={g.length === 0 || undefined}>
            <line className="sihua-line" data-testid={TID.sihuaLine} x1={0} y1={0} x2={1} y2={0} vectorEffect="non-scaling-stroke" style={style} />
            <circle className="sihua-start" r={3} style={style} />
            <circle className="sihua-node" r={4} style={style} />
          </g>
        );
      })}

      {mingRect && (
        <rect
          className="layer-ming-frame"
          data-visible={view.kind === 'active' || undefined}
          x={0}
          y={0}
          width={1}
          height={1}
          vectorEffect="non-scaling-stroke"
          strokeWidth={FRAME_STROKE}
          style={
            {
              '--x': px(mingRect.x + FRAME_STROKE / 2),
              '--y': px(mingRect.y + FRAME_STROKE / 2),
              '--w': Math.max(mingRect.w - FRAME_STROKE, 0).toFixed(1),
              '--h': Math.max(mingRect.h - FRAME_STROKE, 0).toFixed(1),
            } as CSSProperties
          }
        />
      )}

      {focusRect && (
        <rect
          className="ai-focus-frame"
          data-testid={TID.aiFocusFrame}
          data-visible={mover === 'ai' || undefined}
          x={0}
          y={0}
          width={1}
          height={1}
          vectorEffect="non-scaling-stroke"
          style={
            {
              '--x': px(focusRect.x + AI_FRAME_INSET),
              '--y': px(focusRect.y + AI_FRAME_INSET),
              '--w': Math.max(focusRect.w - 2 * AI_FRAME_INSET, 0).toFixed(1),
              '--h': Math.max(focusRect.h - 2 * AI_FRAME_INSET, 0).toFixed(1),
            } as CSSProperties
          }
        />
      )}
    </svg>
  );
}
