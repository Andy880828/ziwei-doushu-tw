// P2-4 外部來源（古籍、倪師原話、康奈爾筆記）的共用：上游 clone 的位置與版本、繁體轉換的口徑。
//
// 上游 clone 唯讀（AGENTS.md「上游與資料」）：這裡只讀檔，不寫。
// 版本釘在 UPSTREAM_COMMIT：上游 HEAD 不同就拒絕匯入，否則 source 欄記的 commit 會是假的。
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { toTraditional } from "@ziwei/zh";
import { REPO_ROOT } from "../manifest.ts";
import type { ResidualDetector } from "../units/residual.ts";

/** 匯入所依據的上游 commit。上游更新後要重審來源與授權，再改這裡。 */
export const UPSTREAM_COMMIT = "39c0abd3b8dac609975dddfadd4d4e1d3a978deb";
export const UPSTREAM_COMMIT_SHORT = UPSTREAM_COMMIT.slice(0, 8);

/** 上游 clone 的位置：環境變數 UPSTREAM_DIR，否則是本 repo 旁邊的 ziwei-doushu（與 engine/baseline 同一口徑）。 */
export function upstreamDir(): string {
  const dir = process.env.UPSTREAM_DIR ?? path.resolve(REPO_ROOT, "../ziwei-doushu");
  if (!existsSync(path.join(dir, "docs/tianji-ziwei/entries.jsonl"))) throw new Error(`找不到上游 clone：${dir}（可用環境變數 UPSTREAM_DIR 指定）`);
  return dir;
}

/** 斷言上游 HEAD 等於 UPSTREAM_COMMIT，而且要讀的路徑沒有未提交的改動。 */
export function assertUpstreamPinned(dir: string, paths: readonly string[]): void {
  const head = execFileSync("git", ["-C", dir, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  if (head !== UPSTREAM_COMMIT) throw new Error(`上游 HEAD 是 ${head}，不是匯入釘住的 ${UPSTREAM_COMMIT}；上游更新後要先重審來源與授權`);
  const dirty = execFileSync("git", ["-C", dir, "status", "--porcelain", "--", ...paths], { encoding: "utf8" }).trim();
  if (dirty !== "") throw new Error(`上游的來源檔有未提交的改動，source 欄記的 commit 會不準：\n${dirty}`);
}

/** 衍生物（快取的維基文庫原文、LLM 草稿）放 data/derived/sources/，不進版控。 */
export const DERIVED_DIR = path.join(REPO_ROOT, "data", "derived", "sources");

/** 上游路徑轉成 repo 相對、正斜線的寫法（寫進 source 欄）。 */
export function upstreamRel(dir: string, abs: string): string {
  return path.relative(dir, abs).split(path.sep).join("/");
}

// ── 繁體轉換 ────────────────────────────────────────────────────────────────
//
// @ziwei/zh 的 toTraditional 只能吃簡體：已經是繁體的字（斗、干、里…）會被誤轉（見 packages/zh）。
// 上游這三份來源是簡體，但倪師原話偶有夾雜的繁體字（例：簡體句子裡出現「財」「決」）。口徑：
//   - simplified：沒有「繁體才有」的字 → 經 toTraditional；
//   - traditional：沒有「簡體才有」的字、但有「繁體才有」的字 → 原文就是繁體，不經 toTraditional；
//   - mixed：兩種都有 → 經 toTraditional，並斷言原文裡每個「繁體才有」的字在輸出的同一位置原樣保留
//     （OpenCC 的簡→繁是逐字等長的；不等長就拒絕，交人工處理）。
export const SCRIPTS = ["simplified", "traditional", "mixed"] as const;
export type Script = (typeof SCRIPTS)[number];

export interface ScriptDetector {
  classify(s: string): Script;
  /** 依口徑轉繁體；回傳 [繁體, 判定] */
  convert(s: string): { t: string; script: Script };
}

export function scriptDetector(residual: ResidualDetector, tradOnly: ReadonlySet<string>): ScriptDetector {
  // 「有簡體」用殘留偵測器判斷（術語保護表與詞組的繁體側不算），否則繁體的「斗數」「天干」會被當成簡體。
  const classify = (s: string): Script => {
    const simp = residual.find(s).length > 0;
    let trad = false;
    for (const ch of s) if (tradOnly.has(ch)) trad = true;
    if (trad && !simp) return "traditional";
    if (trad && simp) return "mixed";
    return "simplified";
  };
  return {
    classify,
    convert(s: string) {
      const script = classify(s);
      if (script === "traditional") return { t: s, script };
      const t = toTraditional(s);
      if (script === "mixed") {
        const a = [...s];
        const b = [...t];
        if (a.length !== b.length) throw new Error(`繁簡混雜的文字轉換後長度不同，無法確認繁體字原樣保留：${s.slice(0, 40)}`);
        a.forEach((ch, i) => {
          if (tradOnly.has(ch) && b[i] !== ch) throw new Error(`繁簡混雜的文字裡，繁體字「${ch}」被轉成「${b[i]}」：${s.slice(0, 40)}`);
        });
      }
      return { t, script };
    },
  };
}

/**
 * 「繁體才有」的字集合：掃過 CJK 基本區與擴充 A 區的每個「簡體才有」字，取它經 toTraditional 的輸出字元，
 * 扣掉本身也是「簡體才有」的字，再扣掉「經 toTraditional 會變」的字（代表字典也把它當簡體看）。
 * 得到的字都是 toTraditional 的不動點，而且只會出現在繁體文字裡。
 */
export function traditionalOnlyChars(residual: ResidualDetector): Set<string> {
  const out = new Set<string>();
  const ranges: [number, number][] = [[0x3400, 0x4dbf], [0x4e00, 0x9fff]];
  for (const [lo, hi] of ranges) {
    for (let cp = lo; cp <= hi; cp++) {
      const s = String.fromCodePoint(cp);
      if (!residual.isSimplifiedOnly(s)) continue;
      for (const ch of toTraditional(s)) {
        if (ch === s || residual.isSimplifiedOnly(ch)) continue;
        if (toTraditional(ch) !== ch) continue;
        out.add(ch);
      }
    }
  }
  if (out.size < 1000) throw new Error(`「繁體才有」只有 ${out.size} 字，推導可能錯誤`);
  return out;
}
