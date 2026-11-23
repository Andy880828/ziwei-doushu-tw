import {BRANCHES} from '@ziwei/domain';
import type {BranchId} from '@ziwei/domain';
import {Pending} from './Pending';

/**
 * 十二地支在 4×4 盤面上的固定位置（巳午未申在上排，寅在左下，順時針排列）。
 * 這是紫微斗數盤面的慣例，與哪一宮落在哪裡無關；宮名要等排盤結果才知道。
 */
const BRANCH_CELLS: Readonly<Record<BranchId, {col: number; row: number}>> = {
  si: {col: 1, row: 1},
  wu: {col: 2, row: 1},
  wei: {col: 3, row: 1},
  shen: {col: 4, row: 1},
  you: {col: 4, row: 2},
  xu: {col: 4, row: 3},
  hai: {col: 4, row: 4},
  zi: {col: 3, row: 4},
  chou: {col: 2, row: 4},
  yin: {col: 1, row: 4},
  mao: {col: 1, row: 3},
  chen: {col: 1, row: 2},
};

/**
 * 命盤外框：只畫格線與地支位置。每格的固定家具（宮名、主星、干支、大限歲數）
 * 先留出位置，內容由十二宮命盤元件填入。
 */
export function BoardFrame() {
  return (
    <figure className="board" aria-labelledby="board-caption">
      <div className="board-grid">
        {BRANCHES.map((b) => {
          const pos = BRANCH_CELLS[b.id];
          return (
            <div key={b.id} className="palace" style={{gridColumn: pos.col, gridRow: pos.row}}>
              <span className="palace-slot" aria-hidden="true">宮名</span>
              <span className="palace-slot" aria-hidden="true">星曜</span>
              <span className="palace-branch">{b.name}</span>
            </div>
          );
        })}
        <div className="board-center">
          <Pending what="十二宮命盤：宮名、星曜、四化與大限" until="P4 十二宮命盤元件" />
        </div>
      </div>
      <figcaption id="board-caption" className="visually-hidden">
        命盤外框預覽：只標出十二地支的位置，尚未排盤。
      </figcaption>
    </figure>
  );
}
