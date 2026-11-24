// migration checksum 不受換行影響（P6-W7 實測：worktree checkout 成 CRLF，已套用的 migration 被誤判成「被改過」）。
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { listMigrations, migrationChecksum } from "../src/db/migrate.ts";

const DIR = fileURLToPath(new URL("../src/db/migrations/", import.meta.url));

describe("migration checksum", () => {
  it("空跑防護：repo 裡有 migration", () => {
    expect(listMigrations(DIR).length).toBeGreaterThanOrEqual(2);
  });

  it("同一份內容的 LF 與 CRLF 版本 checksum 相同", () => {
    const tmp = mkdtempSync(join(tmpdir(), "mig-crlf-")) + "/";
    for (const m of listMigrations(DIR)) {
      const lf = readFileSync(DIR + m.name, "utf8").replace(/\r\n/g, "\n");
      writeFileSync(tmp + m.name, lf.replace(/\n/g, "\r\n"));
    }
    const original = listMigrations(DIR).map((m) => m.checksum);
    const crlf = listMigrations(tmp).map((m) => m.checksum);
    expect(crlf).toEqual(original);
  });

  it("內容真的改了 checksum 就不同（反例）", () => {
    expect(migrationChecksum("SELECT 1;\n")).not.toBe(migrationChecksum("SELECT 2;\n"));
    expect(migrationChecksum("SELECT 1;\r\n")).toBe(migrationChecksum("SELECT 1;\n"));
  });

  it("與既有資料庫的紀錄相容：0001 的 checksum 是 LF 版的雜湊", () => {
    // 本機部署與產品庫 schema_migrations 實測的值（2026-11-24）
    expect(listMigrations(DIR).find((m) => m.version === "0001")?.checksum.slice(0, 12)).toBe("0d8cc3cc70a4");
  });
});
