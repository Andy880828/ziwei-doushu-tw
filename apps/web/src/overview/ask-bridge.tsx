// 總覽的固定追問要送進對話，但總覽在 TalkSection 之外，拿不到對話面板裡的 chat.send。
// 這裡放一個很薄的橋：對話面板（有 useAgentChat 的那一個）呼叫 useRegisterAsk 登記自己的 send 與「現在能不能問」，
// 總覽用 useAsk 讀。沒有登記（匿名、沒保存、對話紀錄還在載入、面板已卸載）時 useAsk 回 null，追問按鈕就是停用的——
// 不會有「按了沒反應」的狀態。
import {createContext, useContext, useEffect, useMemo, useState} from 'react';
import type {ReactNode} from 'react';

export interface Ask {
  send: (text: string) => void;
  /** 回答進行中或有反問待答時是 false */
  canAsk: boolean;
}

interface BridgeValue {
  ask: Ask | null;
  register: (a: Ask | null) => void;
}

const Ctx = createContext<BridgeValue | null>(null);

export function AskBridgeProvider({children}: {children: ReactNode}) {
  const [ask, register] = useState<Ask | null>(null);
  const value = useMemo(() => ({ask, register}), [ask]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** 總覽讀：null＝現在沒有對話面板 */
export function useAsk(): Ask | null {
  return useContext(Ctx)?.ask ?? null;
}

/** 對話面板登記；卸載時自動撤銷。沒有 Provider（例如單獨渲染對話面板的測試）時什麼都不做 */
export function useRegisterAsk(send: Ask['send'], canAsk: boolean): void {
  const register = useContext(Ctx)?.register;
  useEffect(() => {
    if (!register) return;
    register({send, canAsk});
    return () => register(null);
  }, [register, send, canAsk]);
}
