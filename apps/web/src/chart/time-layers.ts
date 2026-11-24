// 時間層：本命、大限、流年。大限與流年只用 DTO 的 timeLayers（後端引擎算好、經差分驗過的值），前端不自己推算。
import type {TimeLayersDto} from '@ziwei/contracts';
import type {BranchId, SihuaId, StarId, StemId} from '@ziwei/domain';

/** 排盤結果沒帶「今天」時，大限、流年、童限都看不了：這句是唯一的說法（board-state、TimeAxis 共用） */
export const NO_AS_OF_TEXT = '排盤時沒拿到今天的日期，看不了大限與流年。請回排盤頁重排一次。';

export const TIME_LAYER_TABS = [
  {id: 'natal', label: '本命'},
  {id: 'decadal', label: '大限'},
  {id: 'yearly', label: '流年'},
] as const;
export type TimeLayerTabId = (typeof TIME_LAYER_TABS)[number]['id'];

export interface LayerTransform {
  sihua: SihuaId;
  star: StarId;
  /** 星在本命盤的哪一宮；null＝這顆星不在盤上 */
  palaceBranch: BranchId | null;
}

export type LayerView =
  | {kind: 'natal'}
  /** 這一層的命宮落在 palaceBranch 那一格；stem 是這一層的天干，transforms 是這一層天干的四化 */
  | {
      kind: 'active';
      layer: 'decadal' | 'childhood' | 'yearly';
      /** 格內標籤用的短稱：「大限命宮」「童限命宮」「流年命宮」 */
      mingLabel: string;
      /** 四化標籤的前綴：「限」「童」「年」 */
      prefix: string;
      palaceBranch: BranchId;
      stem: StemId;
      transforms: readonly LayerTransform[];
      /** 說明這一層的範圍，例如「大限 33–42 歲（2022 年起）」 */
      summary: string;
    }
  /** 後端沒帶 asOf 的結果（理論上前端每次都會帶），或這一天不在任何大限內 */
  | {kind: 'none'; message: string};

type ResolvedLayers = Extract<TimeLayersDto, {kind: 'resolved'}>;
/** 一層的原始資料（DTO 的大限、童限或流年） */
export type LayerSource =
  | {kind: 'decadal'; decadal: NonNullable<ResolvedLayers['decadal']>}
  | {kind: 'childhood'; childhood: NonNullable<ResolvedLayers['childhood']>}
  | {kind: 'yearly'; yearly: ResolvedLayers['yearly']};

/** DTO 的一層 → 畫面用的 LayerView（標籤、前綴、命宮格、四化） */
export function layerViewOf(src: LayerSource): LayerView {
  if (src.kind === 'yearly') {
    const y = src.yearly;
    return {kind: 'active', layer: 'yearly', mingLabel: '流年命宮', prefix: '年', palaceBranch: y.branch, stem: y.stem, transforms: y.transforms, summary: `農曆 ${y.year} 年`};
  }
  if (src.kind === 'decadal') {
    const d = src.decadal;
    return {
      kind: 'active',
      layer: 'decadal',
      mingLabel: '大限命宮',
      prefix: '限',
      palaceBranch: d.palaceBranch,
      stem: d.stem,
      transforms: d.transforms,
      summary: `第 ${d.index + 1} 個大限，虛歲 ${d.startAge}–${d.endAge}（農曆 ${d.startYear} 年起）`,
    };
  }
  const c = src.childhood;
  return {kind: 'active', layer: 'childhood', mingLabel: '童限命宮', prefix: '童', palaceBranch: c.palaceBranch, stem: c.stem, transforms: c.transforms, summary: '童限（還沒進入第一個大限）'};
}

/** 分頁 → LayerView（「大限」分頁在童限期間顯示童限） */
export function layerView(tab: TimeLayerTabId, layers: TimeLayersDto): LayerView {
  if (tab === 'natal') return {kind: 'natal'};
  if (layers.kind === 'needs-as-of') return {kind: 'none', message: NO_AS_OF_TEXT};
  if (tab === 'yearly') return layerViewOf({kind: 'yearly', yearly: layers.yearly});
  if (layers.decadal !== null) return layerViewOf({kind: 'decadal', decadal: layers.decadal});
  if (layers.childhood !== null) return layerViewOf({kind: 'childhood', childhood: layers.childhood});
  return {
    kind: 'none',
    message: layers.nominalAge <= 0 ? `今天還在出生之前（虛歲 ${layers.nominalAge}），沒有大限。` : `虛歲 ${layers.nominalAge} 已超過最後一個大限。`,
  };
}
