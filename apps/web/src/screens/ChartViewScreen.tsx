import {useState} from 'react';
import {ChatComposer} from '@astryxdesign/core/Chat';
import {Heading} from '@astryxdesign/core/Heading';
import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import {Text} from '@astryxdesign/core/Text';
import {BoardFrame} from '../components/BoardFrame';
import {Pending} from '../components/Pending';
import {HEALTH_DISCLAIMER} from '../legal';

/** 時間層：本命、大限、流年（PRD 的三個時間層）。 */
const TIME_LAYERS = [
  {id: 'natal', label: '本命'},
  {id: 'decade', label: '大限'},
  {id: 'year', label: '流年'},
] as const;
type TimeLayerId = (typeof TIME_LAYERS)[number]['id'];

/** 命盤與對話並排：寬螢幕左盤右談，窄螢幕先盤後談。 */
export function ChartViewScreen() {
  const [layer, setLayer] = useState<TimeLayerId>('natal');

  return (
    <div className="page chart-page">
      <div className="chart-head">
        <Heading level={1}>命盤與解讀</Heading>
        <SegmentedControl
          label="時間層"
          value={layer}
          onChange={(v) => setLayer(v as TimeLayerId)}
          isDisabled
          disabledMessage="排盤結果接上後才能切換時間層"
        >
          {TIME_LAYERS.map((t) => (
            <SegmentedControlItem key={t.id} value={t.id} label={t.label} />
          ))}
        </SegmentedControl>
      </div>

      <div className="chart-layout">
        <section className="chart-board" aria-label="命盤">
          <BoardFrame />
        </section>

        <section className="chart-talk" aria-labelledby="talk-heading">
          <div className="talk-head">
            <Heading level={2} id="talk-heading">
              AI 解讀
            </Heading>
            <Text type="supporting" color="secondary" display="block">
              每一句斷語都附出處；講到哪一宮，盤上就標出哪一宮。
            </Text>
          </div>
          <div className="talk-body">
            <Pending what="AI 解讀對話、指盤與出處卡" until="P4 對話介面與出處卡">
              <p className="pending-note">新帳號要等管理員核可 AI 額度後才能使用；排盤與查看斷語不需要核可。</p>
            </Pending>
          </div>
          <p className="talk-health" role="note">
            談到疾厄宮與健康時：{HEALTH_DISCLAIMER}。
          </p>
          <ChatComposer
            onSubmit={() => undefined}
            isDisabled
            placeholder="AI 解讀尚未接上"
            elevation="none"
          />
        </section>
      </div>
    </div>
  );
}
