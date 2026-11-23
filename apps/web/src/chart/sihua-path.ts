// 四化路徑：從起點宮位畫到「這一層四化星所在的宮位」，祿權科忌各一條。
//
// 資料只用 DTO 已有的：本命＝各星的 natalSihua（生年四化），大限／童限／流年＝timeLayers 的 transforms。
// 這不是「宮干飛化」：任一宮的宮干使哪顆星化祿權科忌，是排盤規則，只能住在引擎，而 DTO 沒有帶。
// 唯一的例外是起點宮的宮干剛好等於這一層的天干（例如大限命宮的宮干就是大限干）：那時這四條線就是該宮的宮干飛化，
// 由 isPalaceStemFlight 標出來，其餘情況畫面要寫明「宮干飛化尚未接上」。
import {SIHUA} from '@ziwei/domain';
import type {BranchId, SihuaId, StarId} from '@ziwei/domain';
import type {ChartDto} from '@ziwei/contracts';
import {branchOf} from './board-state';
import type {BoardState} from './board-state';
import type {LayerTransform, LayerView} from './time-layers';

/** 這一層的四化（依 domain SIHUA 的順序）；資料缺的層回 null */
export function layerTransforms(chart: ChartDto, view: LayerView): readonly LayerTransform[] | null {
  if (view.kind === 'active') return view.transforms;
  if (view.kind === 'none') return null;
  // 本命：生年四化。只看宮內本來的星，不看空宮借來的副本
  return SIHUA.flatMap((h) => {
    for (const p of chart.palaces) {
      const s = [...p.majorStars, ...p.auxStars, ...p.miscStars].find((x) => x.natalSihua === h.id);
      if (s) return [{sihua: h.id, star: s.id, palaceBranch: p.branch}];
    }
    return [];
  });
}

export interface SihuaSegment {
  sihua: SihuaId;
  star: StarId;
  from: BranchId;
  /** null＝這顆星不在盤上（畫面只列文字，不畫線） */
  to: BranchId | null;
}

export interface SihuaPathView {
  from: BranchId;
  segments: SihuaSegment[];
  /** 起點宮的宮干等於這一層的天干：這幾條線同時就是該宮的宮干飛化 */
  isPalaceStemFlight: boolean;
}

export function sihuaPathView(chart: ChartDto, view: LayerView, path: BoardState['sihuaPath']): SihuaPathView | null {
  if (path === null) return null;
  const transforms = layerTransforms(chart, view);
  if (transforms === null) return null;
  const from = branchOf(chart, path.fromPalace);
  const segments = transforms.filter((t) => path.sihua.includes(t.sihua)).map((t) => ({sihua: t.sihua, star: t.star, from, to: t.palaceBranch}));
  const fromStem = chart.palaces.find((p) => p.branch === from)?.stem;
  return {from, segments, isPalaceStemFlight: view.kind === 'active' && fromStem === view.stem};
}

// ---- 幾何（純數學，畫線用） ----

export interface Point {
  x: number;
  y: number;
}

export interface LineGeometry {
  x: number;
  y: number;
  /** 長度（px） */
  length: number;
  /** 角度（度，順時針；已依前一次的角度展開，過渡不會繞遠路） */
  angle: number;
}

/**
 * 把新角度展開到離前一次最近的等價角度：170° → −170° 要轉 20°，不是 340°。
 * 線段的 transform 有過渡，起點或終點一換就沿最短的方向轉過去。
 */
export function unwrapAngle(prev: number | undefined, next: number): number {
  if (prev === undefined) return next;
  const d = ((((next - prev) % 360) + 540) % 360) - 180;
  return prev + d;
}

export function lineBetween(a: Point, b: Point, prevAngle?: number): LineGeometry {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  // 長度 0（起點宮就是落點宮）時保留前一次的角度，避免線收起來時亂轉
  const raw = length === 0 ? (prevAngle ?? 0) : (Math.atan2(dy, dx) * 180) / Math.PI;
  return {x: a.x, y: a.y, length, angle: unwrapAngle(prevAngle, raw)};
}

/** 線段在多條並排時的車道序號：四條線置中排開（−1.5、−0.5、0.5、1.5） */
export const laneOf = (index: number, count: number): number => index - (count - 1) / 2;

export interface Box {
  /** 中心 */
  x: number;
  y: number;
  /** 半寬、半高 */
  hw: number;
  hh: number;
}

/**
 * 線的落點停在星名外圍：從起點往星名中心走，碰到「星名外框加上 gap」就停。
 * 讓四化線與節點落在星名旁邊，不壓在字上（P4-3 記下的瑕疵）。起點本身就在外框內時不裁，回傳中心。
 */
export function stopOutside(from: Point, box: Box, gap: number): Point {
  const dx = from.x - box.x;
  const dy = from.y - box.y;
  const hw = box.hw + gap;
  const hh = box.hh + gap;
  const s = Math.min(dx === 0 ? Infinity : hw / Math.abs(dx), dy === 0 ? Infinity : hh / Math.abs(dy));
  if (!Number.isFinite(s) || s >= 1) return {x: box.x, y: box.y};
  return {x: box.x + dx * s, y: box.y + dy * s};
}
