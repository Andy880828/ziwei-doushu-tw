// 這次瀏覽排出來的命盤：排盤頁寫入、命盤頁讀出。
// 只放在記憶體：出生資料是個資，不寫進 localStorage／sessionStorage，也不放進網址。
// 代價是重新整理命盤頁就要回去重排；保存過的命盤由網址的 ?id= 指定，重新整理時從帳號 API 重算（見 ChartViewScreen）。
import {createContext, useCallback, useContext, useMemo, useRef, useState} from 'react';
import type {ReactNode} from 'react';
import type {ChartDto, ComputeChartRequest, TimeLayersDto} from '@ziwei/contracts';

export interface ChartSession {
  /** 送出的請求（回顯使用者輸入的民國年、鐘點與縣市） */
  request: ComputeChartRequest;
  chart: ChartDto;
  timeLayers: TimeLayersDto;
  /** 使用者填的稱呼；保存命盤時當成命盤名稱，否則不送後端 */
  nickname: string;
  /** 已保存：命盤 id 與名稱（AI 解讀與對話紀錄都掛在保存的命盤上）；匿名排的盤是 null */
  saved: {id: string; name: string} | null;
}

interface ChartSessionValue {
  session: ChartSession | null;
  setSession: (s: ChartSession) => void;
  /** 這次瀏覽看過安星順序的命盤（鍵見 chart/reveal.ts 的 chartRevealKey）；只在記憶體，重新整理就清空 */
  hasSeenReveal: (key: string) => boolean;
  markRevealSeen: (key: string) => void;
}

const Ctx = createContext<ChartSessionValue | null>(null);

export function ChartSessionProvider({children}: {children: ReactNode}) {
  const [session, setSession] = useState<ChartSession | null>(null);
  const seen = useRef(new Set<string>());
  const hasSeenReveal = useCallback((key: string) => seen.current.has(key), []);
  const markRevealSeen = useCallback((key: string) => {
    seen.current.add(key);
  }, []);
  const value = useMemo(() => ({session, setSession, hasSeenReveal, markRevealSeen}), [session, hasSeenReveal, markRevealSeen]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useChartSession(): ChartSessionValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useChartSession 必須在 ChartSessionProvider 內使用');
  return v;
}
