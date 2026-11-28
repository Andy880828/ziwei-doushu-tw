// 帳號頁與管理頁共用的表單小工具（兩個畫面都不能代為持有，所以獨立一檔）。
import {GATE_EXPIRED_TEXT, SESSION_EXPIRED_TEXT} from '../api/client';
import type {ApiOutcome} from '../api/client';

/** 一般的失敗文案（登入、註冊之外的操作）。分類軸是使用者該做什麼。 */
export function outcomeText(out: ApiOutcome<unknown>): string {
  if (out.kind === 'rejected' && out.status === 401) return SESSION_EXPIRED_TEXT;
  if (out.kind === 'rejected' && out.status === 404) return '找不到這筆資料，可能已經被刪除。重新整理後再試。';
  if (out.kind === 'rate-limited') return '操作太頻繁，請稍等一下再試。';
  if (out.kind === 'gate-redirect') return GATE_EXPIRED_TEXT;
  if (out.kind === 'network-error') return '連不上伺服器，請檢查網路後再試。';
  if (out.kind === 'server-error') return '伺服器出了問題，請稍後再試。';
  if (out.kind === 'bad-response') return '伺服器回應異常（可能剛更新版本），請重新整理頁面後再試。';
  if (out.kind === 'rejected') return '這個操作不被允許，請重新整理頁面後再試。';
  return '操作沒有完成，請重新整理頁面後再試。';
}

/** 欄位錯誤 → TextInput 的 status（沒有錯誤就不帶這個 prop） */
export const errorStatus = (message: string | null | undefined): {status?: {type: 'error'; message: string}} => (message ? {status: {type: 'error', message}} : {});
