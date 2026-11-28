// 帳號、保存的命盤、對話紀錄的 API。呼叫與錯誤分類一律走 client.ts 的 callApi（唯一入口）。
//
// 回應形狀：@ziwei/contracts 只有排盤、曆法與出處卡的 schema，帳號類回應的形狀由 apps/api 的 controller 決定
// （auth.controller.ts 的 publicUser、charts.controller.ts 與 conversations.controller.ts 的 view）。
// web 不直接依賴 zod，所以這裡用型別守衛逐欄驗；出生資料與設定組仍用 contracts 的 schema。
// 驗不過一律當成 bad-response（前後端版本不一致），不把半懂的資料畫上畫面。
import {
  birthInputSchema,
  chartProfileSchema,
  computeChartResponseSchema,
  OVERVIEW_SECTION_STATES,
  overviewSectionIdSchema,
  sourceCardsResponseSchema,
  STALE_REASONS,
} from '@ziwei/contracts';
import type {BirthInputDto, ComputeChartResponse, OverviewResponse, OverviewSectionMeta, SourceCardsResponse, StaleReason} from '@ziwei/contracts';
import type {ChartProfileId} from '@ziwei/domain';
import type {Interrupt} from '@ag-ui/core';
import {callApi} from './client';
import type {ApiOutcome, CallOptions, Parser} from './client';
import type {QuotaState} from '../account/auth';

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string';

/** 守衛 → Parser：守衛回 null 就是驗不過 */
function parserOf<T>(guard: (raw: unknown) => T | null): Parser<T> {
  return {
    safeParse(input) {
      const data = guard(input);
      return data === null ? {success: false, error: {issues: '回應形狀不符合 apps/api 的定義'}} : {success: true, data};
    },
  };
}

// ---- 使用者與額度 ----

export interface AccountUser {
  id: string;
  username: string;
  role: string;
  aiApproved: boolean;
}

function userOf(raw: unknown): AccountUser | null {
  if (!isRecord(raw)) return null;
  const {id, username, role, aiApproved} = raw;
  return isStr(id) && isStr(username) && isStr(role) && typeof aiApproved === 'boolean' ? {id, username, role, aiApproved} : null;
}
const userResponse = parserOf((raw) => (isRecord(raw) ? userOf(raw.user) : null));

/**
 * GET /me/ai-quota 的 status（apps/api auth.controller.ts 的 quota()）。
 * 分類軸是「使用者現在該做什麼」：
 *   allowed            可以用
 *   ask-admin          去找管理員（沒核可、沒發額度、用完了、帳號停用）
 * 不認得的值回 unknown，畫面寫「查不到」，不當成可以用或不能用。
 *
 * AI 能不能用的說法全站只有這裡一份（A0 審計 W18）：帳號頁、帳號選單、對話橫幅、總覽、註冊說明都從這裡取，
 * 不在畫面上另寫一套說法（P6 時有三套，其中一套寫成內部數字）。每句都要說出使用者現在該做什麼。
 */
export const QUOTA_STATUS_TEXT = {
  allowed: '可以使用 AI 解讀。',
  'not-approved': '帳號還在等管理員開通 AI 解讀。排盤和保存命盤可以先用。',
  'no-ledger': '已開通，但管理員還沒給額度。請找管理員。',
  exhausted: 'AI 額度用完了，請找管理員補發。排盤和保存命盤不受影響。',
  'account-disabled': '帳號已停用，請找管理員。',
  'account-not-found': '找不到這個帳號，請重新登入。',
} as const;
/** 知道要找管理員、但不知道是哪一種狀況時（對話被 403 擋下卻沒有對得上的狀態） */
export const ASK_ADMIN_TEXT = '目前不能用 AI 解讀，請找管理員。';
/** 新帳號的 AI 門檻：給還沒登入的人與註冊畫面（與 not-approved 同一個說法） */
export const NEW_ACCOUNT_AI_TEXT = '新帳號要等管理員開通 AI 解讀。';

/** 額度狀態 → 一句話（帳號頁與帳號選單共用） */
export function quotaText(q: QuotaState): string {
  if (q.kind === 'unknown') return '正在查 AI 額度…';
  if (q.kind === 'unavailable') return 'AI 額度載入失敗，請重新整理頁面再試。';
  if (q.quota.status === 'unknown') return '查到看不懂的額度狀態，請找管理員。';
  return QUOTA_STATUS_TEXT[q.quota.status];
}

/** AI 現在不能用時的那一句（對話面板、總覽）；能用或還不知道回 null */
export function aiBlockedText(q: QuotaState): string | null {
  if (q.kind !== 'known' || q.quota.allowed) return null;
  const s = q.quota.status;
  return s === 'unknown' || s === 'allowed' ? ASK_ADMIN_TEXT : QUOTA_STATUS_TEXT[s];
}
export type QuotaStatus = keyof typeof QUOTA_STATUS_TEXT;
const isQuotaStatus = (v: unknown): v is QuotaStatus => isStr(v) && Object.hasOwn(QUOTA_STATUS_TEXT, v);

export interface AiQuota {
  allowed: boolean;
  status: QuotaStatus | 'unknown';
  /** 美元，字串原樣保留（後端是 numeric，不轉浮點數）；沒有帳本列時是 null（不是 0） */
  balanceUsd: string | null;
}
const quotaResponse = parserOf<AiQuota>((raw) => {
  if (!isRecord(raw) || typeof raw.allowed !== 'boolean' || !(raw.balanceUsd === null || isStr(raw.balanceUsd))) return null;
  return {allowed: raw.allowed, status: isQuotaStatus(raw.status) ? raw.status : 'unknown', balanceUsd: raw.balanceUsd};
});

const json = (method: string, body?: unknown): RequestInit =>
  body === undefined ? {method} : {method, headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)};

/**
 * 現在的登入者（GET /auth/session）：沒登入是 200 的 {user: null}，回傳 null，不是 401。
 * 不用 GET /me 問：匿名訪客每次開站都會在 console 留一筆 401 錯誤（P5-2）。
 */
const sessionResponse: Parser<AccountUser | null> = {
  safeParse(input) {
    if (isRecord(input) && input.user === null) return {success: true, data: null};
    const user = isRecord(input) ? userOf(input.user) : null;
    return user === null ? {success: false, error: {issues: '回應形狀不符合 apps/api 的定義'}} : {success: true, data: user};
  },
};
export const fetchSession = (o: CallOptions = {}): Promise<ApiOutcome<AccountUser | null>> => callApi('/auth/session', json('GET'), sessionResponse, '帳號 API', o);
export const register = (username: string, password: string, o: CallOptions = {}): Promise<ApiOutcome<AccountUser>> =>
  callApi('/auth/register', json('POST', {username, password}), userResponse, '註冊 API', o, 201);
export const login = (username: string, password: string, o: CallOptions = {}): Promise<ApiOutcome<AccountUser>> =>
  callApi('/auth/login', json('POST', {username, password}), userResponse, '登入 API', o);
export const logout = (o: CallOptions = {}): Promise<ApiOutcome<void>> => callApi<void>('/auth/logout', json('POST'), null, '登出 API', o, 204);
export const fetchQuota = (o: CallOptions = {}): Promise<ApiOutcome<AiQuota>> => callApi('/me/ai-quota', json('GET'), quotaResponse, '額度 API', o);
/** 刪除帳號：要再輸入一次密碼；密碼錯是 400，fields 的 path 是 password */
export const deleteAccount = (password: string, o: CallOptions = {}): Promise<ApiOutcome<void>> => callApi<void>('/me', json('DELETE', {password}), null, '刪除帳號 API', o, 204);

// ---- 保存的命盤 ----

export interface SavedChart {
  id: string;
  name: string;
  profile: ChartProfileId;
  birth: BirthInputDto;
}

function savedChartOf(raw: unknown): SavedChart | null {
  if (!isRecord(raw) || !isStr(raw.id) || !isStr(raw.name)) return null;
  const profile = chartProfileSchema.safeParse(raw.profile);
  const birth = birthInputSchema.safeParse(raw.birth);
  return profile.success && birth.success ? {id: raw.id, name: raw.name, profile: profile.data, birth: birth.data} : null;
}
const chartResponse = parserOf((raw) => (isRecord(raw) ? savedChartOf(raw.chart) : null));
const chartListResponse = parserOf((raw) => {
  if (!isRecord(raw) || !Array.isArray(raw.charts)) return null;
  const charts = raw.charts.map(savedChartOf);
  return charts.every((c) => c !== null) ? (charts as SavedChart[]) : null;
});
const deletedResponse = parserOf((raw) => (isRecord(raw) && Number.isInteger(raw.deleted) ? (raw.deleted as number) : null));

export const listCharts = (o: CallOptions = {}) => callApi('/charts', json('GET'), chartListResponse, '命盤 API', o);
export const getSavedChart = (id: string, o: CallOptions = {}) => callApi(`/charts/${encodeURIComponent(id)}`, json('GET'), chartResponse, '命盤 API', o);
export const saveChart = (c: Omit<SavedChart, 'id'>, o: CallOptions = {}) => callApi('/charts', json('POST', c), chartResponse, '命盤 API', o, 201);
export const renameChart = (id: string, name: string, o: CallOptions = {}) => callApi(`/charts/${encodeURIComponent(id)}`, json('PATCH', {name}), chartResponse, '命盤 API', o);
export const deleteChart = (id: string, o: CallOptions = {}) => callApi<void>(`/charts/${encodeURIComponent(id)}`, json('DELETE'), null, '命盤 API', o, 204);
/** 清空全部命盤（連帶全部對話）；回傳刪了幾張 */
export const clearCharts = (o: CallOptions = {}) => callApi('/charts', json('DELETE'), deletedResponse, '命盤 API', o);

/** 用保存的出生輸入重算（GET /charts/:id/computed?asOf=）；asOf 的來源見 api/as-of.ts */
export const computeSavedChart = (id: string, asOf: string, o: CallOptions = {}): Promise<ApiOutcome<ComputeChartResponse>> =>
  callApi(`/charts/${encodeURIComponent(id)}/computed?asOf=${encodeURIComponent(asOf)}`, json('GET'), computeChartResponseSchema, '排盤 API', o);

/** 小結卡引文的內容（GET /charts/:id/sources）：用卡片操作裡的主題、asOf 與單元鍵取；逐單元回報 ok／unavailable */
export function fetchSourceCards(chartId: string, q: {topic: string; asOf: string; units: readonly string[]}, o: CallOptions = {}): Promise<ApiOutcome<SourceCardsResponse>> {
  const query = new URLSearchParams({topic: q.topic, asOf: q.asOf, units: q.units.join(',')});
  return callApi(`/charts/${encodeURIComponent(chartId)}/sources?${query.toString()}`, json('GET'), sourceCardsResponseSchema, '出處卡 API', o);
}

// ---- 命盤總覽 ----

/** 一段的中繼資料；形狀不符回 null（整份當成 bad-response，不畫半懂的狀態） */
export function sectionMetaOf(raw: unknown): OverviewSectionMeta | null {
  if (!isRecord(raw)) return null;
  const id = overviewSectionIdSchema.safeParse(raw.section);
  if (!id.success || !isStr(raw.state) || !(OVERVIEW_SECTION_STATES as readonly string[]).includes(raw.state)) return null;
  const meta: OverviewSectionMeta = {section: id.data, state: raw.state as OverviewSectionMeta['state']};
  if (raw.staleReasons !== undefined) {
    if (!Array.isArray(raw.staleReasons) || !raw.staleReasons.every((r) => (STALE_REASONS as readonly unknown[]).includes(r))) return null;
    meta.staleReasons = raw.staleReasons as StaleReason[];
  }
  if (raw.errorCode !== undefined) {
    if (!isStr(raw.errorCode)) return null;
    meta.errorCode = raw.errorCode;
  }
  if (raw.generatedAt !== undefined) {
    if (!isStr(raw.generatedAt)) return null;
    meta.generatedAt = raw.generatedAt;
  }
  return meta;
}

export function sectionMetasOf(raw: unknown): OverviewSectionMeta[] | null {
  if (!Array.isArray(raw)) return null;
  const list = raw.map(sectionMetaOf);
  return list.every((m) => m !== null) ? (list as OverviewSectionMeta[]) : null;
}

/**
 * GET /charts/:id/overview。operations 只確認是陣列：A2UI 的形狀由渲染前的 parseOverview 逐段驗
 * （一段壞掉只讓那一段不畫，不能在這裡整份擋掉）。
 */
const overviewResponse = parserOf<OverviewResponse>((raw) => {
  if (!isRecord(raw) || !isStr(raw.chartId) || !isStr(raw.asOf) || !Array.isArray(raw.operations) || typeof raw.autoGenerate !== 'boolean') return null;
  const sections = sectionMetasOf(raw.sections);
  return sections === null ? null : {chartId: raw.chartId, asOf: raw.asOf, operations: raw.operations as OverviewResponse['operations'], sections, autoGenerate: raw.autoGenerate};
});
export const fetchOverview = (chartId: string, o: CallOptions = {}): Promise<ApiOutcome<OverviewResponse>> =>
  callApi(`/charts/${encodeURIComponent(chartId)}/overview`, json('GET'), overviewResponse, '總覽 API', o);

// ---- 對話 ----

export interface ConversationSummary {
  id: string;
  chartId: string;
  /** AG-UI threadId；不是經由 AI 端點建立的對話是 null（不能續聊） */
  threadId: string | null;
  messageCount: number;
}

export interface ConversationDetail extends ConversationSummary {
  /** Claude 原生格式的訊息，原樣（解讀在 agent/transcript.ts） */
  messages: unknown[];
  /** 還沒被回答的反問 */
  pendingInterrupts: Interrupt[];
  /** 卡片類的 activity（依送出順序）；toolUseId 對回對話裡的 tool_use。內容是跨邊界輸入，渲染前由 a2ui 驗 */
  activities: StoredActivity[];
}

export interface StoredActivity {
  toolUseId: string;
  messageId: string;
  activityType: string;
  content: unknown;
}

function activityOf(raw: unknown): StoredActivity | null {
  if (!isRecord(raw) || !isStr(raw.toolUseId) || !isStr(raw.messageId) || !isStr(raw.activityType)) return null;
  return {toolUseId: raw.toolUseId, messageId: raw.messageId, activityType: raw.activityType, content: raw.content};
}

function summaryOf(raw: unknown): ConversationSummary | null {
  if (!isRecord(raw) || !isStr(raw.id) || !isStr(raw.chartId) || !(raw.threadId === null || isStr(raw.threadId)) || !Number.isInteger(raw.messageCount)) return null;
  return {id: raw.id, chartId: raw.chartId, threadId: raw.threadId, messageCount: raw.messageCount as number};
}

/** AG-UI Interrupt 的最小驗證：id 與 reason 必須是字串；message、responseSchema 選填 */
export function interruptOf(raw: unknown): Interrupt | null {
  if (!isRecord(raw) || !isStr(raw.id) || !isStr(raw.reason)) return null;
  if (raw.message !== undefined && !isStr(raw.message)) return null;
  if (raw.responseSchema !== undefined && !isRecord(raw.responseSchema)) return null;
  return raw as unknown as Interrupt;
}

const conversationListResponse = parserOf((raw) => {
  if (!isRecord(raw) || !Array.isArray(raw.conversations)) return null;
  const list = raw.conversations.map(summaryOf);
  return list.every((c) => c !== null) ? (list as ConversationSummary[]) : null;
});
const conversationResponse = parserOf<ConversationDetail>((raw) => {
  const c = isRecord(raw) ? raw.conversation : null;
  const s = summaryOf(c);
  if (!s || !isRecord(c) || !Array.isArray(c.messages) || !Array.isArray(c.pendingInterrupts)) return null;
  const pending = c.pendingInterrupts.map(interruptOf);
  if (!pending.every((p) => p !== null)) return null;
  // 後端一定帶 activities；缺欄位或某筆形狀不符就整份拒收（不默默丟掉一張卡）
  if (!Array.isArray(c.activities)) return null;
  const activities = c.activities.map(activityOf);
  if (!activities.every((a) => a !== null)) return null;
  return {...s, messages: c.messages, pendingInterrupts: pending as Interrupt[], activities: activities as StoredActivity[]};
});

/** 列出某張命盤的對話（後端依最近更新排序，最新的在前） */
export const listConversations = (chartId: string, o: CallOptions = {}) =>
  callApi(`/conversations?chartId=${encodeURIComponent(chartId)}`, json('GET'), conversationListResponse, '對話 API', o);
export const getConversation = (id: string, o: CallOptions = {}) => callApi(`/conversations/${encodeURIComponent(id)}`, json('GET'), conversationResponse, '對話 API', o);
export const deleteConversation = (id: string, o: CallOptions = {}) => callApi<void>(`/conversations/${encodeURIComponent(id)}`, json('DELETE'), null, '對話 API', o, 204);
