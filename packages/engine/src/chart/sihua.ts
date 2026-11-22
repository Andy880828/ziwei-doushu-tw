// 生年四化：年干 → 祿權科忌四顆星。純函式。
// 規則出處：iztro 2.6.1 data/heavenlyStems.js 的 mutagen 表（上游沒有覆寫 astro.config 的 mutagens），
// 取用方式見 utils/index.js getMutagen：只有十四主星與左輔右弼文昌文曲會查四化，其餘星沒有。
// 年干取 info.lunarYearPillar（真實農曆年，正月初一換年，與上游 yearDivide:'normal' 一致）。非預設閏月口徑在 P1-8 處理。
import { SIHUA, SIHUA_NONE_UPSTREAM, STARS, type SihuaId, type StarId } from "@ziwei/domain";

/** 甲→癸，各為 [祿, 權, 科, 忌] */
const SIHUA_BY_STEM: readonly (readonly [StarId, StarId, StarId, StarId])[] = [
  ["lianzhen", "pojun", "wuqu", "taiyang"], // 甲
  ["tianji", "tianliang", "ziwei", "taiyin"], // 乙
  ["tiantong", "tianji", "wenchang", "lianzhen"], // 丙
  ["taiyin", "tiantong", "tianji", "jumen"], // 丁
  ["tanlang", "taiyin", "youbi", "tianji"], // 戊
  ["wuqu", "tanlang", "tianliang", "wenqu"], // 己
  ["taiyang", "wuqu", "taiyin", "tiantong"], // 庚
  ["jumen", "taiyang", "wenqu", "wenchang"], // 辛
  ["tianliang", "ziwei", "zuofu", "wuqu"], // 壬
  ["pojun", "jumen", "taiyin", "tanlang"], // 癸
];

export type SihuaMap = Readonly<Partial<Record<StarId, SihuaId>>>;

/** 某年干（甲=0）的生年四化：星 id → 化什麼。 */
export function natalSihua(yearStem: number): SihuaMap {
  if (!Number.isInteger(yearStem) || yearStem < 0 || yearStem > 9) throw new RangeError(`年干必須是 0–9 的整數：${yearStem}`);
  const row = SIHUA_BY_STEM[yearStem]!;
  const out: Partial<Record<StarId, SihuaId>> = {};
  SIHUA.forEach((h, i) => {
    out[row[i]!] = h.id;
  });
  return out;
}

/** 上游會查四化的星：十四主星與左輔右弼文昌文曲。這些星沒有四化時上游給空字串，其餘星根本沒有 siHua 欄位。 */
const SIHUA_QUERIED: ReadonlySet<StarId> = new Set<StarId>(["zuofu", "youbi", "wenchang", "wenqu"]);

/** 供差分與顯示用：上游的 siHua 字元（禄權科忌的簡體）；沒有四化時，會查四化的星給空字串（SIHUA_NONE_UPSTREAM），其餘星不出現這個欄位。 */
export function sihuaUpstream(map: SihuaMap, star: StarId): { siHua?: string } {
  const h = SIHUA.find((x) => x.id === map[star]);
  if (h) return { siHua: h.upstream };
  return STARS[star].category === "major" || SIHUA_QUERIED.has(star) ? { siHua: SIHUA_NONE_UPSTREAM } : {};
}
