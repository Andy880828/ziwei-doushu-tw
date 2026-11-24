// 表單選了農曆之後，向後端查這一年的閏月與每月天數。
//
// 查詢的鍵是（設定組、紀元、年份）：同一把鍵只問一次（結果放在這個畫面的記憶體 Map），輸入中的年份以 300ms 去抖，
// 新的查詢會取消舊的。民國年原樣送給後端換算，這裡不做換算。
// 查不到（斷線、429、5xx、回應不符契約）一律是 unavailable，不快取：下次改年份或換回來時會再試一次。
import {useEffect, useRef, useState} from 'react';
import type {LunarYearQuery} from '@ziwei/contracts';
import {fetchLunarYear} from '../api/client';
import {YEAR_SYSTEMS} from './birth-form';
import type {BirthFormState} from './birth-form';
import type {LunarYearState} from './lunar-year';

const DEBOUNCE_MS = 300;
/** 路徑年份的位數上限與契約的 LUNAR_YEAR_PARAM_PATTERN 一致（6 位）；超過的一定被後端 400，不必送 */
const MAX_ABS_YEAR = 999_999;

interface Key {
  year: number;
  query: LunarYearQuery;
}

/** 這個表單狀態要不要查、查什麼。不是農曆、年份沒填、不是整數 → null */
export function lunarYearKeyOf(form: Pick<BirthFormState, 'dateCalendar' | 'yearSystem' | 'year' | 'profile'>): Key | null {
  if (form.dateCalendar !== 'lunar') return null;
  if (form.year === null || !Number.isInteger(form.year) || Math.abs(form.year) > MAX_ABS_YEAR) return null;
  const era = YEAR_SYSTEMS[form.yearSystem].lunarEra;
  return {year: form.year, query: {profile: form.profile, ...(era === null ? {} : {era})}};
}

const cacheKey = (k: Key): string => `${k.query.profile}|${k.query.era ?? 'gregorian'}|${k.year}`;

export function useLunarYear(form: BirthFormState): LunarYearState {
  const cache = useRef(new Map<string, LunarYearState>());
  const key = lunarYearKeyOf(form);
  const id = key === null ? null : cacheKey(key);
  const [state, setState] = useState<{id: string | null; value: LunarYearState}>({id: null, value: {kind: 'idle'}});

  useEffect(() => {
    if (key === null || id === null) {
      setState({id: null, value: {kind: 'idle'}});
      return;
    }
    const cached = cache.current.get(id);
    if (cached) {
      setState({id, value: cached});
      return;
    }
    setState({id, value: {kind: 'loading'}});
    const ac = new AbortController();
    const timer = setTimeout(() => {
      fetchLunarYear(key.year, key.query, {signal: ac.signal})
        .then((out) => {
          let value: LunarYearState = {kind: 'unavailable'};
          if (out.kind === 'response') {
            const r = out.response;
            value = r.kind === 'lunar-year' ? {kind: 'known', info: r} : {kind: 'not-accepted', reason: r.reason, accepted: r.accepted};
            cache.current.set(id, value);
          }
          setState({id, value});
        })
        .catch((err: unknown) => {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          setState({id, value: {kind: 'unavailable'}});
        });
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      ac.abort();
    };
    // key 由 id 完全決定；用 id 當相依，避免每次 render 重建物件就重查
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // 鍵剛換、effect 還沒跑完的那一個 render：不拿上一把鍵的答案來用
  if (id === null) return {kind: 'idle'};
  return state.id === id ? state.value : (cache.current.get(id) ?? {kind: 'loading'});
}
