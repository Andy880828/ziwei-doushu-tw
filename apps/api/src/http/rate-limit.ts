// 固定窗口的失敗次數計數器（記憶體內）。用在登入與註冊。
//
// 已知限制：只在單一程序內有效，重啟就歸零，多個 API 程序之間不共享。
// 目前部署是單一程序（docs/ARCHITECTURE.md「部署拓撲」）；重評觸發條件：API 跑超過一個程序時，
// 改存 PostgreSQL（例如以 key 為主鍵的 UPSERT），不另引 Redis。
export interface RateLimitRule {
  /** 窗口內最多幾次 */
  limit: number;
  windowMs: number;
}

export class RateLimiter {
  private readonly hits = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private readonly rule: RateLimitRule,
    private readonly now: () => number = Date.now,
  ) {}

  /** 還剩幾秒才解除；沒被擋回傳 null。不增加次數。 */
  blockedFor(key: string): number | null {
    const e = this.hits.get(key);
    const t = this.now();
    if (!e || e.resetAt <= t) return null;
    return e.count >= this.rule.limit ? Math.ceil((e.resetAt - t) / 1000) : null;
  }

  hit(key: string): void {
    const t = this.now();
    const e = this.hits.get(key);
    if (!e || e.resetAt <= t) this.hits.set(key, { count: 1, resetAt: t + this.rule.windowMs });
    else e.count++;
    if (this.hits.size > 50_000) this.sweep(t);
  }

  reset(key: string): void {
    this.hits.delete(key);
  }

  private sweep(t: number): void {
    for (const [k, e] of this.hits) if (e.resetAt <= t) this.hits.delete(k);
  }
}
