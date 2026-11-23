import { describe, expect, it } from "vitest";
import { censusLine, isHeading, joinLines, pyStrip, splitLines } from "../src/text.ts";
import { YearLines } from "../src/load-year.ts";

describe("切行與重組的往返", () => {
  const cases: [string, string][] = [
    ["空字串", ""],
    ["只有換行", "\n"],
    ["連續空行", "a\n\n\nb"],
    ["結尾換行", "a\nb\n"],
    ["結尾兩個換行", "a\nb\n\n"],
    ["開頭換行", "\na"],
    ["CRLF", "a\r\nb\r\n"],
    ["單獨的 \\r", "a\rb\r"],
    ["首尾空白", "  a  \n\t b 　"],
    ["astral 字元", "🔮 星\n⚠️ 提醒"],
  ];
  for (const [name, s] of cases) {
    it(name, () => {
      expect(joinLines(splitLines(s))).toBe(s);
    });
  }

  it("切行只認 \\n、保留空字串與 \\r", () => {
    expect(splitLines("a\r\n\nb\n")).toEqual(["a\r", "", "b", ""]);
  });

  it("YearLines 的區域 id 依序接回就是原文，相同的行共用 id", () => {
    const yl = new YearLines();
    const texts = ["**【總覽】**\n\n內容\n", "內容\n\r\n**【總覽】**", ""];
    for (const t of texts) {
      const ids = yl.addReading("k", "overview", t);
      expect(joinLines([...ids].map((i) => yl.texts[i]!))).toBe(t);
    }
    expect(yl.texts.filter((t) => t === "內容")).toHaveLength(1);
    // "" 出現在：第一篇第 2、4 行，第三篇整篇 → 3 次；"\r" 是另一行
    expect(yl.counts[yl.index.get("")!]).toBe(3);
    expect(yl.index.has("\r")).toBe(true);
  });
});

describe("普查口徑（Python str.strip）", () => {
  it("strip 的空白集合與 Python 相同，不是 JS trim", () => {
    expect(pyStrip("\u001c a \u0085")).toBe("a"); // Python 會去掉，JS trim 不會
    expect(pyStrip("﻿a")).toBe("﻿a"); // JS trim 會去掉，Python 不會
    expect(pyStrip("​a")).toBe("​a"); // 零寬空白兩邊都不算空白
    expect(pyStrip("　a\r")).toBe("a");
    expect(" \u001c".trim()).not.toBe(""); // 反例：JS trim 留下 U+001C，證明不能直接用 trim
  });

  it("strip 後空的行不算", () => {
    expect(censusLine("  \t\r")).toBeNull();
    expect(censusLine("")).toBeNull();
    expect(censusLine(" x ")).toBe("x");
  });
});

describe("標題判定（census.py 的 HEADING）", () => {
  it("正例", () => {
    expect(isHeading("**【核心论断】**")).toBe(true);
    expect(isHeading("**【⚠️ 风险提醒】**")).toBe(true);
    expect(isHeading("**【a\rb】**")).toBe(true); // Python 的 . 會吃 \r
  });

  it("反例", () => {
    expect(isHeading("**【】**")).toBe(false); // .+ 至少一個字
    expect(isHeading("**关键推导**（倪师断法引擎）：")).toBe(false);
    expect(isHeading(" **【核心论断】**")).toBe(false); // 判定前要先 strip，由呼叫端負責
    expect(isHeading("**【核心论断】** 尾巴")).toBe(false);
    expect(isHeading("【核心论断】")).toBe(false);
  });

  it("首見標題：同一讀本內延續，標題行本身的首見標題是自己，換讀本就重置", () => {
    const yl = new YearLines();
    yl.addReading("k1", "overview", "前言\n **【一】** \n甲\n**【二】**\n乙");
    yl.addReading("k1", "love", "丙\n甲");
    const first = (t: string): string | null => yl.firstHeading[yl.index.get(t)!]!;
    expect(first("前言")).toBeNull();
    expect(first(" **【一】** ")).toBe("**【一】**");
    expect(first("甲")).toBe("**【一】**");
    expect(first("乙")).toBe("**【二】**");
    expect(first("丙")).toBeNull();
    expect(yl.firstTopic[yl.index.get("丙")!]).toBe("love");
    expect(yl.counts[yl.index.get("甲")!]).toBe(2);
  });
});
