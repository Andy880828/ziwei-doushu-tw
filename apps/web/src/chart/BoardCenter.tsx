// 命盤中宮：五行局、陰陽男女、命主身主、四柱、出生資料回顯（輸入了什麼、後端換算成什麼）。
import type {ChartDto, ComputeChartRequest, TimeLayersDto} from '@ziwei/contracts';
import {
  branchName,
  cityName,
  clockLabel,
  ganzhiName,
  lunarDayName,
  lunarMonthName,
  profileName,
  starName,
  utcOffsetLabel,
  wuxingJuName,
  ymdLabel,
  yinyangGenderName,
} from './labels';

const PILLARS = [
  {key: 'year', label: '年'},
  {key: 'month', label: '月'},
  {key: 'day', label: '日'},
  {key: 'hour', label: '時'},
] as const;

/** 使用者輸入的出生年月日，照輸入的寫法回顯（民國年就寫民國年） */
function inputDateEcho(req: ComputeChartRequest): string {
  const y = req.birth.year;
  const year = y.calendar === 'gregorian' ? `西元 ${y.year} 年` : `${y.era === 'minguo' ? '民國' : '民前'} ${y.year} 年`;
  const d = req.birth.date;
  if (d.calendar === 'solar') return `${year} ${d.month} 月 ${d.day} 日（國曆）`;
  return `${year}農曆${d.isLeapMonth ? '閏' : ''}${lunarMonthName(d.month)}${lunarDayName(d.day)}`;
}

function inputTimeEcho(req: ComputeChartRequest): string {
  const t = req.birth.time;
  if (t.kind === 'branch') return `直接指定時辰`;
  return `${cityName(t.cityId)} ${clockLabel(t.hour, t.minute)}（當地鐘點）`;
}

interface BoardCenterProps {
  chart: ChartDto;
  timeLayers: TimeLayersDto;
  request: ComputeChartRequest;
  nickname: string;
}

export function BoardCenter({chart, timeLayers, request, nickname}: BoardCenterProps) {
  const b = chart.birth;
  const sameDay = b.solarDate.year === b.chartDate.year && b.solarDate.month === b.chartDate.month && b.solarDate.day === b.chartDate.day;
  return (
    <div className="center">
      <div className="center-head">
        <p className="center-title">{nickname.trim() === '' ? '命盤' : nickname.trim()}</p>
        <p className="center-ju">
          {yinyangGenderName(chart.yinyangGender)}・{wuxingJuName(chart.wuxingJu)}
        </p>
      </div>
      <dl className="center-facts">
        <div>
          <dt>命主</dt>
          <dd>{starName(chart.mingZhu)}</dd>
        </div>
        <div>
          <dt>身主</dt>
          <dd>{starName(chart.shenZhu)}</dd>
        </div>
      </dl>
      <table className="center-pillars">
        <caption className="visually-hidden">四柱（節氣換年換月）</caption>
        <thead>
          <tr>
            {PILLARS.map((p) => (
              <th key={p.key} scope="col">
                {p.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            {PILLARS.map((p) => (
              <td key={p.key}>{ganzhiName(chart.fourPillars.solarTerm[p.key].stem, chart.fourPillars.solarTerm[p.key].branch)}</td>
            ))}
          </tr>
        </tbody>
      </table>
      <dl className="center-birth">
        <div>
          <dt>輸入</dt>
          <dd>
            {inputDateEcho(request)}，{inputTimeEcho(request)}
          </dd>
        </div>
        <div>
          <dt>國曆</dt>
          <dd>{ymdLabel(b.solarDate)}</dd>
        </div>
        <div>
          <dt>農曆</dt>
          <dd>
            {b.lunarDate.year} 年{b.lunarDate.isLeapMonth ? '閏' : ''}
            {lunarMonthName(b.lunarDate.month)}
            {lunarDayName(b.lunarDate.day)}
          </dd>
        </div>
        {b.clock !== null && (
          <>
            <div>
              <dt>當時時制</dt>
              <dd>
                {utcOffsetLabel(b.clock.utcOffsetMinutes)}
                {b.clock.utcOffsetMinutes === 480 ? '（標準時間）' : '（日光節約時間或日本時間）'}
                {b.clock.overlap !== null && `，取${b.clock.overlap === 'earlier' ? '第一次' : '第二次'}出現的鐘點`}
              </dd>
            </div>
            <div>
              <dt>真太陽時</dt>
              <dd>{clockLabel(b.clock.trueSolarTime.hour, b.clock.trueSolarTime.minute)}</dd>
            </div>
          </>
        )}
        <div>
          <dt>時辰</dt>
          <dd>{branchName(b.hourBranch)}時</dd>
        </div>
        {!sameDay && (
          <div>
            <dt>排盤日</dt>
            <dd>{ymdLabel(b.chartDate)}（真太陽時或晚子時換日）</dd>
          </div>
        )}
        <div>
          <dt>設定組</dt>
          <dd>{profileName(chart.profile)}</dd>
        </div>
        {timeLayers.kind === 'resolved' && (
          <div>
            <dt>今天</dt>
            <dd>
              {ymdLabel(timeLayers.asOf)}，虛歲 {timeLayers.nominalAge}
            </dd>
          </div>
        )}
      </dl>
    </div>
  );
}
