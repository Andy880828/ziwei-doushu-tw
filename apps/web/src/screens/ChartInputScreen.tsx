import {useEffect, useRef, useState} from 'react';
import type {ComponentProps} from 'react';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {CheckboxInput} from '@astryxdesign/core/CheckboxInput';
import {Collapsible} from '@astryxdesign/core/Collapsible';
import {FormLayout} from '@astryxdesign/core/FormLayout';
import {Heading} from '@astryxdesign/core/Heading';
import {NumberInput} from '@astryxdesign/core/NumberInput';
import {RadioList, RadioListItem} from '@astryxdesign/core/RadioList';
import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import {Selector} from '@astryxdesign/core/Selector';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {TimeInput} from '@astryxdesign/core/TimeInput';
import type {BirthInputDto, ComputeChartResponse, OverlapChoiceId} from '@ziwei/contracts';
import {BRANCHES, CHART_PROFILES, GENDERS, PALACE_NAMES, TAIWAN_CITIES} from '@ziwei/domain';
import type {ChartProfileId, GenderId} from '@ziwei/domain';
import {localDateAsOf} from '../api/as-of';
import {computeChart} from '../api/client';
import {branchName, clockLabel, lunarDayName, lunarMonthName, utcOffsetLabel} from '../chart/labels';
import {useChartSession} from '../chart-session';
import {buildBirthInput, buildRequest, fixErrors, INITIAL_FORM, invalidErrors} from '../input/birth-form';
import type {BirthFormState, FieldErrors, FormField} from '../input/birth-form';
import {leapCheckbox, lunarDayHint} from '../input/lunar-year';
import {useLunarYear} from '../input/use-lunar-year';
import {useRouter} from '../router';

type TimeValue = Parameters<NonNullable<ComponentProps<typeof TimeInput>['onChange']>>[0] & string;
type OverlapOptions = Extract<ComputeChartResponse, {kind: 'needs-overlap-choice'}>['options'];

const SOLAR_MONTHS = Array.from({length: 12}, (_, i) => ({value: String(i + 1), label: `${i + 1} 月`}));
const LUNAR_MONTHS = Array.from({length: 12}, (_, i) => ({value: String(i + 1), label: lunarMonthName(i + 1)}));
const LUNAR_DAYS = Array.from({length: 30}, (_, i) => ({value: String(i + 1), label: lunarDayName(i + 1)}));
const CITY_OPTIONS = TAIWAN_CITIES.map((c) => ({value: c.id, label: c.name}));
/** 時辰支的慣用鐘點範圍（每支兩小時，子時跨午夜）。這是時辰的定義，不是換算：直接選時辰時排盤不再做真太陽時修正 */
const BRANCH_OPTIONS = BRANCHES.map((b, i) => {
  const from = (i * 2 + 23) % 24;
  const to = (i * 2 + 1) % 24;
  return {value: String(i), label: `${branchName(b.id)}時（${String(from).padStart(2, '0')}–${String(to).padStart(2, '0')} 點）`};
});
/** 設定組的說明。宮名從 domain 取：兩組的差別目前就是這兩宮的叫法 */
const PROFILE_NOTES: Record<ChartProfileId, string> = {
  taiwan: `預設。用台灣慣用宮名（${PALACE_NAMES.taiwan.puyi}、${PALACE_NAMES.taiwan.guanlu}）`,
  upstream: `與開源上游引擎逐盤相同，用古籍宮名（${PALACE_NAMES.classic.puyi}、${PALACE_NAMES.classic.guanlu}）`,
};
const OVERLAP_LABELS: Record<OverlapChoiceId, string> = {
  earlier: '第一次出現的那個鐘點（當時還是日光節約時間）',
  later: '第二次出現的那個鐘點（時鐘已經撥回標準時間）',
};

/** 送出後的畫面狀態。網路類錯誤分開：使用者該做的事不同（等一下、重試、什麼都不能做） */
type Notice =
  | {kind: 'none'}
  | {kind: 'rate-limited'; seconds: number | null}
  | {kind: 'server-error'}
  | {kind: 'network-error'};

export function ChartInputScreen() {
  const {setSession} = useChartSession();
  const {navigate} = useRouter();
  const [nickname, setNickname] = useState('');
  const [form, setForm] = useState<BirthFormState>(INITIAL_FORM);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [notice, setNotice] = useState<Notice>({kind: 'none'});
  const [overlap, setOverlap] = useState<{birth: BirthInputDto; options: OverlapOptions; choice: OverlapChoiceId} | null>(null);
  const [isSubmitting, setSubmitting] = useState(false);
  const inflight = useRef<AbortController | null>(null);
  // 送出後有欄位錯誤：把焦點移到第一個有錯的欄位（鍵盤與報讀器使用者不必自己找錯在哪）。
  // 用遞增的序號觸發，等錯誤畫上去（aria-invalid）之後才找。
  const formRef = useRef<HTMLFormElement>(null);
  const [errorFocusTick, setErrorFocusTick] = useState(0);
  const showErrors = (next: FieldErrors) => {
    setErrors(next);
    setErrorFocusTick((n) => n + 1);
  };
  useEffect(() => {
    if (errorFocusTick === 0) return;
    formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"], [data-error-for] [role="radio"]')?.focus();
  }, [errorFocusTick]);

  const update = (patch: Partial<BirthFormState>, clears: FormField[]) => {
    setForm((f) => ({...f, ...patch}));
    setOverlap(null);
    setErrors((e) => {
      const next = {...e};
      for (const k of [...clears, 'general' as const]) delete next[k];
      return next;
    });
  };

  const send = async (birth: BirthInputDto) => {
    inflight.current?.abort();
    const ac = new AbortController();
    inflight.current = ac;
    setSubmitting(true);
    setNotice({kind: 'none'});
    const request = buildRequest(birth, form.profile, localDateAsOf(new Date()));
    try {
      const out = await computeChart(request, {signal: ac.signal});
      if (out.kind === 'rate-limited') return setNotice({kind: 'rate-limited', seconds: out.retryAfterSeconds});
      // rejected（401／403／404／409）不會出現在匿名排盤上；真的出現就是前後端版本不一致，同樣只能稍後再試
      if (out.kind === 'server-error' || out.kind === 'bad-response' || out.kind === 'rejected') return setNotice({kind: 'server-error'});
      if (out.kind === 'network-error') return setNotice({kind: 'network-error'});
      if (out.kind === 'invalid') return showErrors(invalidErrors(out.fields));
      const r = out.response;
      if (r.kind === 'needs-overlap-choice') {
        setOverlap({birth, options: r.options, choice: 'earlier'});
        return;
      }
      if (r.kind === 'needs-input-fix') {
        setOverlap(null);
        showErrors(fixErrors(r));
        return;
      }
      setSession({request, chart: r.chart, timeLayers: r.timeLayers, nickname, saved: null});
      navigate('/chart');
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      throw err;
    } finally {
      if (inflight.current === ac) {
        inflight.current = null;
        setSubmitting(false);
      }
    }
  };

  const submit = () => {
    const built = buildBirthInput(form);
    if (!built.ok) {
      showErrors(built.errors);
      return;
    }
    setErrors({});
    void send(built.birth);
  };

  const submitOverlap = () => {
    if (!overlap) return;
    const t = overlap.birth.time;
    if (t.kind !== 'taiwan-clock') return;
    void send({...overlap.birth, time: {...t, overlap: overlap.choice}});
  };

  const status = (f: FormField) => (errors[f] ? {type: 'error' as const, message: errors[f]} : undefined);
  const withStatus = (f: FormField) => {
    const s = status(f);
    return s ? {status: s} : {};
  };
  const isLunar = form.dateCalendar === 'lunar';
  const lunarYear = useLunarYear(form);
  const leap = leapCheckbox(lunarYear, form);
  const dayHint = lunarDayHint(lunarYear, form);
  // 查到的答案與目前的勾選矛盾（換了年份或月份）：取消勾選，不留一個送出必錯的狀態
  const mustClearLeap = leap.mustClear && form.isLeapMonth;
  useEffect(() => {
    if (mustClearLeap) setForm((f) => (f.isLeapMonth ? {...f, isLeapMonth: false} : f));
  }, [mustClearLeap]);

  return (
    <div className="page input-page">
      <div className="input-intro">
        <Heading level={1}>排一張命盤</Heading>
        <Text color="secondary" display="block">
          用身分證上的民國年月日與出生地。不知道出生時間的話，可以問家人或查出生證明。
        </Text>
      </div>

      <div className="input-layout">
        <form
          ref={formRef}
          className="input-form"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          {errors.general && <Banner status="error" title="排不出這張盤" description={errors.general} collapsible={false} />}
          {notice.kind === 'rate-limited' && (
            <Banner
              status="warning"
              title="操作太頻繁"
              description={notice.seconds === null ? '請稍等一下再排盤。' : `請 ${notice.seconds} 秒後再排盤。`}
              collapsible={false}
            />
          )}
          {notice.kind === 'server-error' && (
            <Banner status="error" title="排盤時發生錯誤" description="伺服器暫時無法排盤，請稍後再試。你填的資料都還在。" collapsible={false} />
          )}
          {notice.kind === 'network-error' && (
            <Banner
              status="error"
              title="連不上伺服器"
              description="請確認網路連線，再按「重試」。你填的資料都還在。"
              collapsible={false}
              endContent={<Button label="重試" size="sm" onClick={submit} />}
            />
          )}

          <FormLayout defaultOptionality="required">
            <TextInput
              label="稱呼"
              description="只顯示在命盤中央，方便你分辨不同的盤，不會送到伺服器"
              isOptional
              value={nickname}
              onChange={(v) => setNickname(v)}
              autoComplete="off"
            />

            <fieldset className="field-group">
              <legend className="field-legend">出生年</legend>
              <SegmentedControl
                label="年份寫法"
                value={form.yearCalendar}
                onChange={(v) => update({yearCalendar: v as BirthFormState['yearCalendar']}, ['year'])}
              >
                <SegmentedControlItem value="minguo" label="民國" />
                <SegmentedControlItem value="gregorian" label="西元" />
              </SegmentedControl>
              <div className="year-row">
                {form.yearCalendar === 'minguo' && (
                  <Selector
                    label="紀元"
                    options={[
                      {value: 'minguo', label: '民國'},
                      {value: 'before-minguo', label: '民前（1911 年以前）'},
                    ]}
                    value={form.era}
                    onChange={(v) => v && update({era: v as BirthFormState['era']}, ['year'])}
                  />
                )}
                <NumberInput
                  label={form.yearCalendar === 'minguo' ? (form.era === 'minguo' ? '民國幾年' : '民前幾年') : '西元年'}
                  value={form.year}
                  onChange={(v) => update({year: v}, ['year'])}
                  isIntegerOnly
                  placeholder={form.yearCalendar === 'minguo' ? '例如 79' : '例如 1990'}
                  {...withStatus('year')}
                />
              </div>
            </fieldset>

            <fieldset className="field-group">
              <legend className="field-legend">出生月日</legend>
              <SegmentedControl
                label="曆法"
                value={form.dateCalendar}
                onChange={(v) => update({dateCalendar: v as BirthFormState['dateCalendar'], day: null, isLeapMonth: false}, ['date'])}
              >
                <SegmentedControlItem value="solar" label="國曆" />
                <SegmentedControlItem value="lunar" label="農曆" />
              </SegmentedControl>
              <div className="date-row">
                <Selector
                  label="月"
                  options={isLunar ? LUNAR_MONTHS : SOLAR_MONTHS}
                  hasClear
                  value={form.month === null ? null : String(form.month)}
                  onChange={(v) => update({month: v === null ? null : Number(v)}, ['date'])}
                  placeholder="選擇月份"
                  {...withStatus('date')}
                />
                {isLunar ? (
                  <Selector
                    label="日"
                    options={LUNAR_DAYS}
                    hasClear
                    value={form.day === null ? null : String(form.day)}
                    onChange={(v) => update({day: v === null ? null : Number(v)}, ['date'])}
                    placeholder="選擇日期"
                    {...(dayHint ? {status: {type: 'error' as const, message: dayHint}} : {})}
                  />
                ) : (
                  <NumberInput
                    label="日"
                    value={form.day}
                    onChange={(v) => update({day: v}, ['date'])}
                    isIntegerOnly
                    min={1}
                    max={31}
                    placeholder="1–31"
                  />
                )}
              </div>
              {isLunar && (
                <CheckboxInput
                  label="閏月"
                  description={leap.description}
                  isDisabled={leap.isDisabled}
                  value={form.isLeapMonth}
                  onChange={(v) => update({isLeapMonth: v}, ['date'])}
                />
              )}
            </fieldset>

            <fieldset className="field-group">
              <legend className="field-legend">出生時間</legend>
              <SegmentedControl label="時間輸入方式" value={form.timeKind} onChange={(v) => update({timeKind: v as BirthFormState['timeKind']}, ['time', 'city'])}>
                <SegmentedControlItem value="taiwan-clock" label="鐘點與縣市" />
                <SegmentedControlItem value="branch" label="直接選時辰" />
              </SegmentedControl>
              {form.timeKind === 'taiwan-clock' ? (
                <>
                  <TimeInput
                    label="出生時間（當時鐘錶上的時間）"
                    description="填到分鐘。排盤會依當年的時制（含日光節約時間）與出生地的經度換算真太陽時"
                    {...(form.clock ? {value: form.clock as TimeValue} : {})}
                    onChange={(v) => update({clock: v ?? null}, ['time'])}
                    hourFormat="24h"
                    {...withStatus('time')}
                  />
                  <Selector
                    label="出生地"
                    description="用縣市政府所在地的經度做真太陽時修正"
                    options={CITY_OPTIONS}
                    hasClear
                    value={form.cityId}
                    onChange={(v) => update({cityId: v}, ['city', 'time'])}
                    hasSearch
                    searchPlaceholder="輸入縣市名稱"
                    emptySearchText="找不到這個縣市"
                    placeholder="選擇縣市"
                    presentation="adaptive"
                    {...withStatus('city')}
                  />
                </>
              ) : (
                <Selector
                  label="時辰"
                  description="已經知道時辰時用這個；排盤不再做日光節約與真太陽時換算"
                  options={BRANCH_OPTIONS}
                  hasClear
                  value={form.hourBranchIndex === null ? null : String(form.hourBranchIndex)}
                  onChange={(v) => update({hourBranchIndex: v === null ? null : Number(v)}, ['time'])}
                  placeholder="選擇時辰"
                  {...withStatus('time')}
                />
              )}
            </fieldset>

            <div className="field-block" data-error-for={errors.gender ? 'gender' : undefined}>
              <span className="field-legend" id="gender-label">
                性別
              </span>
              <SegmentedControl label="性別" value={form.gender ?? ''} onChange={(v) => update({gender: v as GenderId}, ['gender'])}>
                {GENDERS.map((g) => (
                  <SegmentedControlItem key={g.id} value={g.id} label={g.name} />
                ))}
              </SegmentedControl>
              {errors.gender ? (
                <Text type="supporting" display="block">
                  <span className="field-error">{errors.gender}</span>
                </Text>
              ) : (
                <Text type="supporting" color="secondary" display="block">
                  紫微斗數以性別與出生年的陰陽決定大限往哪個方向走。
                </Text>
              )}
            </div>

            <Collapsible trigger={<Text weight="semibold">進階</Text>} defaultIsOpen={form.profile !== 'taiwan' || errors.profile !== undefined} className="advanced">
              <RadioList
                label="排盤設定組"
                description="只影響宮名慣用語等具名設定；安星與四化規則兩者相同"
                value={form.profile}
                onChange={(v) => update({profile: v as ChartProfileId}, ['profile'])}
                {...withStatus('profile')}
              >
                {CHART_PROFILES.map((p) => (
                  <RadioListItem
                    key={p.id}
                    value={p.id}
                    label={p.name}
                    description={PROFILE_NOTES[p.id]}
                  />
                ))}
              </RadioList>
            </Collapsible>
          </FormLayout>

          {overlap && (
            <section className="overlap-choice" aria-label="選擇重複的鐘點">
              <Banner
                status="warning"
                title="這個鐘點當天出現了兩次"
                description="當時日光節約時間結束，時鐘往回撥一小時，同一個鐘點走了兩遍。請選你出生的是哪一次；不確定的話可以問家人，或兩種都排來比較。"
                collapsible={false}
              />
              <RadioList
                label="選擇出生的那一次"
                value={overlap.choice}
                onChange={(v) => setOverlap({...overlap, choice: v as OverlapChoiceId})}
              >
                {overlap.options.map((o) => (
                  <RadioListItem
                    key={o.overlap}
                    value={o.overlap}
                    label={OVERLAP_LABELS[o.overlap]}
                    description={`當時時制 ${utcOffsetLabel(o.utcOffsetMinutes)}；換成標準時間是 ${o.standard.month} 月 ${o.standard.day} 日 ${clockLabel(o.standard.hour, o.standard.minute)}`}
                  />
                ))}
              </RadioList>
              <Button variant="primary" label="用這一次排盤" onClick={submitOverlap} isLoading={isSubmitting} />
            </section>
          )}

          <div className="input-submit">
            <Button type="submit" variant={overlap ? 'secondary' : 'primary'} size="lg" label="排盤" isLoading={isSubmitting} />
            <Text type="supporting" color="secondary">
              時間層以這台裝置的今天日期計算。
            </Text>
          </div>
        </form>

        <aside className="input-aside" aria-labelledby="input-aside-heading">
          <Heading level={2} accessibilityLevel={2} id="input-aside-heading">
            這些資料怎麼用
          </Heading>
          <dl className="usage-list">
            <dt>民國年</dt>
            <dd>直接輸入身分證上的年份，不用自己換成西元。民國元年以前出生請選「民前」。</dd>
            <dt>國曆與農曆</dt>
            <dd>知道農曆生日也可以直接填，閏月出生請勾「閏月」。</dd>
            <dt>出生時間與出生地</dt>
            <dd>
              時辰差一格，整張盤就不同。各縣市的經度不同，真太陽時最多可差到十幾分鐘，出生時間接近時辰交界時會改變結果。
            </dd>
            <dt>日光節約時間</dt>
            <dd>臺灣過去有些年份的夏天把時鐘撥快一小時。排盤會扣回來，你只要填當時鐘錶上的時間。</dd>
            <dt>資料保存</dt>
            <dd>排好的盤只留在這個分頁。登入後可以把命盤存在帳號裡，也可以隨時刪除單筆或全部。</dd>
          </dl>
        </aside>
      </div>
    </div>
  );
}
