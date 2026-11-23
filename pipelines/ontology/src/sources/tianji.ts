// 倪師原話（上游 docs/tianji-ziwei）：entries.jsonl 一行一條，共 1,848 條。
// 講次名稱（2上…24下）與段落標題（§n）取自各講次的 md 檔；每一條都要在 md 裡找到同一筆（part＋時間＋原話），
// 對不上就拒絕匯入——兩份是同一批內容的兩種形式（上游 README），對不上代表上游自己不一致。
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { SourceUnit } from "./registry.ts";
import { upstreamRel } from "./common.ts";

export const TIANJI_DIR = "docs/tianji-ziwei";
/** 上游 README 寫明的條數。 */
export const TIANJI_EXPECTED = 1848;

interface Entry {
  book: string;
  h2: string;
  h3: string;
  quote: string;
  section: number;
  t_hms: string;
  note: string;
  bvid: string;
  part: number;
}

const ENTRY_KEYS = ["book", "h2", "h3", "quote", "section", "t_hms", "note", "bvid", "part"] as const;

function parseEntry(raw: unknown, where: string): Entry {
  if (typeof raw !== "object" || raw === null) throw new Error(`${where}：不是物件`);
  const o = raw as Record<string, unknown>;
  const extra = Object.keys(o).filter((k) => !(ENTRY_KEYS as readonly string[]).includes(k));
  if (extra.length > 0) throw new Error(`${where}：多出欄位 ${extra.join(",")}（上游格式變了，要重審）`);
  for (const k of ["book", "h2", "h3", "quote", "t_hms", "note", "bvid"] as const) if (typeof o[k] !== "string") throw new Error(`${where}：${k} 不是字串`);
  for (const k of ["section", "part"] as const) if (!Number.isInteger(o[k])) throw new Error(`${where}：${k} 不是整數`);
  if ((o.quote as string).trim() === "") throw new Error(`${where}：quote 是空的`);
  if (!/^\d\d:\d\d:\d\d$/.test(o.t_hms as string)) throw new Error(`${where}：t_hms 格式不對`);
  return o as unknown as Entry;
}

interface MdLine {
  lecture: string;
  sectionTitle: string;
  file: string;
  line: number;
}

/** md 的條目行：`- [00:01:07](https://www.bilibili.com/video/BV…?p=3&t=67) 「原话」〔考据〕　<sub>册目</sub>` */
const MD_ITEM_RE = /^- \[(\d\d:\d\d:\d\d)\]\(https:\/\/www\.bilibili\.com\/video\/(BV\w+)\?p=(\d+)&t=\d+\) 「(.*)」(?:〔.*〕)?　<sub>.*<\/sub>$/u;

function mdIndex(dir: string): Map<string, MdLine[]> {
  const idx = new Map<string, MdLine[]>();
  const files = readdirSync(dir).filter((f) => f.endsWith(".md") && f !== "README.md" && f !== "LICENSE.md");
  for (const f of files) {
    const lines = readFileSync(path.join(dir, f), "utf8").split(/\r?\n/u);
    const lecture = /^# (\S+) · /u.exec(lines[0] ?? "")?.[1];
    if (!lecture) throw new Error(`${f}：第一行不是「# 講次 · …」`);
    let sectionTitle = "";
    lines.forEach((l, i) => {
      if (l.startsWith("## ")) sectionTitle = l.slice(3).trim();
      if (!l.startsWith("- [")) return;
      const m = MD_ITEM_RE.exec(l);
      if (!m) throw new Error(`${f}:${i + 1}：條目行格式不對`);
      const key = `${m[2]}|${m[3]}|${m[1]}|${m[4]}`;
      const arr = idx.get(key) ?? [];
      arr.push({ lecture, sectionTitle, file: f, line: i + 1 });
      idx.set(key, arr);
    });
  }
  return idx;
}

export function readTianji(upstream: string): SourceUnit[] {
  const dir = path.join(upstream, TIANJI_DIR);
  const jsonl = path.join(dir, "entries.jsonl");
  const md = mdIndex(dir);
  const rows = readFileSync(jsonl, "utf8").split(/\r?\n/u);
  if (rows.at(-1) === "") rows.pop();
  const out: SourceUnit[] = [];
  rows.forEach((row, i) => {
    const where = `entries.jsonl:${i + 1}`;
    const e = parseEntry(JSON.parse(row), where);
    const key = `${e.bvid}|${e.part}|${e.t_hms}|${e.quote}`;
    const hit = md.get(key)?.shift();
    if (!hit) throw new Error(`${where}：在講次 md 裡找不到同一條（p=${e.part} ${e.t_hms}）`);
    const [h, m, s] = e.t_hms.split(":").map(Number) as [number, number, number];
    out.push({
      sourceId: "tianji",
      key: `tianji:${String(i + 1).padStart(4, "0")}`,
      kind: "quote",
      text: e.quote,
      path: upstreamRel(upstream, jsonl),
      line: i + 1,
      locator: {
        lecture: hit.lecture,
        md: `${TIANJI_DIR}/${hit.file}:${hit.line}`,
        md_section: hit.sectionTitle,
        bvid: e.bvid,
        part: e.part,
        t_hms: e.t_hms,
        url: `https://www.bilibili.com/video/${e.bvid}?p=${e.part}&t=${h * 3600 + m * 60 + s}`,
        section: e.section,
        book: e.book,
        h2: e.h2,
        h3: e.h3,
        note: e.note,
      },
    });
  });
  const left = [...md.values()].reduce((n, a) => n + a.length, 0);
  if (left !== 0) throw new Error(`講次 md 裡有 ${left} 條在 entries.jsonl 找不到`);
  if (out.length !== TIANJI_EXPECTED) throw new Error(`倪師原話 ${out.length} 條，上游 README 寫 ${TIANJI_EXPECTED} 條`);
  return out;
}
