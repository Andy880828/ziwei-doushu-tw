import { mkdtempSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { describe, expect, it } from "vitest";
import { assertYearMatchesManifest, ManifestMismatchError, type Manifest, type ManifestYear } from "../src/manifest.ts";
import { bytesToLines, strictUtf8Decoder, validateRecord } from "../src/source.ts";
import { assertNoLocalCollision, HashCollisionError, scanYear } from "../src/load-year.ts";
import { copyBytea, copyIntArray, copyNullable, copyText } from "../src/copy.ts";
import { expectedKeys, parseIntArrayText } from "../src/verify-year.ts";

const TOPICS = ["overview", "personality", "love", "career", "wealth", "health", "family", "children", "move", "friends", "home", "spirit", "parents"];

function record(k: string, ms: string | null): string {
  const [y, m, d, h, g] = k.split("-");
  const c = Object.fromEntries(TOPICS.map((t) => [t, `**【${t}】**\n\n${k} 的 ${t}\n`]));
  const t = Object.fromEntries(TOPICS.map((x) => [x, c[x]!.length]));
  return JSON.stringify({ k, y: Number(y), m: Number(m), d: Number(d), h: Number(h), g, ms, t, c });
}

function fixture(lines: string[]): { file: string; expected: ManifestYear; manifest: Manifest } {
  const raw = Buffer.from(lines.map((l) => l + "\n").join(""), "utf8");
  const zst = zlib.zstdCompressSync(raw);
  const dir = mkdtempSync(path.join(os.tmpdir(), "ontology-test-"));
  const file = path.join(dir, "year-1990.jsonl.zst");
  writeFileSync(file, zst);
  const expected: ManifestYear = {
    year: 1990, charts: lines.length, readings: lines.length * 13, rawBytes: raw.length, zstBytes: zst.length,
    sha256: createHash("sha256").update(zst).digest("hex"),
  };
  const manifest: Manifest = { dataset: "test", releaseTag: "t", license: "CC BY 4.0", topics: TOPICS, totalCharts: 0, totalReadings: 0, rawBytes: 0, files: [expected] };
  return { file, expected, manifest };
}

describe("MANIFEST 斷言", () => {
  const recs = [record("1990-01-01-0-male", "天府"), record("1990-01-01-0-female", null)];

  it("相符時通過，並讀到正確的筆數與位元組數", async () => {
    const { file, expected, manifest } = fixture(recs);
    const seen: string[] = [];
    const stats = await scanYear({ file, manifest }, (r) => void seen.push(r.k));
    expect(seen).toEqual(["1990-01-01-0-male", "1990-01-01-0-female"]);
    expect(stats.rawBytes).toBe(expected.rawBytes);
    expect(() => assertYearMatchesManifest(expected, { charts: stats.records, rawBytes: stats.rawBytes, zstSha256: stats.zstSha256 })).not.toThrow();
  });

  it("筆數差一筆、位元組數或壓縮檔雜湊不同都失敗", async () => {
    const { file, expected, manifest } = fixture(recs);
    const stats = await scanYear({ file, manifest }, () => {});
    const seen = { charts: stats.records, rawBytes: stats.rawBytes, zstSha256: stats.zstSha256 };
    expect(() => assertYearMatchesManifest({ ...expected, charts: expected.charts + 1 }, seen)).toThrow(ManifestMismatchError);
    expect(() => assertYearMatchesManifest({ ...expected, charts: expected.charts - 1 }, seen)).toThrow(/charts 2 ≠ MANIFEST 1/);
    expect(() => assertYearMatchesManifest({ ...expected, rawBytes: expected.rawBytes - 1 }, seen)).toThrow(/rawBytes/);
    expect(() => assertYearMatchesManifest({ ...expected, sha256: "0".repeat(64) }, seen)).toThrow(/sha256/);
  });

  it("空跑也失敗", () => {
    const empty: ManifestYear = { year: 1990, charts: 0, readings: 0, rawBytes: 0, zstBytes: 0, sha256: "" };
    expect(() => assertYearMatchesManifest(empty, { charts: 0, rawBytes: 0, zstSha256: "" })).toThrow(/空跑/);
  });

  it("壞掉的 JSON 行讓整年失敗，不跳過", async () => {
    const { file, manifest } = fixture([recs[0]!, "{壞掉"]);
    await expect(scanYear({ file, manifest }, () => {})).rejects.toThrow(/第 2 行不是合法 JSON/);
  });
});

describe("讀檔", () => {
  it("跨 chunk 的行被正確接起來，位元組數含換行", async () => {
    async function* chunks(): AsyncGenerator<Buffer> {
      yield Buffer.from("ab");
      yield Buffer.from("c\nde\n\nf");
      yield Buffer.from("g");
    }
    let n = 0;
    const out: string[] = [];
    for await (const l of bytesToLines(chunks(), (b) => (n += b))) out.push(l.toString());
    expect(out).toEqual(["abc", "de", "", "fg"]);
    expect(n).toBe(10);
  });

  it("嚴格 UTF-8：無效位元組直接丟錯，不換成 U+FFFD", () => {
    expect(() => strictUtf8Decoder().decode(Buffer.from([0x61, 0xff, 0x62]))).toThrow();
    // 從中間切斷的多位元組字元也要擋
    expect(() => strictUtf8Decoder().decode(Buffer.from("星", "utf8").subarray(0, 2))).toThrow();
    // BOM 保留，不被吃掉
    expect(strictUtf8Decoder().decode(Buffer.from([0xef, 0xbb, 0xbf, 0x61]))).toBe("﻿a");
  });

  it("紀錄驗證：k 與欄位不符、主題順序不符、孤立代理字元都擋；ms 可以是 null", () => {
    const ok = JSON.parse(record("1990-01-01-0-male", null)) as { c: Record<string, string> };
    expect(validateRecord(ok, TOPICS, "x").ms).toBeNull();
    expect(() => validateRecord({ ...ok, k: "1990-01-01-1-male" }, TOPICS, "x")).toThrow(/k/);
    expect(() => validateRecord(ok, [...TOPICS].reverse(), "x")).toThrow(/順序/);
    expect(() => validateRecord({ ...ok, c: { ...ok.c, love: "a\ud800b" } }, TOPICS, "x")).toThrow(/代理/);
    expect(() => validateRecord({ ...ok, c: { ...ok.c, love: "🔮" } }, TOPICS, "x")).not.toThrow(); // 成對的代理字元是正常字
    expect(() => validateRecord({ ...ok, ms: 3 }, TOPICS, "x")).toThrow(/ms/);
  });
});

describe("雜湊碰撞偵測", () => {
  it("同雜湊不同文字就失敗，不合併", () => {
    const h = Buffer.alloc(32, 7);
    expect(() => assertNoLocalCollision(["甲", "乙"], [h, h])).toThrow(HashCollisionError);
    expect(() => assertNoLocalCollision(["甲", "乙"], [h, Buffer.alloc(32, 8)])).not.toThrow();
  });
});

describe("COPY 編碼", () => {
  it("跳脫反斜線、換行、歸位、tab；NULL 與 bytea", () => {
    expect(copyText("a\\b\nc\rd\te")).toBe("a\\\\b\\nc\\rd\\te");
    expect(copyNullable(null)).toBe("\\N");
    expect(copyNullable("\\N")).toBe("\\\\N"); // 字面上的 \N 不能變成 NULL
    expect(copyBytea(Buffer.from([0xab, 0x01]))).toBe("\\\\xab01");
    expect(copyIntArray([1, 22, 333])).toBe("{1,22,333}");
  });
});

describe("驗證用的工具", () => {
  it("一年的盤鍵數等於 MANIFEST 的盤數（平年 8760、閏年 8784，含百年與四百年規則）", () => {
    expect(expectedKeys(1950)).toHaveLength(8760);
    expect(expectedKeys(1952)).toHaveLength(8784);
    expect(expectedKeys(2000)).toHaveLength(8784);
    expect(expectedKeys(1900)).toHaveLength(8760);
    expect(expectedKeys(1990)[0]).toBe("1990-01-01-0-male");
  });

  it("integer[] 文字解析", () => {
    expect([...parseIntArrayText("{1,20,300}")]).toEqual([1, 20, 300]);
    expect([...parseIntArrayText("{}")]).toEqual([]);
    expect(() => parseIntArrayText("{1,NULL}")).toThrow();
    expect(() => parseIntArrayText("{1,,2}")).toThrow();
  });
});
