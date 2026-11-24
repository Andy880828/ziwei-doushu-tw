import type {ColorMode} from '../color-mode';
import {TID} from '../testids';

// 圖示：目前是亮色顯示「日」、暗色顯示「月」；按鈕名稱說的是「按下去會變成什麼」（改用暗色／改用亮色）
function ModeIcon({dark}: {dark: boolean}) {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
      {dark ? (
        <path d="M19.5 14.6A8 8 0 0 1 9.4 4.5a8 8 0 1 0 10.1 10.1z" fill="currentColor" />
      ) : (
        <g>
          <path d="M12 7.2c2.6-.2 4.9 1.9 4.8 4.6-.1 2.7-2.2 4.8-4.9 4.7-2.5-.1-4.6-2.3-4.4-4.9.1-2.4 2.2-4.2 4.5-4.4z" fill="currentColor" />
          <path d="M12 2.6v2.2M12 19.2v2.2M2.6 12h2.2M19.2 12h2.2M5.4 5.4l1.5 1.5M17.1 17.1l1.5 1.5M18.6 5.4l-1.5 1.5M6.9 17.1l-1.5 1.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </g>
      )}
    </svg>
  );
}

export function ThemeToggle({colorMode}: {colorMode: ColorMode}) {
  const dark = colorMode.resolved === 'dark';
  return (
    // 原生 button：Astryx IconButton 會讓入口 chunk 多 1.4 KB gzip（P7-W3 實測），而外殼是每頁都載入的
    <button type="button" className="shell-mode" data-testid={TID.themeToggle} aria-label={dark ? '改用亮色' : '改用暗色'} onClick={colorMode.toggle}>
      <ModeIcon dark={dark} />
    </button>
  );
}
