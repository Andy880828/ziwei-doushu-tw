import {Link} from '@astryxdesign/core/Link';
import {Text} from '@astryxdesign/core/Text';
import {
  DATASET_ATTRIBUTION,
  ENGINE_ATTRIBUTIONS,
  GENERAL_DISCLAIMER,
  HEALTH_DISCLAIMER,
  NI_CONTENT_NOTICE,
} from '../legal';

/** 頁尾：健康聲明放第一行、字級與本文相同，不縮成角落的小字。 */
export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="site-footer-inner">
        <p className="footer-health" role="note">
          <span className="footer-health-label">健康內容</span>
          <span>疾厄宮與健康相關的斷語{HEALTH_DISCLAIMER}。身體不舒服請就醫。</span>
        </p>
        <div className="footer-columns">
          <section aria-labelledby="footer-sources">
            <h2 id="footer-sources" className="footer-heading">資料來源</h2>
            <Text type="supporting" color="secondary" display="block">
              斷語取自{' '}
              <Link href={DATASET_ATTRIBUTION.url} isExternalLink type="inherit">
                {DATASET_ATTRIBUTION.name}
              </Link>
              ，作者 {DATASET_ATTRIBUTION.author}，以{' '}
              <Link href={DATASET_ATTRIBUTION.licenseUrl} isExternalLink type="inherit">
                {DATASET_ATTRIBUTION.license}
              </Link>{' '}
              授權。
            </Text>
            <Text type="supporting" color="secondary" display="block">
              解讀中{NI_CONTENT_NOTICE}
            </Text>
          </section>
          <section aria-labelledby="footer-engine">
            <h2 id="footer-engine" className="footer-heading">排盤引擎</h2>
            <Text type="supporting" color="secondary" display="block">
              本站的排盤引擎改寫自下列以 MIT License 釋出的專案，並保留其版權聲明：
            </Text>
            <ul className="footer-list">
              {ENGINE_ATTRIBUTIONS.map((a) => (
                <li key={a.name}>
                  <Text type="supporting" color="secondary">
                    <Link href={a.url} isExternalLink type="inherit">
                      {a.name}
                    </Link>
                    （{a.license}，{a.copyright}）
                  </Text>
                </li>
              ))}
            </ul>
          </section>
        </div>
        <Text type="supporting" color="secondary" display="block">
          {GENERAL_DISCLAIMER}
        </Text>
      </div>
    </footer>
  );
}
