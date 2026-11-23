// 星曜亮度的顯示來源：全站只有這一個決定點。
//
// DTO 帶兩套亮度（packages/contracts/src/chart.ts 的 chartStarSchema）：
//   - brightnessUpstream：引擎的上游表（《斗數全書》派 7 級）
//   - brightnessV4：v4 資料集反推的表（目前只有十四主星有；顯示時必須標註 CC BY 4.0 來源）
// contracts 的註解寫明「畫面預設顯示上游那一套，要改顯示 v4 是使用者最後審查時才決定的事」。
// 所以這裡只有常數、沒有 UI 開關：使用者還沒決定，做成開關就是一個沒人該去按的假旋鈕。
// 要切換時改這個常數，並在命盤頁補上 v4 的來源標註。
import {ALL_BRIGHTNESSES} from '@ziwei/domain';
import type {ChartStarDto} from '@ziwei/contracts';
import {brightnessName} from './labels';

export type BrightnessSource = 'upstream' | 'v4';

export const BRIGHTNESS_SOURCE: BrightnessSource = 'upstream';

const ANY_BRIGHTNESS_NAME = new Map<string, string>(ALL_BRIGHTNESSES.map((b) => [b.id, b.name]));

/**
 * 某顆星要顯示的亮度字（「廟」「陷」…）；null＝這一套表對這顆星在這一格沒有亮度，畫面上不顯示任何字。
 * v4 的 "unobserved"（讀本沒出現過）與 "unmarked"（出現過但不標）也回 null，但原因不同，日後要分開顯示時看 star.brightnessV4。
 */
export function displayedBrightness(star: ChartStarDto, source: BrightnessSource = BRIGHTNESS_SOURCE): string | null {
  if (source === 'upstream') return star.brightnessUpstream === null ? null : brightnessName(star.brightnessUpstream);
  const v4 = star.brightnessV4;
  if (v4 === null || v4.level === 'unmarked' || v4.level === 'unobserved') return null;
  return ANY_BRIGHTNESS_NAME.get(v4.level) ?? null;
}
