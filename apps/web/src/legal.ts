// 對外頁面必須出現的聲明與來源標註。頁尾與各畫面一律從這裡取，不在別處手寫。

import {DATASET_V4_DISPLAY_NAME, LICENSES} from '@ziwei/contracts';

/** 健康聲明：全 repo 唯一的一份在 @ziwei/contracts，這裡只轉出，不另寫字串。 */
export {HEALTH_DISCLAIMER} from '@ziwei/contracts';

const CC_BY = LICENSES['CC-BY-4.0']!;

/** 紫微斗數開源解讀數據集 v4.0：CC BY 4.0，對外頁面必須有來源標註。 */
export const DATASET_ATTRIBUTION = {
  name: DATASET_V4_DISPLAY_NAME,
  author: '王多魚AI',
  url: 'https://github.com/Renhuai123/ziwei-doushu',
  license: CC_BY.label,
  licenseUrl: CC_BY.url,
} as const;

/** 排盤引擎改寫自上游的 MIT 程式碼；授權全文在 repo 的 packages/engine/LICENSES/。 */
export const ENGINE_ATTRIBUTIONS = [
  {name: 'Renhuai123/ziwei-doushu', url: 'https://github.com/Renhuai123/ziwei-doushu', license: 'MIT', copyright: 'Copyright (c) 2026 紫微研究'},
  {name: 'iztro', url: 'https://github.com/SylarLong/iztro', license: 'MIT', copyright: 'Copyright (c) 2023 All Contributors'},
  {name: 'lunar-javascript', url: 'https://github.com/6tail/lunar-javascript', license: 'MIT', copyright: 'Copyright (c) 2018 6tail'},
] as const;

/** 倪海廈《天紀》內容：禁止商用。唯一的一份在 @ziwei/contracts（出處卡與頁尾共用）。 */
export {NI_CONTENT_NOTICE} from '@ziwei/contracts';

export const GENERAL_DISCLAIMER = '本站內容為傳統命理的文本演繹，僅供學習與文化交流，不構成醫療、婚姻、投資等任何建議。';
