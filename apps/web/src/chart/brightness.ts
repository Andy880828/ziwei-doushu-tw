// 星曜亮度的顯示文字。顯示哪一套表由 @ziwei/contracts 的 DISPLAYED_BRIGHTNESS_TABLE 決定（全 repo 唯一一處，AI 讀盤也用它），
// 這裡只把 id 換成名稱。v4 有「閒」，不在引擎的七級裡，所以名稱從 ALL_BRIGHTNESSES 取。
import {ALL_BRIGHTNESSES} from '@ziwei/domain';
import {DISPLAYED_BRIGHTNESS_TABLE, displayedBrightnessId, type ChartStarDto} from '@ziwei/contracts';

export type BrightnessSource = typeof DISPLAYED_BRIGHTNESS_TABLE;

/** 圖例上說明亮度出自哪一套表（跟著常數走，不在畫面上另寫） */
const LEGEND: Readonly<Record<BrightnessSource, string>> = {
  v4: '依 v4 資料集的亮度表（CC BY 4.0），只有十四主星標亮度',
  upstream: '依上游亮度表',
};
export const BRIGHTNESS_LEGEND: string = LEGEND[DISPLAYED_BRIGHTNESS_TABLE];

const ANY_BRIGHTNESS_NAME = new Map<string, string>(ALL_BRIGHTNESSES.map((b) => [b.id, b.name]));

/** 某顆星要顯示的亮度字（「廟」「陷」…）；null＝這一套表對這顆星在這一格沒有亮度，畫面上不顯示任何字。 */
export function displayedBrightness(star: ChartStarDto, source: BrightnessSource = DISPLAYED_BRIGHTNESS_TABLE): string | null {
  const id = displayedBrightnessId(star, source);
  return id === null ? null : (ANY_BRIGHTNESS_NAME.get(id) ?? null);
}
