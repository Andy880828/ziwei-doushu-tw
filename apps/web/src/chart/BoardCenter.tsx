// 命盤中宮：五行局、陰陽男女、四柱、出生資料一行、命主身主，最下面一行淡色小字是換算細節。
// 草圖（.impeccable/mocks/decision/r2-pick.html）的中宮只有四行：資訊種類一樣都不少，但輸入、另一種曆法、時辰合成一行，
// 鐘點與縣市、真太陽時、時制收進一行小字；排盤口徑、今天與虛歲是最後一行小字（直接選時辰時沒有前一行）。
// 每一項仍是 <dt>／<dd>（報讀器與 e2e 的 centerValue 讀得到「術語 → 內容」）；畫面上不需要術語的項目，dt 只給報讀器。
import type {ReactNode} from 'react';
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

/** 使用者輸入的出生年月日，照輸入的寫法回顯（民國年就寫民國年，農曆輸入就寫農曆）；鐘點與縣市在小字那一行，跟真太陽時放一起 */
function inputDateEcho(req: ComputeChartRequest): string {
  const y = req.birth.year;
  const year = y.calendar === 'gregorian' ? `西元 ${y.year} 年` : `${y.era === 'minguo' ? '民國' : '民前'} ${y.year} 年`;
  const d = req.birth.date;
  return d.calendar === 'solar' ? `${year} ${d.month} 月 ${d.day} 日` : `${year}農曆${d.isLeapMonth ? '閏' : ''}${lunarMonthName(d.month)}${lunarDayName(d.day)}`;
}

type Ymd = {year: number; month: number; day: number};

/** 「另一種曆法」的日期：與參考年同年時省略年份（草圖「農曆五月廿三」），跨年時寫出年份，不讓人誤以為同一年 */
function lunarLabel(l: ChartDto['birth']['lunarDate'], refYear: number): string {
  const md = `${l.isLeapMonth ? '閏' : ''}${lunarMonthName(l.month)}${lunarDayName(l.day)}`;
  return l.year === refYear ? md : `${l.year} 年${md}`;
}
function solarLabel(s: Ymd, refYear: number): string {
  return s.year === refYear ? `${s.month} 月 ${s.day} 日` : ymdLabel(s);
}

/** 一項：dt 可以只給報讀器（visually-hidden），dd 是畫面上的字 */
function Item({term, showTerm = false, children}: {term: string; showTerm?: boolean; children: ReactNode}) {
  return (
    <div className="center-item">
      <dt className={showTerm ? undefined : 'visually-hidden'}>{term}</dt>
      <dd>{children}</dd>
    </div>
  );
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
  const lunarInput = request.birth.date.calendar === 'lunar';
  const name = nickname.trim();
  const clock = request.birth.time.kind === 'taiwan-clock' ? request.birth.time : null;
  return (
    <div className="center">
      {name !== '' && <p className="center-title">{name}</p>}
      <p className="center-ju">
        {yinyangGenderName(chart.yinyangGender)}・{wuxingJuName(chart.wuxingJu)}
      </p>
      <table className="center-pillars">
        <caption className="visually-hidden">四柱（節氣換年換月）</caption>
        <thead className="visually-hidden">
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
        <Item term="輸入">{inputDateEcho(request)}</Item>
        <Item term="時辰">{branchName(b.hourBranch)}時</Item>
        {lunarInput ? (
          <Item term="國曆" showTerm>
            {solarLabel(b.solarDate, b.lunarDate.year)}
          </Item>
        ) : (
          <Item term="農曆" showTerm>
            {lunarLabel(b.lunarDate, b.solarDate.year)}
          </Item>
        )}
      </dl>
      <dl className="center-facts">
        <Item term="命主" showTerm>
          {starName(chart.mingZhu)}
        </Item>
        <Item term="身主" showTerm>
          {starName(chart.shenZhu)}
        </Item>
      </dl>
      {clock !== null && b.clock !== null && (
        <dl className="center-meta">
          <Item term="出生鐘點">
            {cityName(clock.cityId)} {clockLabel(clock.hour, clock.minute)}
          </Item>
          <Item term="真太陽時" showTerm>
            {clockLabel(b.clock.trueSolarTime.hour, b.clock.trueSolarTime.minute)}
          </Item>
          <Item term="當時時制">
            {utcOffsetLabel(b.clock.utcOffsetMinutes)}
            {b.clock.utcOffsetMinutes === 480 ? ' 標準時間' : ' 日光節約時間或日本時間'}
            {b.clock.overlap !== null && `，取${b.clock.overlap === 'earlier' ? '第一次' : '第二次'}出現的鐘點`}
          </Item>
        </dl>
      )}
      <dl className="center-meta">
        {!sameDay && (
          <Item term="排盤日" showTerm>
            {ymdLabel(b.chartDate)}（真太陽時或晚子時換日）
          </Item>
        )}
        <Item term="排盤口徑">{profileName(chart.profile)}</Item>
        {timeLayers.kind === 'resolved' && (
          <Item term="今天" showTerm>
            {ymdLabel(timeLayers.asOf)}，虛歲 {timeLayers.nominalAge}
          </Item>
        )}
      </dl>
    </div>
  );
}
