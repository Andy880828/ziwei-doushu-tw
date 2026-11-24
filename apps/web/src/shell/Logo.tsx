// LOGO「北辰」：一顆不規則墨點，外圍一道缺口的繞行弧（P7-M1 定案；單色、currentColor）。
// public/favicon.svg 是同一組路徑，改這裡要一起改。
export function Logo({size = 28}: {size?: number}) {
  return (
    <svg className="shell-logo" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <path d="M16 9.2c3.9-.4 7.2 2.7 6.9 6.6-.3 4-3.4 6.9-7.2 6.5-3.7-.4-6.4-3.6-5.7-7.3.6-3.2 3.1-5.5 6-5.8z" fill="currentColor" />
      <path d="M26.4 11.2A12.2 12.2 0 1 1 9.2 5.4" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}
