// 歸納用的位元集合工具：以 Int32Array 存，一個 word 32 盤。盤的編號＝全量盤鍵依 k 排序後的位置。
// 用 Int32Array 而不是 Uint32Array，是因為共享記憶體上的 Atomics.or 只吃 Int32Array；位元運算結果一樣。

/** 32 位元的 popcount（SWAR）。 */
export function popcount32(x: number): number {
  x = x - ((x >>> 1) & 0x55555555);
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
  return Math.imul((x + (x >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
}

export const wordsFor = (n: number): number => (n + 31) >>> 5;

/** 最後一個 word 的有效位元遮罩（n 不是 32 的倍數時，超出 n 的位元一律視為不存在）。 */
export const lastMask = (n: number): number => (n % 32 === 0 ? -1 : (1 << n % 32) - 1);

export function bitsetOf(n: number, members: ArrayLike<number>): Int32Array {
  const b = new Int32Array(wordsFor(n));
  for (let i = 0; i < members.length; i++) {
    const x = members[i]!;
    if (x < 0 || x >= n) throw new RangeError(`盤編號超出範圍：${x}（共 ${n} 盤）`);
    b[x >>> 5]! |= 1 << (x & 31);
  }
  return b;
}

export function countBits(b: Int32Array): number {
  let c = 0;
  for (let w = 0; w < b.length; w++) if (b[w] !== 0) c += popcount32(b[w]!);
  return c;
}

export const hasBit = (b: Int32Array, i: number): boolean => ((b[i >>> 5]! >>> (i & 31)) & 1) === 1;

/** 第一個設為 1 的位元；全空回 -1。 */
export function firstBit(b: Int32Array, from = 0): number {
  for (let w = from >>> 5; w < b.length; w++) {
    let x = b[w]!;
    if (w === from >>> 5) x &= -1 << (from & 31);
    if (x !== 0) return (w << 5) + (31 - Math.clz32(x & -x));
  }
  return -1;
}

/**
 * 稀疏化的工作集合：bits 加上「非零 word 的索引清單」。歸納時集合會越縮越小，
 * 只走非零 word 能把每一步的成本從全量 21k 個 word 降到實際剩下的部分。
 */
export class WorkSet {
  readonly bits: Int32Array;
  active: Int32Array;
  len: number;
  constructor(bits: Int32Array) {
    this.bits = bits;
    this.active = new Int32Array(bits.length);
    this.len = 0;
    for (let w = 0; w < bits.length; w++) if (bits[w] !== 0) this.active[this.len++] = w;
  }
  static copy(src: WorkSet): WorkSet {
    const s = Object.create(WorkSet.prototype) as WorkSet;
    (s as { bits: Int32Array }).bits = src.bits.slice();
    s.active = src.active.slice(0, Math.max(1, src.len));
    s.len = src.len;
    return s;
  }
  get empty(): boolean {
    return this.len === 0;
  }
  count(): number {
    let c = 0;
    for (let i = 0; i < this.len; i++) c += popcount32(this.bits[this.active[i]!]!);
    return c;
  }
  /** |this ∩ col| */
  countAnd(col: Int32Array): number {
    let c = 0;
    const b = this.bits, a = this.active;
    for (let i = 0; i < this.len; i++) {
      const w = a[i]!;
      const x = b[w]! & col[w]!;
      if (x !== 0) c += popcount32(x);
    }
    return c;
  }
  /** |this − col|（否定事實：這些盤沒有 col） */
  countAndNot(col: Int32Array): number {
    let c = 0;
    const b = this.bits, a = this.active;
    for (let i = 0; i < this.len; i++) {
      const w = a[i]!;
      const x = b[w]! & ~col[w]!;
      if (x !== 0) c += popcount32(x);
    }
    return c;
  }
  /** this ∩ col 是否為空 */
  disjoint(col: Int32Array): boolean {
    const b = this.bits, a = this.active;
    for (let i = 0; i < this.len; i++) {
      const w = a[i]!;
      if ((b[w]! & col[w]!) !== 0) return false;
    }
    return true;
  }
  /** this ⊆ col */
  subsetOf(col: Int32Array): boolean {
    const b = this.bits, a = this.active;
    for (let i = 0; i < this.len; i++) {
      const w = a[i]!;
      if ((b[w]! & ~col[w]!) !== 0) return false;
    }
    return true;
  }
  /** this ∩= col */
  andWith(col: Int32Array): void {
    const b = this.bits, a = this.active;
    let k = 0;
    for (let i = 0; i < this.len; i++) {
      const w = a[i]!;
      const x = b[w]! & col[w]!;
      b[w] = x;
      if (x !== 0) a[k++] = w;
    }
    this.len = k;
  }
  /** this −= col（與 minus 相同，名稱對應 andWith，給否定事實用） */
  andNotWith(col: Int32Array): void {
    this.minus(col);
  }
  /** this −= other（other 是完整的位元陣列） */
  minus(other: Int32Array): void {
    const b = this.bits, a = this.active;
    let k = 0;
    for (let i = 0; i < this.len; i++) {
      const w = a[i]!;
      const x = b[w]! & ~other[w]!;
      b[w] = x;
      if (x !== 0) a[k++] = w;
    }
    this.len = k;
  }
  first(): number {
    if (this.len === 0) return -1;
    const w = this.active[0]!;
    const x = this.bits[w]!;
    return (w << 5) + (31 - Math.clz32(x & -x));
  }
}

/** 全集（0..n-1）。 */
export function fullBits(n: number): Int32Array {
  const b = new Int32Array(wordsFor(n)).fill(-1);
  if (b.length > 0) b[b.length - 1] = lastMask(n);
  return b;
}

/** 補集（限 0..n-1）。 */
export function complement(b: Int32Array, n: number): Int32Array {
  const out = new Int32Array(b.length);
  for (let w = 0; w < b.length; w++) out[w] = ~b[w]!;
  if (out.length > 0) out[out.length - 1]! &= lastMask(n);
  return out;
}
