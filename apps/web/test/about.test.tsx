// 守門：/about 是全站唯一放聲明與來源標註的畫面；外殼每一頁都有通往它的連結。
// 文字取自 src/legal.ts（單一決定點），本檔不寫第二份字串。
import {cleanup, render} from '@testing-library/react';
import {afterEach, describe, expect, it} from 'vitest';
import {App} from '../src/App';
import {AboutScreen} from '../src/screens/AboutScreen';
import {ROUTES, RouterProvider} from '../src/router';
import type {ColorMode} from '../src/color-mode';
import {DATASET_ATTRIBUTION, ENGINE_ATTRIBUTIONS, GENERAL_DISCLAIMER, HEALTH_DISCLAIMER, NI_CONTENT_NOTICE} from '../src/legal';

afterEach(cleanup);

const text = (c: HTMLElement) => (c.textContent ?? '').replace(/\s+/g, ' ');
const hrefs = (c: HTMLElement) => [...c.querySelectorAll('a')].map((a) => a.getAttribute('href'));

describe('/about 的內容', () => {
  it('健康聲明、倪師聲明、免責都在', () => {
    const {container} = render(<AboutScreen />);
    const t = text(container);
    expect(HEALTH_DISCLAIMER.length).toBeGreaterThan(0);
    expect(t).toContain(HEALTH_DISCLAIMER);
    expect(t).toContain(NI_CONTENT_NOTICE);
    expect(t).toContain(GENERAL_DISCLAIMER);
  });

  it('資料集與 CC BY 兩個連結的 href、作者都在', () => {
    const {container} = render(<AboutScreen />);
    expect(hrefs(container)).toContain(DATASET_ATTRIBUTION.url);
    expect(hrefs(container)).toContain(DATASET_ATTRIBUTION.licenseUrl);
    expect(DATASET_ATTRIBUTION.licenseUrl).toMatch(/creativecommons\.org\/licenses\/by\/4\.0/);
    expect(text(container)).toContain(DATASET_ATTRIBUTION.author);
  });

  it('引擎的三筆 MIT：連結與版權聲明都在', () => {
    const {container} = render(<AboutScreen />);
    expect(ENGINE_ATTRIBUTIONS).toHaveLength(3);
    for (const a of ENGINE_ATTRIBUTIONS) {
      expect(a.license).toBe('MIT');
      expect(hrefs(container)).toContain(a.url);
      expect(text(container)).toContain(a.copyright);
    }
  });
});

describe('外殼', () => {
  const colorMode: ColorMode = {preference: 'light', resolved: 'light', toggle: () => undefined} as unknown as ColorMode;
  for (const route of ROUTES.filter((r) => r.id !== 'about')) {
    it(`${route.path}：有導覽，且有通往 /about 的連結`, async () => {
      window.history.pushState(null, '', route.path);
      const {container} = render(
        <RouterProvider>
          <App colorMode={colorMode} />
        </RouterProvider>,
      );
      expect(container.querySelector('nav[aria-label="主要導覽"]')).toBeTruthy();
      expect(hrefs(container)).toContain('/about');
      // 沒有頁尾：聲明不在導覽殼層
      expect(container.querySelector('footer')).toBeNull();
    });
  }
});
