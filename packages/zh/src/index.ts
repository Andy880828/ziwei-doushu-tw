// 簡體 → 台灣繁體的唯一決定點。資料管線（v4 斷語）與 UI 共用這一個函式。
//
// 引擎：opencc-js（OpenCC 字典，離線、純函式、MIT／Apache-2.0）。
//   - 簡→繁字詞表（cn：STPhrases + STCharacters）＋ 台灣異體字表（tw：TWVariants 與其詞組），
//     例：里→裡、着→著、为→為。
//   - 不含「詞彙層」台灣慣用語（twp：软件→軟體、内存→記憶體…）。理由見 LICENSES 旁的選型說明
//     與 docs 報告：斷語是命理文字，詞彙替換會改到術語；台灣化的命理用語（宮名等）住在 domain 的具名設定。
// 術語保護表（PROTECTED_TERMS）與字典放在同一個最長匹配群組，優先於字典。
import * as Locale from "opencc-js/preset";
import { ConverterFactory } from "opencc-js/core";
import { PROTECTED_TERMS } from "./protected-terms.ts";

export { PROTECTED_TERMS, PITFALL_CHARS, type PitfallChar, type ProtectedTerm } from "./protected-terms.ts";

type Pair = readonly [string, string];
type DictGroup = Parameters<typeof ConverterFactory>[0];

/** 取一個語言設定的字典群組；不存在就丟錯，不要默默用空字典（那會讓整個轉換變成原樣輸出）。 */
function localeGroups(side: "from" | "to", name: string): readonly DictGroup[] {
  const groups = Locale[side][name];
  if (groups === undefined) throw new Error(`@ziwei/zh：opencc-js 沒有 ${side}.${name} 這個字典設定；升級後需重審`);
  return groups as readonly DictGroup[];
}

function build(protect: readonly Pair[]): (s: string) => string {
  const cn = localeGroups("from", "cn");
  if (cn.length !== 1) throw new Error(`@ziwei/zh：opencc-js 的 from.cn 群組數是 ${cn.length}，預期 1；升級後需重審保護表的插入位置`);
  // 同一群組內，前面的字典優先；最長匹配，所以保護詞比同起點的短詞優先、但輸給更長的字典詞組。
  const firstGroup = [protect, ...(cn[0] as readonly unknown[])] as unknown as DictGroup;
  return ConverterFactory(firstGroup, ...localeGroups("to", "tw"));
}

/**
 * 簡體轉台灣繁體。標點、英數原樣通過。
 * 輸入必須是簡體：已經是繁體的文字不保證原樣通過（OpenCC 會把繁體裡的「斗」「干」「里」當簡體轉，
 * 例：「紫微斗數」→「紫微鬥數」）。呼叫端不可把繁體或繁簡混雜的文字送進來。
 */
export const toTraditional: (s: string) => string = build(PROTECTED_TERMS.map((t) => [t.term, t.out] as const));

/**
 * 診斷用：不套保護表的轉換。只給測試用來證明「保護表的每一筆是必要的」，產品路徑不可用。
 */
export const toTraditionalUnprotected: (s: string) => string = build([]);
