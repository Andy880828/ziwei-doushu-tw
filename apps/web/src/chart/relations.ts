// 宮位之間的關係（三方四正）。規則只住在後端：引擎的 sanFang 經 apps/api 的 chart-dto 放進每一宮的 `sanfang` 欄位，
// 前端只讀這個欄位，不自己推哪幾宮相會（ARCHITECTURE「分層」：前端不 import engine）。
import type {BranchId} from '@ziwei/domain';
import type {ChartDto} from '@ziwei/contracts';

export interface SanfangBranches {
  /** 本宮 */
  self: BranchId;
  /** 兩個三合宮 */
  trines: readonly [BranchId, BranchId];
  /** 對宮 */
  opposite: BranchId;
}

/** 某一格的三方四正（讀 DTO）。 */
export function sanfangOf(chart: ChartDto, branch: BranchId): SanfangBranches {
  const p = chart.palaces.find((x) => x.branch === branch);
  if (!p) throw new Error(`relations: DTO 沒有 ${branch} 宮`);
  return {self: branch, trines: p.sanfang.trines, opposite: p.sanfang.opposite};
}
