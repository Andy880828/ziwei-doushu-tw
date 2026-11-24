import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import {Theme} from '@astryxdesign/core/theme';
import {LinkProvider} from '@astryxdesign/core/Link';
import {InternationalizationProvider} from '@astryxdesign/core/i18n';
// Astryx 元件內建文字（「選填」「清除」等）用它自帶的台灣正體中文目錄
import zhTW from '@astryxdesign/core/locales/zh-TW.generated.js';
// 繁體中文字型：Noto Sans TC（SIL Open Font License 1.1，可用於網站），自架、依 unicode-range 分片載入
import '@fontsource-variable/noto-sans-tc/wght.css';
// 楷體：霞鶩文楷 TC（SIL OFL 1.1），只載 400 與 700，依 unicode-range 分片
import '@fontsource/lxgw-wenkai-tc/400.css';
import '@fontsource/lxgw-wenkai-tc/700.css';
import {themes, defaultThemeSlug} from './astryx-themes';
import './index.css';
import {RouterLink, RouterProvider} from './router';
import {useColorMode} from './color-mode';
import {App} from './App';
import {ChartSessionProvider} from './chart-session';
import {AuthProvider} from './account/auth';

function Root() {
  const colorMode = useColorMode();
  return (
    <Theme theme={themes[defaultThemeSlug]} mode={colorMode.mode}>
      <InternationalizationProvider locale="zh-TW" messages={{'zh-TW': zhTW}}>
        <LinkProvider component={RouterLink}>
          <AuthProvider>
            <ChartSessionProvider>
              <App colorMode={colorMode} />
            </ChartSessionProvider>
          </AuthProvider>
        </LinkProvider>
      </InternationalizationProvider>
    </Theme>
  );
}

const el = document.getElementById('root');
if (!el) throw new Error('index.html 缺少 #root，React 無法掛載');
createRoot(el).render(
  <StrictMode>
    <RouterProvider>
      <Root />
    </RouterProvider>
  </StrictMode>,
);
