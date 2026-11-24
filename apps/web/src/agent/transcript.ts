// 後端保存的對話紀錄（Claude 原生格式）→ 畫面上的對話項目。重新整理頁面後，對話從這裡畫回來（對話紀錄以後端為準）。
//
// 後端存的是送給 Claude 的原樣訊息，所以有幾種東西不是給人看的，要略過：
//   - user 訊息末尾的 `<ui_state>…</ui_state>` 文字區塊：@ziwei/agent 每一輪附上的共享狀態描述（loop.ts 的 attachToLastUser）；
//   - 只有 tool_result 的 user 訊息：工具結果，接到上一則 assistant 的工具項目上；
//   - redacted_thinking：沒有可讀內容。
// ask_user 的工具呼叫畫成「AI 反問／你的回答」；還沒有回答的那一個不從這裡畫，改由對話 API 的 pendingInterrupts 畫（可以點選回答）。
import type {Interrupt} from '@ag-ui/core';
import type {StoredActivity} from '../api/account';
import {questionOf} from './chat-state';
import type {ChatItem, ChatState, Segment} from './chat-state';

const UI_STATE_PREFIX = '<ui_state>';
const ASK_USER = 'ask_user';

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

type Block = Record<string, unknown> & {type: string};
const blocksOf = (content: unknown): Block[] =>
  typeof content === 'string' ? [{type: 'text', text: content}] : Array.isArray(content) ? content.filter((b): b is Block => isRecord(b) && typeof b.type === 'string') : [];

const resultText = (content: unknown): string =>
  typeof content === 'string' ? content : blocksOf(content).flatMap((b) => (b.type === 'text' && typeof b.text === 'string' ? [b.text] : [])).join('');

/** ask_user 的答案：tool_result 的內容是 JSON.stringify(payload)（{answer}）或「沒有回答」的固定字串 */
function answerOf(content: unknown): {status: 'resolved'; text: string} | {status: 'cancelled'} {
  const raw = resultText(content);
  try {
    const v: unknown = JSON.parse(raw);
    if (isRecord(v) && typeof v.answer === 'string') return {status: 'resolved', text: v.answer};
  } catch {
    // 不是 JSON：後端寫的是「使用者沒有回答這個問題。」
  }
  return {status: 'cancelled'};
}

export function itemsFromTranscript(messages: readonly unknown[], activities: readonly StoredActivity[] = []): ChatItem[] {
  const activityByToolUse = new Map(activities.map((a) => [a.toolUseId, a]));
  const items: ChatItem[] = [];
  let assistant: Extract<ChatItem, {kind: 'assistant'}> | null = null;
  /** tool_use id → 它在哪個 assistant 項目的哪個 segment，或是哪個反問 */
  const toolSlots = new Map<string, {kind: 'tool'; item: Extract<ChatItem, {kind: 'assistant'}>; index: number} | {kind: 'ask'; question: string; options: string[]}>();

  messages.forEach((m, mi) => {
    if (!isRecord(m)) return;
    const blocks = blocksOf(m.content);
    if (m.role === 'assistant') {
      if (!assistant) {
        assistant = {kind: 'assistant', id: `h${mi}`, segments: [], status: 'done'};
        items.push(assistant);
      }
      const a: Extract<ChatItem, {kind: 'assistant'}> = assistant;
      for (const b of blocks) {
        if (b.type === 'text' && typeof b.text === 'string' && b.text.length > 0) a.segments.push({kind: 'text', messageId: `h${mi}`, text: b.text});
        else if (b.type === 'thinking' && typeof b.thinking === 'string' && b.thinking.length > 0) a.segments.push({kind: 'thinking', messageId: `h${mi}`, text: b.thinking});
        else if (b.type === 'tool_use' && typeof b.id === 'string' && typeof b.name === 'string') {
          if (b.name === ASK_USER) {
            const input = isRecord(b.input) ? b.input : {};
            const options = Array.isArray(input.options) ? input.options.filter((o): o is string => typeof o === 'string') : [];
            toolSlots.set(b.id, {kind: 'ask', question: typeof input.question === 'string' ? input.question : '', options});
          } else {
            const seg: Segment = {kind: 'tool', toolCallId: b.id, name: b.name, args: JSON.stringify(b.input ?? {}), result: null};
            a.segments.push(seg);
            toolSlots.set(b.id, {kind: 'tool', item: a, index: a.segments.length - 1});
            // 這次工具呼叫產生的卡片緊接在工具那一行後面（即時串流也是這個位置）；tool_result 只改 seg 本身，不動後面的 index
            const act = activityByToolUse.get(b.id);
            if (act) a.segments.push({kind: 'activity', messageId: act.messageId, activityType: act.activityType, content: act.content});
          }
        }
      }
      return;
    }
    if (m.role !== 'user') return;
    const texts: string[] = [];
    for (const b of blocks) {
      if (b.type === 'text' && typeof b.text === 'string' && !b.text.startsWith(UI_STATE_PREFIX)) texts.push(b.text);
      else if (b.type === 'tool_result' && typeof b.tool_use_id === 'string') {
        const slot = toolSlots.get(b.tool_use_id);
        if (slot?.kind === 'tool') {
          const seg = slot.item.segments[slot.index];
          if (seg?.kind === 'tool') slot.item.segments[slot.index] = {...seg, result: resultText(b.content)};
        } else if (slot?.kind === 'ask') {
          items.push({kind: 'question', id: `h${mi}:${b.tool_use_id}`, question: slot.question, options: slot.options, answer: answerOf(b.content)});
          assistant = null;
        }
      }
    }
    const text = texts.join('\n').trim();
    if (text.length > 0) {
      items.push({kind: 'user', id: `h${mi}`, text, sent: true});
      assistant = null;
    }
  });
  return items.filter((x) => x.kind !== 'assistant' || x.segments.length > 0);
}

/** 重新整理後的對話狀態：歷史加上待答反問（有待答反問時直接進入等回答） */
export function chatFromConversation(messages: readonly unknown[], pendingInterrupts: readonly Interrupt[], activities: readonly StoredActivity[] = []): ChatState {
  const items = [...itemsFromTranscript(messages, activities), ...pendingInterrupts.map(questionOf)];
  return {items, phase: pendingInterrupts.length > 0 ? 'awaiting-answer' : 'idle', pending: [...pendingInterrupts], failure: null};
}
