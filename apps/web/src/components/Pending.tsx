import type {ReactNode} from 'react';

interface PendingProps {
  /** 這塊之後會放什麼 */
  what: string;
  /** 由哪個工作包接上，寫給開發者與使用者都看得懂的名稱 */
  until: string;
  children?: ReactNode;
}

/**
 * 骨架階段的佔位：明白寫出「尚未接上」與由哪個工作包接上，不假裝有功能。
 * 全站的佔位一律用這個元件，接上功能時用 grep `<Pending` 就找得到全部。
 */
export function Pending({what, until, children}: PendingProps) {
  return (
    <div className="pending" role="note">
      <p className="pending-title">
        <span className="pending-tag">尚未接上</span>
        {what}
      </p>
      <p className="pending-until">預定在「{until}」完成。</p>
      {children}
    </div>
  );
}
