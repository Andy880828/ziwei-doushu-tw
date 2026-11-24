// A2UI v1.0 小結卡的前端驗證與整理。A2UI 只當線上格式，渲染器是自己寫的（AGENTS.md「AG-UI」）。
//
// 官方渲染器對不在 catalog 裡的元件名完全靜默（P6-P1 實測），所以守門在這裡：渲染前整份操作先過 contracts 的
// summaryCardActivityContentSchema（catalog id、四種元件名、各自的屬性、根元件與 children 的對應都在裡面）。
// 不認得的 activityType、catalog、元件名，或任何一處形狀不符，整張卡不畫（回 null，不猜、不畫一半）。
import {A2UI_SURFACE_ACTIVITY_TYPE, SUMMARY_CARD_COMPONENTS, SUMMARY_CARD_ROOT_ID, summaryCardActivityContentSchema} from '@ziwei/contracts';
import type {PalaceId, TopicId} from '@ziwei/domain';

export interface SummaryCardModel {
  surfaceId: string;
  topic: TopicId;
  asOf: string;
  /** 依編號（order）排序，編號從 1 起 */
  palaces: {palace: PalaceId; order: number}[];
  /** 單元鍵與它自己宣告的 topic／asOf（依畫面順序） */
  quotes: {unitKey: string; topic: TopicId; asOf: string}[];
  followUps: string[];
}

/** activity 的內容 → 卡片模型；不是小結卡或形狀不符就回 null。reason 給開發者看，不給使用者 */
export function parseSummaryCard(activityType: string, content: unknown): SummaryCardModel | null {
  if (activityType !== A2UI_SURFACE_ACTIVITY_TYPE) return null;
  const parsed = summaryCardActivityContentSchema.safeParse(content);
  if (!parsed.success) {
    console.warn('A2UI 小結卡的形狀不符合 catalog，沒有渲染', parsed.error.issues[0]?.message);
    return null;
  }
  const [create, update] = parsed.data.a2ui_operations;
  const comps = update.updateComponents.components;
  const root = comps.find((c) => c.id === SUMMARY_CARD_ROOT_ID);
  if (!root || root.component !== SUMMARY_CARD_COMPONENTS.card) return null;
  const byId = new Map(comps.map((c) => [c.id, c]));
  const kids = root.children.flatMap((id) => {
    const c = byId.get(id);
    return c ? [c] : [];
  });
  const palaces: SummaryCardModel['palaces'] = [];
  const quotes: SummaryCardModel['quotes'] = [];
  const followUps: string[] = [];
  for (const c of kids) {
    if (c.component === SUMMARY_CARD_COMPONENTS.palace) palaces.push({palace: c.palace, order: c.order});
    else if (c.component === SUMMARY_CARD_COMPONENTS.quote) quotes.push({unitKey: c.unitKey, topic: c.topic, asOf: c.asOf});
    else if (c.component === SUMMARY_CARD_COMPONENTS.followUp) followUps.push(c.text);
  }
  palaces.sort((a, b) => a.order - b.order);
  return {surfaceId: create.createSurface.surfaceId, topic: root.topic, asOf: root.asOf, palaces, quotes, followUps};
}
