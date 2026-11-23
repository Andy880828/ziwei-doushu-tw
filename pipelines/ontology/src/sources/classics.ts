// 古籍（上游 lib/classics/data/{quanshu,quanji,gusuifu}.ts）與維基文庫原文比對。
//
// 上游自稱「核心精选」，v4 內文也出現過「经维基文库善本全文核验查无，改引原文」：上游的古籍文字不一定是原文。
// 「公有領域」只給比對得到原文的段落；比對不到的是上游的改寫或白話，屬上游著作（MIT），不可標成古籍。
//
// 比對方法（全量，不是抽樣）：
//   1. 上游段落轉繁體（toTraditional），兩邊都只留漢字（去標點、空白、維基標記）；
//   2. 以長度 N_GRAM 的漢字片段在底本的片段集合裡查，算「被命中片段覆蓋的字數 ÷ 段落字數」＝覆蓋率；
//   3. 覆蓋率 ≥ PD_MIN_COVERAGE 才算古籍原文。門檻的依據見報告（全量分布是雙峰，中間沒有段落）。
// 底本：維基文庫《紫微斗數全書》卷一至卷三、續道藏《紫微斗數》（陳摶）。維基文庫沒有《紫微斗數全集》與《全書》卷四以後，
// 這部分比對不到時一律當成上游改寫——寧可少標公有領域，不可多標。
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { toTraditional } from "@ziwei/zh";
import { DERIVED_DIR, upstreamRel } from "./common.ts";
import type { SourceUnit } from "./registry.ts";

export const CLASSICS_DIR = "lib/classics/data";
export const CLASSICS_BOOKS = ["quanshu", "quanji", "gusuifu"] as const;

/** 底本：維基文庫頁面（pageid 固定，避免標題的簡繁與重新導向問題）。 */
export const WIKISOURCE_PAGES = [
  { pageid: 342316, title: "紫微斗數全書/卷一" },
  { pageid: 342317, title: "紫微斗數全書/卷二" },
  { pageid: 342318, title: "紫微斗數全書/卷三" },
  { pageid: 254072, title: "紫微斗數（續道藏，陳摶）" },
] as const;

export const N_GRAM = 6;
/** 覆蓋率門檻。原文段落的覆蓋率應接近 1（只差異體字），改寫段落是零星的固定詞組。 */
export const PD_MIN_COVERAGE = 0.8;

interface Paragraph {
  id: string;
  idx: number;
  text: string;
  translation?: string;
  niNote?: string;
}
interface Book {
  title: string;
  slug: string;
  chapters: { title: string; subtitle?: string; paragraphs: Paragraph[] }[];
}

export async function readClassics(upstream: string): Promise<SourceUnit[]> {
  const out: SourceUnit[] = [];
  for (const slug of CLASSICS_BOOKS) {
    const file = path.join(upstream, CLASSICS_DIR, `${slug}.ts`);
    const mod = (await import(pathToFileURL(file).href)) as Record<string, unknown>;
    const books = Object.values(mod).filter((v): v is Book => typeof v === "object" && v !== null && (v as Book).slug === slug);
    if (books.length !== 1) throw new Error(`${slug}.ts：找不到 slug=${slug} 的 Book 匯出`);
    const book = books[0]!;
    const src = readFileSync(file, "utf8").split(/\r?\n/u);
    book.chapters.forEach((ch, ci) => {
      for (const p of ch.paragraphs) {
        if (p.translation !== undefined || p.niNote !== undefined) throw new Error(`${slug} ${p.id}：有 translation／niNote 欄位，上游格式變了，要重審授權`);
        const line = src.findIndex((l) => l.includes(`id: '${p.id}'`)) + 1;
        if (line === 0) throw new Error(`${slug} ${p.id}：在原始檔找不到行號`);
        out.push({
          sourceId: "classics-mit", // 暫定；比對後由 classicsSourceId 決定
          key: `classics:${p.id}`,
          kind: "paragraph",
          text: p.text,
          path: upstreamRel(upstream, file),
          line,
          locator: { book: book.title, book_slug: slug, chapter: ch.title, chapter_no: ci + 1, subtitle: ch.subtitle ?? null, paragraph_id: p.id, idx: p.idx },
        });
      }
    });
  }
  return out;
}

// ── 維基文庫底本 ───────────────────────────────────────────────────────────

export interface WikiPage {
  pageid: number;
  title: string;
  revid: number;
  text: string;
}

const WIKI_CACHE = path.join(DERIVED_DIR, "wikisource");

/** 取底本：有快取就用快取（記 revid，重跑結果不變）；沒有才連線。請求只帶工具名稱，不帶任何使用者資料。 */
export async function loadWikisource(refresh = false): Promise<WikiPage[]> {
  mkdirSync(WIKI_CACHE, { recursive: true });
  const out: WikiPage[] = [];
  for (const p of WIKISOURCE_PAGES) {
    const cache = path.join(WIKI_CACHE, `${p.pageid}.json`);
    if (!refresh && existsSync(cache)) {
      out.push(JSON.parse(readFileSync(cache, "utf8")) as WikiPage);
      continue;
    }
    const url = "https://zh.wikisource.org/w/api.php?" + new URLSearchParams({ action: "query", format: "json", pageids: String(p.pageid), prop: "revisions", rvprop: "content|ids", rvslots: "main" });
    const r = await fetch(url, { headers: { "User-Agent": "ziwei-ontology-pipeline/0.1 (offline corpus check)" } });
    if (!r.ok) throw new Error(`維基文庫 pageid=${p.pageid} 回應 HTTP ${r.status}`);
    const j = (await r.json()) as { query?: { pages?: Record<string, { revisions?: { revid: number; slots: { main: { "*": string } } }[] }> } };
    const rev = j.query?.pages?.[String(p.pageid)]?.revisions?.[0];
    if (!rev) throw new Error(`維基文庫 pageid=${p.pageid} 沒有內容`);
    const page: WikiPage = { pageid: p.pageid, title: p.title, revid: rev.revid, text: rev.slots.main["*"] };
    if (page.text.length < 5000) throw new Error(`維基文庫 pageid=${p.pageid} 只有 ${page.text.length} 字，可能取錯頁`);
    writeFileSync(cache, JSON.stringify(page));
    out.push(page);
  }
  return out;
}

/** 只留漢字（CJK 基本區與擴充 A）。 */
export function hanOnly(s: string): string {
  return [...s].filter((ch) => /[㐀-䶿一-鿿]/u.test(ch)).join("");
}

/**
 * 異體字正規化：維基文庫底本與 toTraditional 的輸出在少數字上用不同字形（爲／為、於／于…）。
 * 只收實測出現過的對，兩邊都套。
 */
const VARIANTS: Readonly<Record<string, string>> = { 爲: "為", 衆: "眾", 羣: "群", 囘: "回", 説: "說" };
export function normalize(s: string): string {
  return [...hanOnly(s)].map((ch) => VARIANTS[ch] ?? ch).join("");
}

export interface CorpusIndex {
  grams: Set<string>;
  chars: number;
}

export function buildCorpusIndex(texts: readonly string[], n = N_GRAM): CorpusIndex {
  const grams = new Set<string>();
  let chars = 0;
  for (const t of texts) {
    const a = [...normalize(t)];
    chars += a.length;
    for (let i = 0; i + n <= a.length; i++) grams.add(a.slice(i, i + n).join(""));
  }
  return { grams, chars };
}

export interface Coverage {
  chars: number;
  covered: number;
  ratio: number;
  /** 最長的連續命中片段（報告用） */
  longest: string;
}

/** 段落（簡體）對底本的覆蓋率。 */
export function coverage(textS: string, idx: CorpusIndex, n = N_GRAM): Coverage {
  const a = [...normalize(toTraditional(textS))];
  const hit = new Uint8Array(a.length);
  for (let i = 0; i + n <= a.length; i++) if (idx.grams.has(a.slice(i, i + n).join(""))) hit.fill(1, i, i + n);
  const covered = hit.reduce((s, x) => s + x, 0);
  let longest = "";
  let start = -1;
  for (let i = 0; i <= a.length; i++) {
    if (i < a.length && hit[i]) {
      if (start < 0) start = i;
    } else if (start >= 0) {
      if (i - start > longest.length) longest = a.slice(start, i).join("");
      start = -1;
    }
  }
  return { chars: a.length, covered, ratio: a.length === 0 ? 0 : covered / a.length, longest };
}

export function classicsSourceId(c: Coverage): "classics-pd" | "classics-mit" {
  return c.ratio >= PD_MIN_COVERAGE ? "classics-pd" : "classics-mit";
}
