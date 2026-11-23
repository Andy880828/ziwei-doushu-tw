// 康奈爾筆記（上游 research/nishi-video-reading/康奈尔笔记/Pxx/Pxx-康奈尔笔记.md，17 集）。
//
// 格式（上游 docs/康奈尔笔记模板.md 與實際檔案）：
//   # Pxx · 講次標題
//   > 整理說明（依據標記的定義）
//   ## 全集总结      → **通用规则**／**只在本例**／**不是排盘规则，是处世方法** 底下的條列
//   ## 目录          → 段落清單（不匯入）
//   ## 主題 → ### n　段落標題（時間、幀號）→ | 提示区 | 笔记区 | 表格 → **总结区** 條列 → **待核** 編號條列
//   命例另有重畫的命盤（<img>、命盤表格、〔叠图〕逐格轉寫）。
//
// 切分粒度：一個「提示＋筆記」表格列是一個單元（模板的基本單位：一個問題配它的依據），
// 全集總結與段落總結的每一條、待核的每一條各自是一個單元。
// 不匯入：標題、目录、整理說明、命盤（重畫的真人命例；上游也聲明不公開由命盤反推的生辰，而且它不是斷語）。
// 每一行都要被歸類；有任何一行落在「沒想到的形狀」就拒絕匯入，不默默丟掉。
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { SourceUnit } from "./registry.ts";
import { upstreamRel } from "./common.ts";

export const CORNELL_DIR = "research/nishi-video-reading/康奈尔笔记";
/** 上游 README：17 集。 */
export const CORNELL_EPISODES = 17;

export const CORNELL_KINDS = ["cue_note", "episode_summary", "section_summary", "pending_check"] as const;
export type CornellKind = (typeof CORNELL_KINDS)[number];

/** 不匯入的行，依種類計數（報告與驗證用）。 */
export const CORNELL_SKIPS = ["heading", "toc", "preface", "chart", "table_frame", "label"] as const;
export type CornellSkip = (typeof CORNELL_SKIPS)[number];

export interface CornellResult {
  units: SourceUnit[];
  episodes: string[];
  skipped: Record<CornellSkip, number>;
}

type Mode = "none" | "episode_summary" | "toc" | "cues" | "section_summary" | "pending" | "chart";

const CUE_HEADER = "| 提示区 | 笔记区 |";
const SEPARATOR_RE = /^\|(?:\s*:?-+:?\s*\|)+$/u;
/** 提示區＋筆記區的列：兩格，提示格是粗體。筆記格裡可能有「|」以外的任何東西。 */
const CUE_ROW_RE = /^\| (\*\*.+?\*\*) \| (.+) \|$/u;
const SECTION_RE = /^### (\d+)\s+(.+)$/u;

export function readCornell(upstream: string): CornellResult {
  const root = path.join(upstream, CORNELL_DIR);
  const episodes = readdirSync(root).filter((d) => /^P\d\d$/.test(d)).sort();
  if (episodes.length !== CORNELL_EPISODES) throw new Error(`康奈爾筆記有 ${episodes.length} 集，上游 README 寫 ${CORNELL_EPISODES} 集`);
  const units: SourceUnit[] = [];
  const skipped = Object.fromEntries(CORNELL_SKIPS.map((k) => [k, 0])) as Record<CornellSkip, number>;

  for (const ep of episodes) {
    const file = path.join(root, ep, `${ep}-康奈尔笔记.md`);
    const rel = upstreamRel(upstream, file);
    const lines = readFileSync(file, "utf8").split(/\r?\n/u);
    let mode: Mode = "none";
    let topic = "";
    let section: { no: number; title: string } | null = null;
    let summaryCategory = "";
    const seq = new Map<string, number>();
    const next = (k: string): number => {
      const n = (seq.get(k) ?? 0) + 1;
      seq.set(k, n);
      return n;
    };
    const push = (kind: CornellKind, text: string, lineNo: number, extra: Record<string, unknown>): void => {
      const sec = section ? `s${String(section.no).padStart(2, "0")}` : "ep";
      const n = next(`${sec}:${kind}`);
      units.push({
        sourceId: "cornell",
        key: `cornell:${ep}:${sec}:${kind}:${String(n).padStart(2, "0")}`,
        kind,
        text,
        path: rel,
        line: lineNo,
        locator: { episode: ep, topic: topic || null, section: section?.no ?? null, section_title: section?.title ?? null, ...extra },
      });
    };

    lines.forEach((raw, i) => {
      const lineNo = i + 1;
      const l = raw.trimEnd();
      if (l === "") return;
      const fail = (): never => {
        throw new Error(`${rel}:${lineNo}：沒想到的行（模式 ${mode}）：${l.slice(0, 60)}`);
      };
      if (l.startsWith("# ")) {
        skipped.heading++;
        return;
      }
      if (l.startsWith("## ")) {
        skipped.heading++;
        const h = l.slice(3).trim();
        section = null;
        if (h === "全集总结") mode = "episode_summary";
        else if (h === "目录") mode = "toc";
        else {
          mode = "none";
          topic = h;
        }
        return;
      }
      const sm = SECTION_RE.exec(l);
      if (sm) {
        skipped.heading++;
        section = { no: Number(sm[1]), title: sm[2]!.trim() };
        mode = "none";
        return;
      }
      if (l.startsWith("#")) return fail();
      if (l === "**总结区**") {
        skipped.label++;
        mode = "section_summary";
        return;
      }
      if (l === "**待核**") {
        skipped.label++;
        mode = "pending";
        return;
      }
      if (l === CUE_HEADER) {
        skipped.table_frame++;
        mode = "cues";
        return;
      }
      if (SEPARATOR_RE.test(l)) {
        skipped.table_frame++;
        return;
      }
      if (l.startsWith(">")) {
        skipped.preface++;
        return;
      }
      if (mode === "toc") {
        skipped.toc++;
        return;
      }
      // 命盤（重畫的真人命例）：圖、圖說、命盤表格、〔叠图〕逐格轉寫
      if (l.startsWith("<img ") || l.startsWith("<") || /^〔叠图〕这一例视频里只贴过/u.test(l) || /^按视频里这张盘/u.test(l) || /^注：图中/u.test(l) || /^同「.+」那张的命盘/u.test(l)) {
        skipped.chart++;
        mode = mode === "cues" ? "chart" : mode;
        return;
      }
      if (l.startsWith("|")) {
        if (mode === "cues") {
          const m = CUE_ROW_RE.exec(l);
          if (!m) return fail();
          if (!section) return fail();
          push("cue_note", l, lineNo, { cue: m[1] });
          return;
        }
        // 不在提示區表格裡的表格＝命盤表格
        skipped.chart++;
        mode = "chart";
        return;
      }
      if (mode === "episode_summary") {
        if (/^\*\*[^*]+\*\*$/u.test(l)) {
          skipped.label++;
          summaryCategory = l.slice(2, -2);
          return;
        }
        if (l.startsWith("- ")) {
          push("episode_summary", l, lineNo, { category: summaryCategory });
          return;
        }
        return fail();
      }
      if (mode === "section_summary") {
        if (!l.startsWith("- ")) return fail();
        const cat = /^- ([^：]+)：/u.exec(l)?.[1] ?? null;
        push("section_summary", l, lineNo, { category: cat });
        return;
      }
      if (mode === "pending") {
        const m = /^(\d+)\. /u.exec(l);
        if (!m) return fail();
        push("pending_check", l, lineNo, { item: Number(m[1]) });
        return;
      }
      if (mode === "chart") {
        skipped.chart++;
        return;
      }
      return fail();
    });
  }
  return { units, episodes, skipped };
}
