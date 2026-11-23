// 精確 DNF 歸納（純計算，不碰資料庫）：給全量盤的正例集合 P，在事實欄上找一組 DNF，
// 使「DNF 為真的盤」恰好等於 P——全量誤判 0、漏判 0。不是準確率，找不到就回報失敗與原因。
//
// 合取項的元素是「文字」（literal）：欄號 c ≥ 0 表示「有這個事實」，~c（負數）表示「沒有這個事實」（否定）。
//
// 演算法：
//   1. P 是全集 → always（空合取）。
//   2. 合取：候選＝「P 的每一盤都有」的事實（從第一個正例的事實篩）；允許否定時另加「P 的每一盤都沒有」的事實的否定。
//      候選全部取交集若恰為 P，就以貪婪集合覆蓋選最少文字（每步挑排除最多反例者），再去掉多餘的文字。
//   3. 析取（序列覆蓋）：每次取「尚未覆蓋的正例」中編號最小的一盤當種子，只用種子身上成立的文字組一個合取項，
//      每步挑 FOIL 增益最大的文字，直到這一項沒有反例；這一項覆蓋到的正例移出待覆蓋集合。重複到全部覆蓋。
//      種子的全部文字都用上了仍有反例＝衝突（有反例的事實集合與種子相同），回報那一盤反例。
//      最後逐項刪多餘文字、刪被其他項蓋住的項。
// 候選分層（槽位引導）：rank ≤ 1 的事實（提到行內星宮、或描述主題宮位）為槽位層。選法見 learn()：
// 合取先試槽位層再試全部；都沒有合取時兩層各做析取，取項數少的（同項數取槽位層）。
// 否定（P2-3d2）：正向優先。先只用正向事實做完上面的流程；只有結果是析取或歸納不出時，才允許否定再做一次，
// 而且只有「項數變少」或「從歸納不出變成有規則」才採用。否定只用 rank ≤ 1 的事實（行內提到的星宮或主題宮位），
// 理由：「本宮沒有紫微」這類條件說得出意義；任意無關事實的否定在小正例上幾乎都成立，會湊出規則。
// 同分時依「正向優先、rank、欄序（＝事實名稱排序）」取第一個，結果與執行順序無關。
import { WorkSet, complement, countBits, fullBits, popcount32 } from "./bitset.ts";

/** 析取項數上限：超過就當作歸納不出（項數多到無法「說得出意義」，多半是選句規則或缺事實）。 */
export const MAX_TERMS = 32;

/** 否定文字只取 rank ≤ 這個值的事實（0 slot、1 context）。 */
export const NEGATION_MAX_RANK = 1;

/** 文字的欄號（去掉否定）。 */
export const litCol = (l: number): number => (l < 0 ? ~l : l);
export const isNegLit = (l: number): boolean => l < 0;

export interface LearnInput {
  n: number;
  /** 欄 → 位元陣列（長度 words） */
  cols: readonly Int32Array[];
  /** 這個主題可用、而且不是常數的欄（遞增） */
  topicCols: Int32Array;
  /** 欄 → 0 slot／1 context／2 unrelated（見 space.ts relationOf） */
  rank: Uint8Array;
  positives: Int32Array;
  /**
   * 只在這些盤上歸納（留出驗證用：拿一半年份歸納、另一半檢查）。省略＝全量。positives 必須是它的子集。
   */
  universe?: Int32Array;
  /** false：不嘗試否定（測試與對照用）。預設 true。 */
  negation?: boolean;
  /** 析取項數上限，預設 MAX_TERMS。只有呼叫端另有留出驗證守著、而且在報告列出放寬了哪些時才可以加大。 */
  maxTerms?: number;
}

export type LearnResult =
  | { status: "always"; terms: number[][]; tier: "slot"; negated: false }
  | { status: "conj" | "dnf"; terms: number[][]; tier: "slot" | "all"; /** 是否在允許否定的那一輪找到（規則本身不一定含否定文字） */ negated: boolean }
  | { status: "none"; reason: "conflict"; seed: number; negative: number; termsSoFar: number }
  | { status: "none"; reason: "too_many_terms"; termsSoFar: number; uncovered: number };

type Tier = "slot" | "all";

function andLit(s: WorkSet, cols: readonly Int32Array[], l: number): void {
  if (l < 0) s.andNotWith(cols[~l]!);
  else s.andWith(cols[l]!);
}
function countLit(s: WorkSet, cols: readonly Int32Array[], l: number): number {
  return l < 0 ? s.countAndNot(cols[~l]!) : s.countAnd(cols[l]!);
}

/** 某盤身上成立、且在候選範圍內的文字：先正向（依 rank、欄序），允許否定時再接否定（依 rank、欄序）。 */
function seedLits(inp: LearnInput, seed: number, tier: Tier, neg: boolean): number[] {
  const w = seed >>> 5, bit = 1 << (seed & 31);
  const pos: number[] = [];
  const negs: number[] = [];
  for (let i = 0; i < inp.topicCols.length; i++) {
    const c = inp.topicCols[i]!;
    const r = inp.rank[c]!;
    if (tier === "slot" && r > 1) continue;
    if ((inp.cols[c]![w]! & bit) !== 0) pos.push(c);
    else if (neg && r <= NEGATION_MAX_RANK) negs.push(c);
  }
  const byRank = (a: number, b: number): number => inp.rank[a]! - inp.rank[b]! || a - b;
  return [...pos.sort(byRank), ...negs.sort(byRank).map((c) => ~c)];
}

function negativesOf(inp: LearnInput): Int32Array {
  const neg = complement(inp.positives, inp.n);
  if (inp.universe) for (let w = 0; w < neg.length; w++) neg[w]! &= inp.universe[w]!;
  return neg;
}

/** 合取：成功回傳文字（依選入順序），失敗回 null。 */
function learnConj(inp: LearnInput, tier: Tier, neg: boolean): number[] | null {
  const P = new WorkSet(inp.positives.slice());
  const seed = P.first();
  const cands = seedLits(inp, seed, tier, neg).filter((l) => (l < 0 ? P.disjoint(inp.cols[~l]!) : P.subsetOf(inp.cols[l]!)));
  const negs = new WorkSet(negativesOf(inp));
  const all = WorkSet.copy(negs);
  for (const l of cands) {
    andLit(all, inp.cols, l);
    if (all.empty) break;
  }
  if (!all.empty) return null;
  const chosen: number[] = [];
  const used = new Set<number>();
  while (!negs.empty) {
    let best = 0, bestKeep = Infinity, found = false;
    for (const l of cands) {
      if (used.has(l)) continue;
      const keep = countLit(negs, inp.cols, l);
      if (keep < bestKeep) {
        bestKeep = keep;
        best = l;
        found = true;
      }
    }
    if (!found) return null;
    used.add(best);
    chosen.push(best);
    andLit(negs, inp.cols, best);
  }
  return pruneTerm(inp, chosen, negativesOf(inp));
}

/** 逐一試著刪掉項內的文字：刪了仍沒有反例就刪。從最後選入的開始試（先選的通常排除最多）。 */
function pruneTerm(inp: LearnInput, term: number[], negBits: Int32Array): number[] {
  let cur = [...term];
  for (let i = cur.length - 1; i >= 0 && cur.length > 1; i--) {
    const without = cur.filter((_, j) => j !== i);
    const neg = new WorkSet(negBits.slice());
    for (const l of without) {
      andLit(neg, inp.cols, l);
      if (neg.empty) break;
    }
    if (neg.empty) cur = without;
  }
  return cur;
}

function coverOf(inp: Pick<LearnInput, "n" | "cols">, term: readonly number[]): Int32Array {
  const s = new WorkSet(fullBits(inp.n));
  for (const l of term) andLit(s, inp.cols, l);
  return s.bits;
}

function learnDnf(inp: LearnInput, tier: Tier, negOk: boolean): LearnResult {
  const negBits = negativesOf(inp);
  const uncovered = new WorkSet(inp.positives.slice());
  const terms: number[][] = [];
  while (!uncovered.empty) {
    if (terms.length >= (inp.maxTerms ?? MAX_TERMS)) return { status: "none", reason: "too_many_terms", termsSoFar: terms.length, uncovered: uncovered.count() };
    const seed = uncovered.first();
    const cands = seedLits(inp, seed, tier, negOk);
    const pos = WorkSet.copy(uncovered);
    const neg = new WorkSet(negBits.slice());
    const term: number[] = [];
    const used = new Set<number>();
    while (!neg.empty) {
      const p0 = pos.count(), n0 = neg.count();
      const base = Math.log2(p0 / (p0 + n0));
      let best = 0, bestGain = -Infinity, bestN = Infinity, found = false;
      for (const l of cands) {
        if (used.has(l)) continue;
        const n1 = countLit(neg, inp.cols, l);
        if (n1 === n0) continue; // 排除不了任何反例
        const p1 = countLit(pos, inp.cols, l);
        const gain = p1 * (Math.log2(p1 / (p1 + n1)) - base);
        if (gain > bestGain || (gain === bestGain && n1 < bestN)) {
          bestGain = gain;
          bestN = n1;
          best = l;
          found = true;
        }
      }
      if (!found) return { status: "none", reason: "conflict", seed, negative: neg.first(), termsSoFar: terms.length };
      used.add(best);
      term.push(best);
      andLit(pos, inp.cols, best);
      andLit(neg, inp.cols, best);
    }
    const pruned = pruneTerm(inp, term, negBits);
    terms.push(pruned);
    uncovered.minus(coverOf(inp, pruned));
  }
  return { status: "dnf", terms: dropRedundantTerms(inp, terms), tier, negated: negOk };
}

/** 刪掉被其他項完全蓋住的項（從後往前試）。 */
function dropRedundantTerms(inp: LearnInput, terms: number[][]): number[][] {
  let cur = [...terms];
  const covers = cur.map((t) => coverOf(inp, t));
  for (let i = cur.length - 1; i >= 0 && cur.length > 1; i--) {
    const rest = new WorkSet(covers[i]!.slice());
    for (let j = 0; j < cur.length; j++) if (j !== i) rest.minus(covers[j]!);
    if (rest.empty) {
      cur = cur.filter((_, j) => j !== i);
      covers.splice(i, 1);
    }
  }
  return cur;
}

/** 一輪歸納：neg＝是否允許否定文字。 */
function learnRound(inp: LearnInput, neg: boolean): LearnResult {
  // 合取優先於析取（任一層的合取都比析取好懂）；同為合取時槽位層優先
  for (const tier of ["slot", "all"] as const) {
    const conj = learnConj(inp, tier, neg);
    if (conj) return { status: "conj", terms: [conj], tier, negated: neg };
  }
  // 兩層都做析取，取項數少的；同項數取槽位層。
  // 實測（第四次全量）：只要槽位層做得出就採用時，「杀星分散（寅、卯…宫各 1 处）」在槽位層湊出 26 項，
  // 全部事實層其實是 c.shamax.branch.* 的單一合取——所以不能讓槽位層的析取擋住全部事實層。
  const slot = learnDnf(inp, "slot", neg);
  const all = learnDnf(inp, "all", neg);
  const pick = (r: LearnResult): LearnResult => (r.status === "dnf" && r.terms.length === 1 ? { ...r, status: "conj" } : r);
  if (slot.status === "dnf" && (all.status !== "dnf" || slot.terms.length <= all.terms.length)) return pick(slot);
  if (all.status === "dnf") return pick(all);
  // 兩層都失敗時回報全部事實層的原因：它才代表「現有事實不夠」
  return all;
}

export function learn(inp: LearnInput): LearnResult {
  const np = countBits(inp.positives);
  if (np === 0) throw new Error("正例為空：沒有出現過的單元不該送來歸納");
  if (np === (inp.universe ? countBits(inp.universe) : inp.n)) return { status: "always", terms: [[]], tier: "slot", negated: false };
  const base = learnRound(inp, false);
  if (inp.negation === false || base.status === "conj") return base;
  // 正向只拼得出析取或歸納不出：允許否定再試一次，只有更好才採用
  const withNeg = learnRound(inp, true);
  if (withNeg.status !== "conj" && withNeg.status !== "dnf") return base;
  if (base.status === "none" || withNeg.terms.length < base.terms.length) return withNeg;
  return base;
}

/** 獨立檢查：DNF 在全量上的誤判與漏判（給歸納後的自我核對與測試用；驗證子命令另外逐盤重算）。 */
export function evaluate(inp: Pick<LearnInput, "n" | "cols" | "positives" | "universe">, terms: readonly (readonly number[])[]): { fp: number; fn: number } {
  const pred = new Int32Array(inp.positives.length);
  for (const t of terms) {
    const s = new WorkSet(fullBits(inp.n));
    for (const l of t) andLit(s, inp.cols, l);
    for (let i = 0; i < s.len; i++) pred[s.active[i]!]! |= s.bits[s.active[i]!]!;
  }
  let fp = 0, fn = 0;
  for (let w = 0; w < pred.length; w++) {
    const u = inp.universe ? inp.universe[w]! : -1;
    const p = inp.positives[w]! & u, q = pred[w]! & u;
    fp += popcount32(q & ~p);
    fn += popcount32(p & ~q);
  }
  return { fp, fn };
}
