// 精確 DNF 歸納（純計算，不碰資料庫）：給全量盤的正例集合 P，在事實欄上找一組 DNF，
// 使「DNF 為真的盤」恰好等於 P——全量誤判 0、漏判 0。不是準確率，找不到就回報失敗與原因。
//
// 演算法：
//   1. P 是全集 → always（空合取）。
//   2. 合取：候選＝「P 的每一盤都有」的事實（從第一個正例的事實篩）。候選全部取交集若恰為 P，
//      就以貪婪集合覆蓋選最少事實（每步挑排除最多反例者），再去掉多餘的事實。
//   3. 析取（序列覆蓋）：每次取「尚未覆蓋的正例」中編號最小的一盤當種子，只用種子身上的事實組一個合取項，
//      每步挑 FOIL 增益最大的事實，直到這一項沒有反例；這一項覆蓋到的正例移出待覆蓋集合。重複到全部覆蓋。
//      種子的全部事實都用上了仍有反例＝衝突（有反例的事實集合包含種子的），回報那一盤反例。
//      最後逐項刪多餘事實、刪被其他項蓋住的項。
// 候選分層（槽位引導）：rank ≤ 1 的事實（提到行內星宮、或描述主題宮位）為槽位層。選法見 learn()：
// 合取先試槽位層再試全部；都沒有合取時兩層各做析取，取項數少的（同項數取槽位層）。
// 同分時依 rank、再依欄序（＝事實名稱排序）取第一個，結果與執行順序無關。
import { WorkSet, complement, countBits, fullBits, popcount32 } from "./bitset.ts";

/** 析取項數上限：超過就當作歸納不出（項數多到無法「說得出意義」，多半是選句規則或缺事實）。 */
export const MAX_TERMS = 32;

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
}

export type LearnResult =
  | { status: "always"; terms: number[][]; tier: "slot" }
  | { status: "conj" | "dnf"; terms: number[][]; tier: "slot" | "all" }
  | { status: "none"; reason: "conflict"; seed: number; negative: number; termsSoFar: number }
  | { status: "none"; reason: "too_many_terms"; termsSoFar: number; uncovered: number };

type Tier = "slot" | "all";

/** 某盤身上有、且在候選範圍內的欄（依 rank、欄序排序） */
function seedCols(inp: LearnInput, seed: number, tier: Tier): number[] {
  const w = seed >>> 5, bit = 1 << (seed & 31);
  const out: number[] = [];
  for (let i = 0; i < inp.topicCols.length; i++) {
    const c = inp.topicCols[i]!;
    if (tier === "slot" && inp.rank[c]! > 1) continue;
    if ((inp.cols[c]![w]! & bit) !== 0) out.push(c);
  }
  return out.sort((a, b) => inp.rank[a]! - inp.rank[b]! || a - b);
}

function negativesOf(inp: LearnInput): Int32Array {
  const neg = complement(inp.positives, inp.n);
  if (inp.universe) for (let w = 0; w < neg.length; w++) neg[w]! &= inp.universe[w]!;
  return neg;
}

/** 合取：成功回傳欄號（依選入順序），失敗回 null。 */
function learnConj(inp: LearnInput, tier: Tier): number[] | null {
  const P = new WorkSet(inp.positives.slice());
  const seed = P.first();
  const cands = seedCols(inp, seed, tier).filter((c) => P.subsetOf(inp.cols[c]!));
  const neg = new WorkSet(negativesOf(inp));
  const all = WorkSet.copy(neg);
  for (const c of cands) {
    all.andWith(inp.cols[c]!);
    if (all.empty) break;
  }
  if (!all.empty) return null;
  const chosen: number[] = [];
  const used = new Set<number>();
  while (!neg.empty) {
    let best = -1, bestKeep = Infinity;
    for (const c of cands) {
      if (used.has(c)) continue;
      const keep = neg.countAnd(inp.cols[c]!);
      if (keep < bestKeep) {
        bestKeep = keep;
        best = c;
      }
    }
    used.add(best);
    chosen.push(best);
    neg.andWith(inp.cols[best]!);
  }
  return pruneTerm(inp, chosen, negativesOf(inp));
}

/** 逐一試著刪掉項內的事實：刪了仍沒有反例就刪。從最後選入的開始試（先選的通常排除最多）。 */
function pruneTerm(inp: LearnInput, term: number[], negBits: Int32Array): number[] {
  let cur = [...term];
  for (let i = cur.length - 1; i >= 0 && cur.length > 1; i--) {
    const without = cur.filter((_, j) => j !== i);
    const neg = new WorkSet(negBits.slice());
    for (const c of without) {
      neg.andWith(inp.cols[c]!);
      if (neg.empty) break;
    }
    if (neg.empty) cur = without;
  }
  return cur;
}

function coverOf(inp: LearnInput, term: readonly number[]): Int32Array {
  const s = new WorkSet(fullBits(inp.n));
  for (const c of term) s.andWith(inp.cols[c]!);
  return s.bits;
}

function learnDnf(inp: LearnInput, tier: Tier): LearnResult {
  const negBits = negativesOf(inp);
  const uncovered = new WorkSet(inp.positives.slice());
  const terms: number[][] = [];
  while (!uncovered.empty) {
    if (terms.length >= MAX_TERMS) return { status: "none", reason: "too_many_terms", termsSoFar: terms.length, uncovered: uncovered.count() };
    const seed = uncovered.first();
    const cands = seedCols(inp, seed, tier);
    const pos = WorkSet.copy(uncovered);
    const neg = new WorkSet(negBits.slice());
    const term: number[] = [];
    const used = new Set<number>();
    while (!neg.empty) {
      const p0 = pos.count(), n0 = neg.count();
      const base = Math.log2(p0 / (p0 + n0));
      let best = -1, bestGain = -Infinity, bestN = Infinity;
      for (const c of cands) {
        if (used.has(c)) continue;
        const col = inp.cols[c]!;
        const n1 = neg.countAnd(col);
        if (n1 === n0) continue; // 排除不了任何反例
        const p1 = pos.countAnd(col);
        const gain = p1 * (Math.log2(p1 / (p1 + n1)) - base);
        if (gain > bestGain || (gain === bestGain && n1 < bestN)) {
          bestGain = gain;
          bestN = n1;
          best = c;
        }
      }
      if (best < 0) return { status: "none", reason: "conflict", seed, negative: neg.first(), termsSoFar: terms.length };
      used.add(best);
      term.push(best);
      pos.andWith(inp.cols[best]!);
      neg.andWith(inp.cols[best]!);
    }
    const pruned = pruneTerm(inp, term, negBits);
    terms.push(pruned);
    uncovered.minus(coverOf(inp, pruned));
  }
  return { status: "dnf", terms: dropRedundantTerms(inp, terms), tier };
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

export function learn(inp: LearnInput): LearnResult {
  const np = countBits(inp.positives);
  if (np === 0) throw new Error("正例為空：沒有出現過的單元不該送來歸納");
  if (np === (inp.universe ? countBits(inp.universe) : inp.n)) return { status: "always", terms: [[]], tier: "slot" };
  // 合取優先於析取（任一層的合取都比析取好懂）；同為合取時槽位層優先
  for (const tier of ["slot", "all"] as const) {
    const conj = learnConj(inp, tier);
    if (conj) return { status: "conj", terms: [conj], tier };
  }
  // 兩層都做析取，取項數少的；同項數取槽位層。
  // 實測（第四次全量）：只要槽位層做得出就採用時，「杀星分散（寅、卯…宫各 1 处）」在槽位層湊出 26 項，
  // 全部事實層其實是 c.shamax.branch.* 的單一合取——所以不能讓槽位層的析取擋住全部事實層。
  const slot = learnDnf(inp, "slot");
  const all = learnDnf(inp, "all");
  const pick = (r: LearnResult): LearnResult => (r.status === "dnf" && r.terms.length === 1 ? { ...r, status: "conj" } : r);
  if (slot.status === "dnf" && (all.status !== "dnf" || slot.terms.length <= all.terms.length)) return pick(slot);
  if (all.status === "dnf") return pick(all);
  // 兩層都失敗時回報全部事實層的原因：它才代表「現有事實不夠」
  return all;
}

/** 獨立檢查：DNF 在全量上的誤判與漏判（給歸納後的自我核對與測試用；驗證子命令另外逐盤重算）。 */
export function evaluate(inp: Pick<LearnInput, "n" | "cols" | "positives" | "universe">, terms: readonly (readonly number[])[]): { fp: number; fn: number } {
  const pred = new Int32Array(inp.positives.length);
  for (const t of terms) {
    const s = new WorkSet(fullBits(inp.n));
    for (const c of t) s.andWith(inp.cols[c]!);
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

