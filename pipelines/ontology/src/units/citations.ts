// 行內出處的抽取：書名號《…》裡的書名與卷次，以及《天纪》的集數與時間碼。
// 只抽「文字裡寫明的出處」，不推斷、不正規化書名（《全书》與《紫微斗数全书》照原文各記各的）。
// 值是簡體原文；繁體在寫入時另外經 @ziwei/zh 轉換。

export interface Citation {
  /** 書名號內的第一段，例「紫微斗数全书」「天纪」「骨髓赋」 */
  work: string;
  /** 卷次與篇目：書名號內「·」之後的部分，或緊接在 》 後面的「卷X」；沒有就是 null */
  locator: string | null;
  /** 《天纪》的集數：》 後面同一段裡的「第N集」或「pN」（含 BV…_pN），依出現順序；書名號內寫的《天纪 03》也算 */
  episodes: number[];
  /** 緊接在出處後面的時間碼（00:32:58、13:10…），依出現順序 */
  times: string[];
  /** 抽出這筆出處的原文片段 */
  raw: string;
}

const BOOK_RE = /《([^《》\n]{1,60})》/gu;
/** 只取一個數字字：《全书》只有卷一到卷六，「卷二十二宫断语」是「卷二·十二宫断语」，貪婪匹配會誤成卷二十。 */
const AFTER_VOLUME_RE = /^卷[一二三四五六]/u;
/** 》 之後到下一個句讀或括號之前：集數與時間碼都在這一段裡。 */
const AFTER_TAIL_RE = /^[^，。；」「（）()〔〕【】｜]{0,60}/u;
const EPISODE_RE = /第(\d+)集|(?<![A-Za-z])(?:BV\w+_)?p(\d+)/gu;
const TIME_RE = /\d{1,2}:\d{2}(?::\d{2})?/gu;

export function extractCitations(text: string): Citation[] {
  const out: Citation[] = [];
  for (const m of text.matchAll(BOOK_RE)) {
    const inner = m[1]!;
    const parts = inner.split("·");
    const inlineEpisode = /^天纪\s+(\d+)$/u.exec(inner);
    const work = inlineEpisode ? "天纪" : parts[0]!.trim();
    const after = text.slice(m.index + m[0].length);
    let locator: string | null = parts.length > 1 ? parts.slice(1).join("·") : null;
    let rawEnd = m.index + m[0].length;
    if (locator === null) {
      const v = AFTER_VOLUME_RE.exec(after);
      if (v) {
        locator = v[0];
        rawEnd += v[0].length;
      }
    }
    const episodes: number[] = inlineEpisode ? [Number(inlineEpisode[1])] : [];
    let times: string[] = [];
    if (work === "天纪") {
      const tail = AFTER_TAIL_RE.exec(after)![0];
      for (const e of tail.matchAll(EPISODE_RE)) episodes.push(Number(e[1] ?? e[2]));
      times = [...tail.matchAll(TIME_RE)].map((t) => t[0]);
      if (episodes.length > 0 || times.length > 0) rawEnd += tail.length;
    }
    out.push({ work, locator, episodes, times, raw: text.slice(m.index, rawEnd).trimEnd() });
  }
  return out;
}
