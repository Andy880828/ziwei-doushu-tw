// 亮暗模式：預設跟隨系統；使用者切換過就記在這台瀏覽器（localStorage 只是便利，讀寫失敗就退回跟隨系統）。
import {useCallback, useEffect, useState} from 'react';

export type ResolvedMode = 'light' | 'dark';
export type ModeSetting = ResolvedMode | 'system';

const STORAGE_KEY = 'ziwei.color-mode';
const DARK_QUERY = '(prefers-color-scheme: dark)';

function readSetting(): ModeSetting {
  try {
    const v = window.localStorage.getItem(STORAGE_KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system';
  }
}

function writeSetting(v: ResolvedMode): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, v);
  } catch {
    // 私密視窗或封鎖網站資料時寫不進去：本次瀏覽仍會切換，只是不記住
  }
}

export interface ColorMode {
  /** 傳給 Astryx <Theme mode>：使用者沒選過時是 system */
  mode: ModeSetting;
  /** 實際畫出來的模式，給切換按鈕決定文字 */
  resolved: ResolvedMode;
  toggle: () => void;
}

export function useColorMode(): ColorMode {
  const [mode, setMode] = useState<ModeSetting>(readSetting);
  const [systemDark, setSystemDark] = useState(() => window.matchMedia(DARK_QUERY).matches);

  useEffect(() => {
    const mql = window.matchMedia(DARK_QUERY);
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, []);

  const resolved: ResolvedMode = mode === 'system' ? (systemDark ? 'dark' : 'light') : mode;

  const toggle = useCallback(() => {
    const next: ResolvedMode = resolved === 'dark' ? 'light' : 'dark';
    writeSetting(next);
    setMode(next);
  }, [resolved]);

  return {mode, resolved, toggle};
}
