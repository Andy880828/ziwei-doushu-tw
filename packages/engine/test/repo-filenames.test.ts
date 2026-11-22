// Windows 保留裝置名稱（CON、PRN、AUX、NUL、COM1–9、LPT1–9）不論副檔名都不能當檔名：
// Node 寫得出來，git 卻加不進去（2026-11-22 實測 `aux.ts`）。這支測試掃 packages/ 與 apps/ 擋住。
import { readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
const ROOT = resolve(import.meta.dirname, "../../..");
const SKIP = new Set(["node_modules", ".git", "dist"]);

export function reservedNames(dir: string): string[] {
  const hits: string[] = [];
  const walk = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (SKIP.has(e.name)) continue;
      if (RESERVED.test(e.name.split(".")[0]!)) hits.push(join(d, e.name));
      if (e.isDirectory()) walk(join(d, e.name));
    }
  };
  walk(dir);
  return hits;
}

describe("檔名不可用 Windows 保留裝置名稱", () => {
  it("規則本身：正例與反例", () => {
    for (const n of ["aux", "AUX", "nul", "com1", "lpt9", "con"]) expect(RESERVED.test(n), n).toBe(true);
    for (const n of ["auxiliary", "console", "null", "com", "com10", "lpt0"]) expect(RESERVED.test(n), n).toBe(false);
  });

  it("packages/ 與 apps/ 底下沒有保留名稱", () => {
    const files = readdirSync(join(ROOT, "packages"));
    expect(files.length, "空跑防護：packages/ 應該掃得到東西").toBeGreaterThan(0);
    const hits = ["packages", "apps"].flatMap((d) => {
      try {
        return reservedNames(join(ROOT, d));
      } catch {
        return []; // apps/ 尚未建立
      }
    });
    expect(hits).toEqual([]);
  });
});
