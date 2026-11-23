// v4 資料集 MANIFEST 的讀取與每年的斷言。
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

export interface ManifestYear {
  year: number;
  charts: number;
  readings: number;
  rawBytes: number;
  zstBytes: number;
  sha256: string;
}

export interface Manifest {
  dataset: string;
  releaseTag: string;
  license: string;
  topics: string[];
  totalCharts: number;
  totalReadings: number;
  rawBytes: number;
  files: ManifestYear[];
}

/** repo 根目錄；本套件位於 `pipelines/ontology/src`。 */
export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
export const DEFAULT_RAW_DIR = path.join(REPO_ROOT, "data", "raw", "v4");

function need<T>(v: T | undefined, what: string): T {
  if (v === undefined || v === null) throw new Error(`MANIFEST 缺少欄位 ${what}`);
  return v;
}

export function parseManifest(json: string): Manifest {
  const m = JSON.parse(json) as Partial<Manifest>;
  const files = need(m.files, "files");
  const topics = need(m.topics, "topics");
  if (topics.length !== 13) throw new Error(`MANIFEST topics 應為 13 個，實際 ${topics.length}`);
  for (const t of topics) {
    // 主題 id 會直接當成欄名，只允許小寫英文字母
    if (!/^[a-z]+$/.test(t)) throw new Error(`MANIFEST topic 不是合法欄名：${t}`);
  }
  return {
    dataset: need(m.dataset, "dataset"),
    releaseTag: need(m.releaseTag, "releaseTag"),
    license: need(m.license, "license"),
    topics,
    totalCharts: need(m.totalCharts, "totalCharts"),
    totalReadings: need(m.totalReadings, "totalReadings"),
    rawBytes: need(m.rawBytes, "rawBytes"),
    files,
  };
}

export function loadManifest(file: string): Manifest {
  return parseManifest(readFileSync(file, "utf-8"));
}

export interface YearObserved {
  charts: number;
  rawBytes: number;
  zstSha256: string;
}

/** 一年的實際讀到的量必須與 MANIFEST 完全相等；不等就整年失敗（呼叫端負責 rollback）。 */
export function assertYearMatchesManifest(expected: ManifestYear, seen: YearObserved): void {
  const problems: string[] = [];
  if (seen.charts === 0) problems.push("空跑：沒有解析到任何紀錄");
  if (seen.charts !== expected.charts) problems.push(`charts ${seen.charts} ≠ MANIFEST ${expected.charts}`);
  if (seen.rawBytes !== expected.rawBytes) problems.push(`rawBytes ${seen.rawBytes} ≠ MANIFEST ${expected.rawBytes}`);
  if (seen.zstSha256 !== expected.sha256) problems.push(`壓縮檔 sha256 ${seen.zstSha256} ≠ MANIFEST ${expected.sha256}`);
  if (problems.length > 0) throw new ManifestMismatchError(expected.year, problems);
}

export class ManifestMismatchError extends Error {
  readonly year: number;
  readonly problems: string[];
  constructor(year: number, problems: string[]) {
    super(`${year} 年與 MANIFEST 不符：${problems.join("；")}`);
    this.name = "ManifestMismatchError";
    this.year = year;
    this.problems = problems;
  }
}
