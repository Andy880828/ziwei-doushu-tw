import path from "node:path";
import { describe, expect, it } from "vitest";
import { resolveChecks, type Check } from "../src/verify.ts";
import { locateVhdx, VHDX_ENV, watchedDisks, type LocateDeps } from "../src/disk.ts";

const checks: Check[] = [
  { name: "sel-ok", scope: "selection", ok: true, detail: "d" },
  { name: "sel-bad", scope: "selection", ok: false, detail: "d" },
  { name: "lib-ok", scope: "library", ok: true, detail: "d" },
  { name: "all-bad", scope: "complete", ok: false, detail: "d" },
  { name: "all-ok", scope: "complete", ok: true, detail: "d" },
];
const statusOf = (rs: ReturnType<typeof resolveChecks>): Record<string, string> => Object.fromEntries(rs.map((r) => [r.name, r.status]));

describe("verify 的檢查母體", () => {
  it("全部年份：照實際結果印 PASS／FAIL，沒有 SKIP", () => {
    expect(statusOf(resolveChecks(checks, null, []))).toEqual({ "sel-ok": "PASS", "sel-bad": "FAIL", "lib-ok": "PASS", "all-bad": "FAIL", "all-ok": "PASS" });
  });

  it("部分年份：complete 一律 SKIP（就算它算出來是紅的），其餘照實際結果", () => {
    const rs = resolveChecks(checks, { years: [2026] }, []);
    expect(statusOf(rs)).toEqual({ "sel-ok": "PASS", "sel-bad": "FAIL", "lib-ok": "PASS", "all-bad": "SKIP", "all-ok": "SKIP" });
    expect(rs.find((r) => r.name === "all-bad")!.detail).toMatch(/部分年份（2026）/);
  });

  it("有年份驗證失敗：依逐年結果的項目不可顯示成 PASS；library 不受影響", () => {
    expect(statusOf(resolveChecks(checks, null, [1950]))).toEqual({ "sel-ok": "FAIL", "sel-bad": "FAIL", "lib-ok": "PASS", "all-bad": "FAIL", "all-ok": "FAIL" });
  });
});

describe("空間守門：從 vhdx 的實際位置推磁碟", () => {
  const E_VHDX = path.join("E:\\Docker\\DockerDesktopWSL", "disk", "docker_data.vhdx");
  const settings = path.join("C:\\Users\\u\\AppData\\Roaming", "Docker", "settings-store.json");
  const deps = (files: Record<string, string>, env: Record<string, string> = {}): LocateDeps => ({
    env: { APPDATA: "C:\\Users\\u\\AppData\\Roaming", LOCALAPPDATA: "C:\\Users\\u\\AppData\\Local", ...env },
    exists: (p) => p in files,
    readFile: (p) => files[p]!,
  });

  it("讀 Docker Desktop 設定的 CustomWslDistroDir，守 vhdx 所在的 E 與系統碟 C", () => {
    const loc = locateVhdx(deps({ [settings]: JSON.stringify({ CustomWslDistroDir: "E:\\Docker\\DockerDesktopWSL" }), [E_VHDX]: "" }));
    expect(loc.file).toBe(E_VHDX);
    expect(watchedDisks(loc)).toEqual(["C:/", "E:/"]);
  });

  it("環境變數優先；指向不存在的檔案就丟錯", () => {
    expect(locateVhdx(deps({ "D:\\x.vhdx": "" }, { [VHDX_ENV]: "D:\\x.vhdx" })).source).toBe(VHDX_ENV);
    expect(() => locateVhdx(deps({}, { [VHDX_ENV]: "D:\\x.vhdx" }))).toThrow(/不存在/);
  });

  it("設定指的位置沒有 vhdx、預設位置也沒有：丟錯，不默默守錯磁碟", () => {
    expect(() => locateVhdx(deps({ [settings]: JSON.stringify({ CustomWslDistroDir: "E:\\nowhere" }) }))).toThrow(/找不到實驗庫的 vhdx/);
  });

  it("沒有自訂位置時用 Docker 預設位置（C 槽），只守 C", () => {
    const def = path.join("C:\\Users\\u\\AppData\\Local", "Docker", "wsl", "disk", "docker_data.vhdx");
    const loc = locateVhdx(deps({ [def]: "" }));
    expect(watchedDisks(loc)).toEqual(["C:/"]);
  });
});
