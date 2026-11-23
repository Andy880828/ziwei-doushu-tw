// 命盤上方的註記層：時間層命宮的外框、四化路徑、三方四正的等壓線。全部畫在宮格上方，不改宮格本身（DESIGN.md「地形與註記分層」）。
//
// 動畫只動 transform 與 opacity：外框以 translate 移到新的命宮；四化線是一條 1px 寬的線以 scaleX 拉到長度，
// 起點或終點改變時 transform 過渡過去（可中斷、從目前位置接著走）；三方四正只淡入。
// 時間與曲線全部取 Astryx 的 --duration-*／--ease-*（index.css）。reduced-motion 時過渡與動畫都歸零，只換狀態。
import {useLayoutEffect, useRef, useState} from 'react';
import type {CSSProperties, RefObject} from 'react';
import type {BranchId, SihuaId, StarId} from '@ziwei/domain';
import type {ChartDto} from '@ziwei/contracts';
import {branchOf, layerMingBranch} from './board-state';
import type {BoardState} from './board-state';
import {sanfangOf} from './relations';
import {laneOf, lineBetween, sihuaPathView} from './sihua-path';
import type {LineGeometry, Point} from './sihua-path';
import type {LayerView} from './time-layers';

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Geometry {
  cells: Partial<Record<BranchId, Rect>>;
  /** 星的位置（`${branch}:${star}`）；格內沒顯示（窄螢幕的雜曜）就沒有，改用格子中心 */
  stars: Record<string, Point>;
}

const center = (r: Rect): Point => ({x: r.x + r.w / 2, y: r.y + r.h / 2});

function measure(grid: HTMLElement): Geometry {
  const base = grid.getBoundingClientRect();
  const cells: Geometry['cells'] = {};
  const stars: Geometry['stars'] = {};
  for (const el of grid.querySelectorAll<HTMLElement>('.palace[data-branch]')) {
    const r = el.getBoundingClientRect();
    const b = el.dataset.branch as BranchId;
    cells[b] = {x: r.left - base.left, y: r.top - base.top, w: r.width, h: r.height};
    for (const s of el.querySelectorAll<HTMLElement>('.star[data-star]:not([data-borrowed]) .star-name')) {
      const sr = s.getBoundingClientRect();
      if (sr.width === 0) continue;
      stars[`${b}:${s.closest<HTMLElement>('.star')!.dataset.star}`] = {x: sr.left - base.left + sr.width / 2, y: sr.top - base.top + sr.height / 2};
    }
  }
  return {cells, stars};
}

const px = (n: number) => `${n.toFixed(1)}px`;

function lineStyle(g: LineGeometry, extra: Record<string, string | number>): CSSProperties {
  return {'--x': px(g.x), '--y': px(g.y), '--a': `${g.angle.toFixed(2)}deg`, '--len': g.length.toFixed(1), ...extra} as CSSProperties;
}

interface BoardOverlayProps {
  chart: ChartDto;
  view: LayerView;
  state: BoardState;
  gridRef: RefObject<HTMLElement | null>;
}

export function BoardOverlay({chart, view, state, gridRef}: BoardOverlayProps) {
  const [geo, setGeo] = useState<Geometry | null>(null);
  const [resizeTick, setResizeTick] = useState(0);
  const angles = useRef(new Map<SihuaId, number>());

  useLayoutEffect(() => {
    const grid = gridRef.current;
    if (!grid || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setResizeTick((n) => n + 1));
    ro.observe(grid);
    return () => ro.disconnect();
  }, [gridRef]);

  // 版面在狀態改變後才確定（四化標籤會改變格內排版），所以每次狀態改變都重新量一次
  useLayoutEffect(() => {
    if (gridRef.current) setGeo(measure(gridRef.current));
  }, [gridRef, chart, view, state, resizeTick]);

  if (geo === null) return null;

  // 時間層命宮的外框：本命時停在命宮但看不見，切到大限時從命宮滑過去
  const mingBranch = layerMingBranch(chart, view) ?? branchOf(chart, chart.palaces.find((p) => p.isMing)!.palace);
  const mingRect = geo.cells[mingBranch];

  const path = sihuaPathView(chart, view, state.sihuaPath);
  const fromRect = path ? geo.cells[path.from] : undefined;
  const drawn = path && fromRect ? path.segments.filter((s): s is typeof s & {to: BranchId} => s.to !== null) : [];

  const sf = state.sanfang === null ? null : sanfangOf(chart, branchOf(chart, state.sanfang));
  const sfLines: [BranchId, BranchId][] = sf ? [[sf.self, sf.trines[0]], [sf.trines[0], sf.trines[1]], [sf.trines[1], sf.self], [sf.self, sf.opposite]] : [];

  const starPoint = (b: BranchId, star: StarId): Point => geo.stars[`${b}:${star}`] ?? center(geo.cells[b]!);

  return (
    <div className="board-overlay" aria-hidden="true">
      {mingRect && (
        <div
          className="layer-ming-frame"
          data-visible={view.kind === 'active' || undefined}
          style={{width: px(mingRect.w), height: px(mingRect.h), transform: `translate(${px(mingRect.x)}, ${px(mingRect.y)})`}}
        />
      )}

      {sf &&
        sfLines.map(([a, b], i) => {
          const ra = geo.cells[a];
          const rb = geo.cells[b];
          if (!ra || !rb) return null;
          const g = lineBetween(center(ra), center(rb));
          return <div key={`${sf.self}-${i}`} className="sanfang-line" data-kind={i === 3 ? 'opposite' : 'trine'} style={lineStyle(g, {'--w': px(g.length)})} />;
        })}

      {path && fromRect && (
        <div key="origin" className="sihua-origin" style={{transform: `translate(${px(center(fromRect).x)}, ${px(center(fromRect).y)}) translate(-50%, -50%)`}} />
      )}
      {drawn.map((s) => {
        const i = path!.segments.indexOf(s);
        const g = lineBetween(center(fromRect!), starPoint(s.to, s.star), angles.current.get(s.sihua));
        angles.current.set(s.sihua, g.angle);
        const style = lineStyle(g, {'--lane': laneOf(i, path!.segments.length), '--i': i});
        return (
          <div key={s.sihua} className="sihua-track" data-self={g.length === 0 || undefined}>
            <div className={`sihua-line sihua-${s.sihua}`} style={style} />
            <div className={`sihua-node sihua-${s.sihua}`} style={style} />
          </div>
        );
      })}
    </div>
  );
}
