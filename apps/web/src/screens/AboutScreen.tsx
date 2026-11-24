import {Link} from '@astryxdesign/core/Link';
import {
  DATASET_ATTRIBUTION,
  ENGINE_ATTRIBUTIONS,
  GENERAL_DISCLAIMER,
  HEALTH_DISCLAIMER,
  NI_CONTENT_NOTICE,
} from '../legal';

/**
 * 關於：全站唯一放聲明與來源標註的畫面（使用者 2026-11-24 決定：操作畫面不放聲明）。
 * 文字一律取 src/legal.ts，不在這裡寫第二份；test/about.test.tsx 守住每一項都在。
 */
export function AboutScreen() {
  return (
    <article className="about">
      <h1>關於</h1>

      <section aria-labelledby="about-health">
        <h2 id="about-health">健康內容</h2>
        <p role="note">
          疾厄宮與健康相關的斷語{HEALTH_DISCLAIMER}。身體不舒服請就醫。
        </p>
      </section>

      <section aria-labelledby="about-sources">
        <h2 id="about-sources">資料來源</h2>
        <p>
          斷語取自{' '}
          <Link href={DATASET_ATTRIBUTION.url} isExternalLink type="inherit">
            {DATASET_ATTRIBUTION.name}
          </Link>
          ，作者 {DATASET_ATTRIBUTION.author}，以{' '}
          <Link href={DATASET_ATTRIBUTION.licenseUrl} isExternalLink type="inherit">
            {DATASET_ATTRIBUTION.license}
          </Link>{' '}
          授權。
        </p>
        <p>解讀中{NI_CONTENT_NOTICE}</p>
      </section>

      <section aria-labelledby="about-engine">
        <h2 id="about-engine">排盤引擎</h2>
        <p>本站的排盤引擎改寫自下列以 MIT License 釋出的專案，並保留其版權聲明：</p>
        <ul>
          {ENGINE_ATTRIBUTIONS.map((a) => (
            <li key={a.name}>
              <Link href={a.url} isExternalLink type="inherit">
                {a.name}
              </Link>
              （{a.license}，{a.copyright}）
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="about-disclaimer">
        <h2 id="about-disclaimer">免責</h2>
        <p>{GENERAL_DISCLAIMER}</p>
      </section>

      <section aria-labelledby="about-usage">
        <h2 id="about-usage">填資料的小提醒</h2>
        <dl>
          <dt>民國年</dt>
          <dd>直接輸入身分證上的年份；民國元年以前出生請選「民前」。</dd>
          <dt>國曆與農曆</dt>
          <dd>知道農曆生日可以直接填，閏月出生請勾「閏月」。</dd>
          <dt>出生時間與出生地</dt>
          <dd>時辰差一格，整張盤就不同。各縣市經度不同，真太陽時最多差十幾分鐘，接近時辰交界時會改變結果。</dd>
          <dt>日光節約時間</dt>
          <dd>臺灣過去有些年份夏天把時鐘撥快一小時，排盤會扣回來；你填當時鐘錶上的時間即可。</dd>
          <dt>資料保存</dt>
          <dd>排好的盤只留在這個分頁；登入後可存進帳號，也可隨時刪除單筆或全部。</dd>
        </dl>
      </section>
    </article>
  );
}
