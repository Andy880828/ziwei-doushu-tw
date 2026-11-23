// 離線 CLI 的 log：時間、level、模組、訊息。不印連線字串與密碼。
type Level = "INFO" | "WARN" | "ERROR";

export function log(level: Level, module: string, msg: string): void {
  const line = `${new Date().toISOString()} ${level} [${module}] ${msg}\n`;
  (level === "INFO" ? process.stdout : process.stderr).write(line);
}

/** 完整的原始錯誤與 stack；pg 的錯誤另外帶出 SQLSTATE 與 detail。 */
export function describeError(e: unknown): string {
  if (e instanceof Error) {
    const pgFields = e as Error & { code?: string; detail?: string; where?: string };
    const extra = [pgFields.code && `code=${pgFields.code}`, pgFields.detail && `detail=${pgFields.detail}`, pgFields.where && `where=${pgFields.where}`]
      .filter(Boolean)
      .join(" ");
    return `${e.stack ?? e.message}${extra ? `\n  ${extra}` : ""}`;
  }
  return String(e);
}
