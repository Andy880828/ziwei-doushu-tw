// 空間守門：找出實驗庫 volume 實際吃的是哪個磁碟。
// Docker Desktop（WSL 2）把所有 volume 放在一個動態 vhdx 裡，容器內 df 看到的大小是假的。
// 2026-11-23 實測：這台機器的 vhdx 在 E:\Docker\DockerDesktopWSL\disk\docker_data.vhdx，不是 C 槽；
// 入庫 47 GiB 期間 C 槽剩餘一直沒動。所以要從 vhdx 的實際位置推磁碟，不能寫死。
import { existsSync, readFileSync, statfsSync } from "node:fs";
import path from "node:path";

/** 低於這個剩餘空間就停止派工並中止執行中的年份（P2-2 工作說明的硬限制）。 */
export const MIN_FREE_BYTES = 40 * 2 ** 30;

/** 明確指定 vhdx 檔的環境變數；設了就只信它。 */
export const VHDX_ENV = "LAB_PG_VHDX";
const VHDX_REL = path.join("disk", "docker_data.vhdx");

export interface VhdxLocation {
  file: string;
  /** 從哪裡得知的：環境變數、Docker Desktop 設定檔的 CustomWslDistroDir、或 Docker 的預設位置。 */
  source: string;
}

export interface LocateDeps {
  env: Record<string, string | undefined>;
  exists: (p: string) => boolean;
  readFile: (p: string) => string;
}

const realDeps: LocateDeps = { env: process.env, exists: existsSync, readFile: (p) => readFileSync(p, "utf-8") };

/**
 * 依序：`LAB_PG_VHDX` → `%APPDATA%\Docker\settings-store.json` 的 `CustomWslDistroDir` 底下的 disk\docker_data.vhdx
 * → Docker Desktop 預設的 `%LOCALAPPDATA%\Docker\wsl\disk\docker_data.vhdx`。
 * 找到的路徑必須真的存在，否則丟錯：守錯磁碟比不守更糟（看起來有守）。
 */
export function locateVhdx(deps: LocateDeps = realDeps): VhdxLocation {
  const explicit = deps.env[VHDX_ENV];
  if (explicit) {
    if (!deps.exists(explicit)) throw new Error(`${VHDX_ENV} 指向的檔案不存在：${explicit}`);
    return { file: explicit, source: VHDX_ENV };
  }
  const tried: string[] = [];
  const appData = deps.env.APPDATA;
  if (appData) {
    const settings = path.join(appData, "Docker", "settings-store.json");
    if (deps.exists(settings)) {
      const dir = (JSON.parse(deps.readFile(settings)) as { CustomWslDistroDir?: string }).CustomWslDistroDir;
      if (dir) {
        const file = path.join(dir, VHDX_REL);
        if (deps.exists(file)) return { file, source: `${settings} 的 CustomWslDistroDir` };
        tried.push(file);
      }
    }
  }
  const local = deps.env.LOCALAPPDATA;
  if (local) {
    const file = path.join(local, "Docker", "wsl", VHDX_REL);
    if (deps.exists(file)) return { file, source: "Docker Desktop 預設位置" };
    tried.push(file);
  }
  throw new Error(`找不到實驗庫的 vhdx（試過：${tried.join("、") || "無"}）；請以 ${VHDX_ENV} 指定 docker_data.vhdx 的完整路徑`);
}

/** 要守的磁碟：vhdx 所在的磁碟，加上系統碟 C（Docker 的暫存與 WSL 的其他檔案在那裡）。 */
export function watchedDisks(vhdx: VhdxLocation): string[] {
  const root = path.parse(path.resolve(vhdx.file)).root.replaceAll("\\", "/");
  return [...new Set(["C:/", root.toUpperCase()])];
}

export function freeOf(disk: string): number {
  const s = statfsSync(disk);
  return s.bavail * s.bsize;
}

export const gib = (b: number): string => `${(b / 2 ** 30).toFixed(1)} GiB`;

/** 被守的磁碟中剩餘最少的那個。 */
export function lowestFree(disks: readonly string[]): { disk: string; bytes: number } {
  let low = { disk: "", bytes: Infinity };
  for (const disk of disks) {
    const bytes = freeOf(disk);
    if (bytes < low.bytes) low = { disk, bytes };
  }
  return low;
}

export function freeLabel(disks: readonly string[]): string {
  return disks.map((d) => `${d.slice(0, 2)} 剩餘 ${gib(freeOf(d))}`).join("、");
}
