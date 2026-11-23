// 文字切分的唯一決定點：入庫（正規化形狀）與驗證（普查口徑）都從這裡取。
import { createHash } from "node:crypto";

/**
 * 入庫用的切行：只認 `\n`，不 trim、保留空字串與 `\r`。
 * 這樣 `joinLines(splitLines(s)) === s` 對任何字串都成立，正規化形狀才能逐字重組回原文。
 */
export function splitLines(text: string): string[] {
  return text.split("\n");
}

export function joinLines(lines: readonly string[]): string {
  return lines.join("\n");
}

/**
 * Python `str.isspace()` 認定的空白字元。普查（`data/derived/census/census.py`）用 `str.strip()`，
 * 而 JS 的 `trim()` 認定的集合不同（JS 多了 U+FEFF、少了 U+001C–U+001F 與 U+0085），
 * 用 `trim()` 重算普查數字會在這些字元上偏掉，所以照 Python 的集合自己實作。
 */
const PY_WHITESPACE = new Set<number>([
  0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x1c, 0x1d, 0x1e, 0x1f, 0x20, 0x85, 0xa0, 0x1680,
  0x2000, 0x2001, 0x2002, 0x2003, 0x2004, 0x2005, 0x2006, 0x2007, 0x2008, 0x2009, 0x200a,
  0x2028, 0x2029, 0x202f, 0x205f, 0x3000,
]);

/** 等同 Python 的 `s.strip()`（無參數）。以上字元都在 BMP，逐個 UTF-16 單元判斷即可。 */
export function pyStrip(s: string): string {
  let a = 0;
  let b = s.length;
  while (a < b && PY_WHITESPACE.has(s.charCodeAt(a))) a++;
  while (b > a && PY_WHITESPACE.has(s.charCodeAt(b - 1))) b--;
  return a === 0 && b === s.length ? s : s.slice(a, b);
}

/**
 * 標題判定，照 `census.py` 的 `HEADING = re.compile(r"^\*\*【.+】\*\*$")`。
 * Python 的 `.` 只排除 `\n`，JS 的 `.` 另外排除 `\r`、U+2028、U+2029，所以寫成 `[^\n]`。
 * 判定對象是已經 `pyStrip` 過的行（普查也是先 strip 再比對）。
 */
const HEADING = /^\*\*【[^\n]+】\*\*$/u;

export function isHeading(strippedLine: string): boolean {
  return HEADING.test(strippedLine);
}

/** 普查口徑的一行：strip 後非空才算。回傳 null 代表普查會丟掉這一行。 */
export function censusLine(rawLine: string): string | null {
  const s = pyStrip(rawLine);
  return s.length === 0 ? null : s;
}

/** 行與讀本共用的雜湊：UTF-8 位元組的 SHA-256。 */
export function sha256(text: string | Uint8Array): Buffer {
  return createHash("sha256").update(text).digest();
}
