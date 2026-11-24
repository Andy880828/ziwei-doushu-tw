// AI 工具呼叫在對話裡的說明文字。工具名稱是後端 apps/api/src/agent/chart-tools.ts 定義的；
// 這裡是前端唯一把工具名稱翻成中文的地方。不認得的工具照名稱顯示，不猜它做了什麼。
import {PALACES, SIHUA, TOPICS} from '@ziwei/domain';
import type {PalaceId, PalaceNamingId, SihuaId} from '@ziwei/domain';
import {palaceFullName, sihuaName} from '../chart/labels';

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isPalace = (v: unknown): v is PalaceId => typeof v === 'string' && PALACES.some((p) => p.id === v);
const isSihua = (v: unknown): v is SihuaId => typeof v === 'string' && SIHUA.some((s) => s.id === v);
const topicName = (v: unknown): string => TOPICS.find((t) => t.id === v)?.name ?? '某個主題';

type Describe = (args: Record<string, unknown>, palace: (v: unknown) => string) => string;

const TOOL_LABELS: Record<string, Describe> = {
  read_chart: () => '讀取本命盤',
  read_year: (a) => (Number.isInteger(a.year) ? `讀取農曆 ${String(a.year)} 年的流年` : '讀取流年'),
  focus_palace: (a, p) => `聚焦${p(a.palace)}`,
  show_sihua_path: (a, p) => {
    // 化名用頓號分開：黏成「祿權」讀不出是兩個化（A0 審計 W23）
    const kinds = Array.isArray(a.sihua) ? a.sihua.filter(isSihua).map(sihuaName).join('、') : '';
    return `畫出${p(a.fromPalace)}的飛化${kinds ? `（${kinds}）` : ''}`;
  },
  highlight_sanfang: (a, p) => `點亮${p(a.palace)}的三方四正`,
  set_time_layer: (a) => (a.layer === 'decadal' ? `切換到第 ${Number(a.decadalIndex) + 1} 個大限` : a.layer === 'yearly' ? `切換到農曆 ${String(a.year)} 年流年` : '切換到本命盤'),
  clear_marks: () => '清除盤上的標示',
  lookup_readings: (a) => `查詢「${topicName(a.topic)}」的斷語`,
  show_summary: (a) => `整理「${topicName(a.topic)}」的小結`,
};

/** 工具呼叫 → 一行中文說明。args 是串流累積的 JSON 字串（可能還沒收完）。 */
export function describeTool(name: string, argsJson: string, naming: PalaceNamingId): string {
  const describe = TOOL_LABELS[name];
  if (!describe) return name;
  let args: Record<string, unknown> = {};
  try {
    const v: unknown = JSON.parse(argsJson || '{}');
    if (isRecord(v)) args = v;
  } catch {
    // 參數還在串流中：先用空的參數描述
  }
  return describe(args, (v) => (isPalace(v) ? palaceFullName(naming, v) : '某一宮'));
}
