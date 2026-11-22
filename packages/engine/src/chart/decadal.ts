// 大限：各宮的年齡區間與順逆。純函式。
// 規則出處：iztro 2.6.1 astro/palace.js getHoroscope：
//   起點歲數 = 五行局數，每宮 +10（局數 2 → 2–11、12–21 …）；
//   從命宮起，陽男陰女順行（寅卯辰…）、陰男陽女逆行。上游 daXianAge 就是 [起, 起+9]（虛歲），
//   上游 daXians 是各宮區間依起始歲數排序。歲數是虛歲口徑，與「現在」無關（目前大限見 natal.ts 的 natalAsOf，「現在」是參數）。
import { mod } from "@ziwei/domain";
import type { ChartFrame } from "./frame.ts";

export interface DecadalRange {
  startAge: number;
  endAge: number;
}

export interface DecadalPlacement {
  /** 十二宮各自的大限區間，依宮序（寅=0） */
  byOrder: readonly DecadalRange[];
  /** 大限序列，依起始歲數由小到大；order 是該大限所在的宮序 */
  sequence: readonly (DecadalRange & { order: number })[];
  /** true＝順行（陽男陰女） */
  forward: boolean;
}

/** 大限。命宮在哪由骨架決定，順逆看年干陰陽與性別，起點看五行局。 */
export function computeDecadal(frame: ChartFrame): DecadalPlacement {
  const mingOrder = frame.palaces.findIndex((p) => p.isMing);
  if (mingOrder < 0) throw new RangeError("骨架裡找不到命宮");
  const forward = frame.yinyangGender.yang === (frame.yinyangGender.gender === "male");
  const byOrder: DecadalRange[] = new Array<DecadalRange>(12);
  const sequence: (DecadalRange & { order: number })[] = [];
  for (let i = 0; i < 12; i++) {
    const order = mod(mingOrder + (forward ? i : -i), 12);
    const startAge = frame.wuxingJu.num + 10 * i;
    const range = { startAge, endAge: startAge + 9 };
    byOrder[order] = range;
    sequence.push({ ...range, order });
  }
  return { byOrder, sequence, forward };
}
