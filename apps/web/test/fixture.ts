// 測試用命盤：2026-11-24 實際打 POST /charts/compute 取得（民國 79 年 1 月 1 日 臺北 08:00 男，台灣口徑，asOf 2026-11-24）；
// 2026-11-24 P4-3 契約加了宮位的 sanfang，以 apps/api 的 computeChart 同一組輸入重產，並確認 sanfang 以外的內容與原回應逐字相同。
// 先用契約 schema 驗過再給測試用，回應形狀一變這裡就會先紅。
import {computeChartResponseSchema} from '@ziwei/contracts';
import type {ChartDto, TimeLayersDto} from '@ziwei/contracts';
import raw from './fixtures/compute-1990-taiwan.json';

const parsed = computeChartResponseSchema.parse(raw);
if (parsed.kind !== 'chart') throw new Error('fixture 應該是排好的命盤');

export const CHART: ChartDto = parsed.chart;
export const TIME_LAYERS: TimeLayersDto = parsed.timeLayers;
/** 同一張盤換成古籍宮名（上游口徑的慣用語）；宮位與星曜完全相同（compute.test 已驗證兩個設定組 palaces 相同） */
export const CHART_CLASSIC: ChartDto = {...parsed.chart, profile: 'upstream', palaceNaming: 'classic'};
