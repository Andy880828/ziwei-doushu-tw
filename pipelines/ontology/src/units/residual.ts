// 殘留簡體字偵測：toTraditional 之後仍是「簡體才有」的字元。
//
// 「簡體才有」的集合從 @ziwei/zh 實際使用的同一份 OpenCC 字典（opencc-js）算出：
//   STCharacters 的鍵（簡體字）扣掉任何「繁體側」出現過的字（STCharacters 的值、TSCharacters 的鍵、TWVariants 兩側）。
// opencc-js 的 STCharacters 每個鍵只留第一個候選（「干 幹」而不是「干 幹 乾 干」），所以「干」「斗」「里」這類
// 簡繁同形字也會落在集合裡。為了不誤報，一個命中位置若落在下列任一個「合法的繁體片段」內，就不算殘留：
//   - @ziwei/zh 術語保護表的輸出（天干、斗數、咸池…）；
//   - OpenCC 詞組表（STPhrases、TWVariantsPhrases）的繁體側（例：干擾）。
// 字典由 @ziwei/zh 的相依解析，不另外裝一份，確保偵測與轉換用的是同一版字典。
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { PROTECTED_TERMS } from "@ziwei/zh";

type Dict = string;

async function loadDict(name: string): Promise<Dict> {
  const zhEntry = fileURLToPath(import.meta.resolve("@ziwei/zh"));
  const req = createRequire(zhEntry);
  const file = req.resolve(`opencc-js/dict/${name}`);
  const mod = (await import(pathToFileURL(file).href)) as { default: unknown };
  if (typeof mod.default !== "string" || mod.default.length === 0) throw new Error(`opencc-js 字典 ${name} 不是非空字串；升級後需重審殘留偵測`);
  return mod.default;
}

function pairs(d: Dict): [string, string[]][] {
  return d.split("|").map((p) => {
    const [k, ...v] = p.split(" ");
    return [k!, v];
  });
}

export interface ResidualDetector {
  /** 「簡體才有」的字元數（偵測器的空跑防護用） */
  simplifiedOnlySize: number;
  /** 回傳殘留的位置與字元 */
  find(traditional: string): { index: number; char: string }[];
  isSimplifiedOnly(ch: string): boolean;
}

export async function loadResidualDetector(): Promise<ResidualDetector> {
  const st = pairs(await loadDict("STCharacters"));
  const ts = pairs(await loadDict("TSCharacters"));
  const tw = pairs(await loadDict("TWVariants"));
  const stPhrases = pairs(await loadDict("STPhrases"));
  const twPhrases = pairs(await loadDict("TWVariantsPhrases"));

  const tradSide = new Set<string>();
  for (const [, vs] of st) for (const v of vs) for (const ch of v) tradSide.add(ch);
  for (const [k] of ts) for (const ch of k) tradSide.add(ch);
  for (const [k, vs] of tw) {
    for (const ch of k) tradSide.add(ch);
    for (const v of vs) for (const ch of v) tradSide.add(ch);
  }
  const simpOnly = new Set<string>();
  for (const [k] of st) if (!tradSide.has(k)) simpOnly.add(k);
  if (simpOnly.size < 1000) throw new Error(`「簡體才有」只有 ${simpOnly.size} 字，字典可能載入錯誤`);

  // 合法片段：含「簡體才有」字元的繁體詞，依字元索引
  const allowed = new Map<string, Set<string>>();
  const addAllowed = (w: string): void => {
    for (const ch of w) {
      if (!simpOnly.has(ch)) continue;
      let s = allowed.get(ch);
      if (!s) allowed.set(ch, (s = new Set()));
      s.add(w);
    }
  };
  for (const t of PROTECTED_TERMS) addAllowed(t.out);
  for (const [, vs] of stPhrases) for (const v of vs) addAllowed(v);
  for (const [, vs] of twPhrases) for (const v of vs) addAllowed(v);

  const covered = (s: string, index: number, ch: string): boolean => {
    const ws = allowed.get(ch);
    if (!ws) return false;
    for (const w of ws) {
      // w 在 s 中的某次出現涵蓋 index
      let from = Math.max(0, index - w.length + 1);
      for (;;) {
        const at = s.indexOf(w, from);
        if (at === -1 || at > index) break;
        if (at + w.length > index) return true;
        from = at + 1;
      }
    }
    return false;
  };

  return {
    simplifiedOnlySize: simpOnly.size,
    isSimplifiedOnly: (ch) => simpOnly.has(ch),
    find(s: string) {
      const out: { index: number; char: string }[] = [];
      let i = 0;
      for (const ch of s) {
        if (simpOnly.has(ch) && !covered(s, i, ch)) out.push({ index: i, char: ch });
        i += ch.length;
      }
      return out;
    },
  };
}
