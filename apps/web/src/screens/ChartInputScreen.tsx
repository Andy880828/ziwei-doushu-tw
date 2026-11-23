import {useState} from 'react';
import type {ComponentProps} from 'react';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {FormLayout} from '@astryxdesign/core/FormLayout';
import {Heading} from '@astryxdesign/core/Heading';
import {NumberInput} from '@astryxdesign/core/NumberInput';
import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import {Selector} from '@astryxdesign/core/Selector';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {TimeInput} from '@astryxdesign/core/TimeInput';
import {GENDERS, TAIWAN_CITIES} from '@ziwei/domain';
import type {GenderId} from '@ziwei/domain';

type TimeValue = Parameters<NonNullable<ComponentProps<typeof TimeInput>['onChange']>>[0] & string;

const MONTH_OPTIONS = Array.from({length: 12}, (_, i) => ({value: String(i + 1), label: `${i + 1} 月`}));
const CITY_OPTIONS = TAIWAN_CITIES.map((c) => ({value: c.id, label: c.name}));

/** 排盤輸入。表單欄位可以操作，但送出要等排盤 API 接上，按鈕明白標示停用原因。 */
export function ChartInputScreen() {
  const [nickname, setNickname] = useState('');
  const [rocYear, setRocYear] = useState<number | null>(null);
  const [month, setMonth] = useState<string | null>(null);
  const [day, setDay] = useState<number | null>(null);
  const [time, setTime] = useState<TimeValue | undefined>(undefined);
  const [gender, setGender] = useState<GenderId>('female');
  const [city, setCity] = useState<string | null>(null);

  return (
    <div className="page input-page">
      <div className="input-intro">
        <Heading level={1}>排一張命盤</Heading>
        <Text color="secondary" display="block">
          用身分證上的民國年月日與出生地。不知道出生時間的話，可以問家人或查出生證明。
        </Text>
      </div>

      <Banner
        status="info"
        title="這是版面預覽"
        description="欄位可以填，但排盤功能還沒接上後端，所以目前無法送出。"
        collapsible={false}
      />

      <div className="input-layout">
        <form className="input-form" onSubmit={(e) => e.preventDefault()} aria-describedby="input-submit-note">
          <FormLayout defaultOptionality="required">
            <TextInput
              label="稱呼"
              description="只顯示在命盤中央，方便你分辨不同的盤"
              isOptional
              value={nickname}
              onChange={(v) => setNickname(v)}
              autoComplete="off"
            />
            <fieldset className="date-row">
              <legend className="field-legend">出生日期（國曆）</legend>
              <NumberInput
                label="民國年"
                value={rocYear}
                onChange={(v) => setRocYear(v)}
                isIntegerOnly
                min={1}
                placeholder="例如 75"
              />
              <Selector label="月" options={MONTH_OPTIONS} hasClear value={month} onChange={(v) => setMonth(v)} placeholder="選擇月份" />
              <NumberInput label="日" value={day} onChange={(v) => setDay(v)} isIntegerOnly min={1} max={31} placeholder="1–31" />
            </fieldset>
            <TimeInput
              label="出生時間"
              description="填到分鐘。排盤會依出生地與當年是否實施日光節約時間換算時辰"
              {...(time ? {value: time} : {})}
              onChange={(v) => setTime(v)}
              hourFormat="24h"
            />
            <div className="field-block">
              <span className="field-legend" id="gender-label">性別</span>
              <SegmentedControl label="性別" value={gender} onChange={(v) => setGender(v as GenderId)}>
                {GENDERS.map((g) => (
                  <SegmentedControlItem key={g.id} value={g.id} label={g.name} />
                ))}
              </SegmentedControl>
              <Text type="supporting" color="secondary" display="block">
                紫微斗數以性別與出生年的陰陽決定大限往哪個方向走。
              </Text>
            </div>
            <Selector
              label="出生地"
              description="用縣市政府所在地的經度做真太陽時修正"
              options={CITY_OPTIONS}
              hasClear
              value={city}
              onChange={(v) => setCity(v)}
              hasSearch
              searchPlaceholder="輸入縣市名稱"
              placeholder="選擇縣市"
              presentation="adaptive"
            />
          </FormLayout>
          <div className="input-submit">
            <Button
              type="submit"
              variant="primary"
              size="lg"
              label="排盤"
              isDisabled
              tooltip="排盤 API 尚未接上"
            />
            <Text type="supporting" color="secondary" id="input-submit-note">
              排盤 API 接上後才能送出。
            </Text>
          </div>
        </form>

        <aside className="input-aside" aria-labelledby="input-aside-heading">
          <Heading level={2} accessibilityLevel={2} id="input-aside-heading">
            這些資料怎麼用
          </Heading>
          <dl className="usage-list">
            <dt>民國年</dt>
            <dd>直接輸入身分證上的年份，不用自己換成西元。</dd>
            <dt>出生時間與出生地</dt>
            <dd>
              時辰差一格，整張盤就不同。各縣市的經度不同，真太陽時最多可差到十幾分鐘，出生時間接近時辰交界時會改變結果。
            </dd>
            <dt>日光節約時間</dt>
            <dd>臺灣過去有些年份的夏天把時鐘撥快一小時。排盤要扣回來，你只要填當時鐘錶上的時間。</dd>
            <dt>資料保存</dt>
            <dd>登入後可以把命盤存在帳號裡，也可以隨時刪除單筆或全部。</dd>
          </dl>
        </aside>
      </div>
    </div>
  );
}
