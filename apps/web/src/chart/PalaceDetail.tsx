// 宮位詳情：選取（聚焦）的那一宮的完整內容。窄螢幕的格子放不下雜曜，完整清單在這裡。
import type {BranchId} from '@ziwei/domain';
import type {ChartDto, ChartStarDto} from '@ziwei/contracts';
import {displayedBrightness} from './brightness';
import {branchName, ganzhiName, palaceFullName, sihuaFullName, starName} from './labels';
import type {LayerView} from './time-layers';

function describe(star: ChartStarDto, layer: LayerView): string {
  const parts: string[] = [];
  const b = displayedBrightness(star);
  if (b !== null) parts.push(b);
  if (star.natalSihua !== null) parts.push(`生年${sihuaFullName(star.natalSihua)}`);
  if (layer.kind === 'active') {
    const t = layer.transforms.find((x) => x.star === star.id);
    if (t) parts.push(`${layer.prefix}${sihuaFullName(t.sihua)}`);
  }
  return parts.join('・');
}

function StarList({title, stars, layer}: {title: string; stars: readonly ChartStarDto[]; layer: LayerView}) {
  if (stars.length === 0) return null;
  return (
    <div className="detail-group">
      <dt>{title}</dt>
      <dd>
        <ul className="detail-stars">
          {stars.map((s) => {
            const extra = describe(s, layer);
            return (
              <li key={s.id}>
                {starName(s.id)}
                {extra !== '' && <span className="detail-star-extra">（{extra}）</span>}
              </li>
            );
          })}
        </ul>
      </dd>
    </div>
  );
}

interface PalaceDetailProps {
  chart: ChartDto;
  branch: BranchId;
  layer: LayerView;
}

export function PalaceDetail({chart, branch, layer}: PalaceDetailProps) {
  const p = chart.palaces.find((x) => x.branch === branch);
  if (!p) return null;
  const borrowed = p.borrowedFromBranch === null ? undefined : chart.palaces.find((x) => x.branch === p.borrowedFromBranch);
  return (
    <section className="palace-detail" aria-labelledby="palace-detail-title">
      <h2 id="palace-detail-title" className="detail-title">
        {palaceFullName(chart.palaceNaming, p.palace)}
        <span className="detail-sub">
          {ganzhiName(p.stem, p.branch)}・大限 {p.decadal.startAge}–{p.decadal.endAge} 歲
          {p.isShen ? '・身宮' : ''}
          {layer.kind === 'active' && layer.palaceBranch === branch ? `・${layer.mingLabel}` : ''}
        </span>
      </h2>
      <dl className="detail-list">
        {p.isEmpty && (
          <div className="detail-group">
            <dt>主星</dt>
            <dd>
              空宮，借對宮（{borrowed ? branchName(borrowed.branch) : '未知'}）的主星：
              {borrowed ? borrowed.majorStars.map((s) => starName(s.id)).join('、') : '無'}
            </dd>
          </div>
        )}
        <StarList title="主星" stars={p.majorStars} layer={layer} />
        <StarList title="輔星與煞星" stars={p.auxStars} layer={layer} />
        <StarList title="雜曜" stars={p.miscStars} layer={layer} />
      </dl>
    </section>
  );
}
