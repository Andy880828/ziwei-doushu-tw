// 星曜亮度：顯示文字與墨色。
//
// 顯示哪一套表由 @ziwei/contracts 的 DISPLAYED_BRIGHTNESS_TABLE 決定（全 repo 唯一一處，AI 讀盤也用它），
// 這裡只把 id 換成名稱與墨階。v4 有「閒」，不在引擎的七級裡，所以名稱從 ALL_BRIGHTNESSES 取。
//
// 墨分五色（P6-W5）：主星的墨色依亮度，對應表 INK_BY_LEVEL／INK_BY_TONE 是唯一決定點。
// 兩張表的鍵型別直接取自 contracts 的 v4BrightnessSchema，所以 domain 或 contracts 多一級、這裡漏一級，typecheck 就紅。
// 墨階的用途（主題 shuimoTheme.ts 的 ink1…ink5，對比守門 test/theme-contrast.test.ts）：
//   1 焦：亮星　2 濃：得利之星、輔煞星、宮名　3 重：平星、查不到亮度的主星　4 淡：暗星、借星、雜曜　5 清：只給格線，不給字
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

// ---- 墨分五色 ----

/** 墨階：對應 CSS 變數 --ziwei-ink-1（焦）…--ziwei-ink-5（清） */
export type InkStep = 1 | 2 | 3 | 4 | 5;

type V4Brightness = NonNullable<ChartStarDto['brightnessV4']>;
/** 有級別的亮度（v4 的 level 去掉「不標」「沒出現過」；上游七級是它的子集） */
export type InkLevel = Exclude<V4Brightness['level'], 'unmarked' | 'unobserved'>;
/** 有粗分的亮度（v4 的 tone 去掉「沒出現過」） */
export type InkTone = Exclude<V4Brightness['tone'], 'unobserved'>;

/**
 * 級別 → 墨階。廟旺最濃，得利次之，平居中，不、閒最淡。
 * 陷刻意與平同階（P7-W9b，A0 審計 O8）：整顆淡墨會跟「整宮淡化」「停用」同色，新手讀成這顆星不能用；
 * 落陷由星名旁的「陷」字標示，不靠墨色。這是七級裡唯一不照「越暗越淡」排的一級。
 */
export const INK_BY_LEVEL: Readonly<Record<InkLevel, InkStep>> = {
  miao: 1,
  wang: 1,
  de: 2,
  li: 2,
  ping: 3,
  bu: 4,
  xian: 3,
  xianIdle: 4,
};

/** v4 出現過但不標級別（level 是 unmarked）時，退回粗分 → 墨階 */
export const INK_BY_TONE: Readonly<Record<InkTone, InkStep>> = {
  bright: 1,
  normal: 3,
  dim: 4,
};

/**
 * 查不到亮度（v4 沒出現過、或表裡沒有這顆星）的主星：重墨，與「平」同階。
 * 查不到不等於暗：畫成淡墨會讓人讀成「這顆星落陷」。
 */
export const INK_UNKNOWN: InkStep = 3;

/** 輔煞星、雜曜、借星不依亮度（v4 只有十四主星有亮度），固定墨階 */
export const INK_BY_TIER = {aux: 2, misc: 4, borrowed: 4} as const satisfies Readonly<Record<string, InkStep>>;

/**
 * 暗色（墨底）時改用的墨階：只列與亮色不同的層級。
 * 墨底上的淺字比紙上的深字更「跳」（P6-W5 記下：暗色下輔星比落陷主星醒目），輔煞星在暗色降一階（濃 → 重）；
 * 主星依亮度的對應不分亮暗，亮度的層次不會因為換模式而改變。
 */
export const INK_DARK_BY_TIER: Readonly<Partial<Record<keyof typeof INK_BY_TIER, InkStep>>> = {aux: 3};

/** 主星依亮度取墨階（照 DISPLAYED_BRIGHTNESS_TABLE 讀同一套表，與畫面上的亮度字一致） */
export function majorInk(star: Pick<ChartStarDto, 'brightnessUpstream' | 'brightnessV4'>, source: BrightnessSource = DISPLAYED_BRIGHTNESS_TABLE): InkStep {
  if (source === 'upstream') return star.brightnessUpstream === null ? INK_UNKNOWN : INK_BY_LEVEL[star.brightnessUpstream];
  const v4 = star.brightnessV4;
  if (v4 === null) return INK_UNKNOWN;
  if (v4.level !== 'unmarked' && v4.level !== 'unobserved') return INK_BY_LEVEL[v4.level];
  return v4.tone === 'unobserved' ? INK_UNKNOWN : INK_BY_TONE[v4.tone];
}

/** 一顆星在盤上的墨階 */
export function starInk(star: ChartStarDto, tier: 'major' | 'aux' | 'misc', isBorrowed: boolean): InkStep {
  if (isBorrowed) return INK_BY_TIER.borrowed;
  if (tier === 'major') return majorInk(star);
  return INK_BY_TIER[tier];
}

/** 暗色時的墨階；與亮色相同就回 null（畫面上不加 data-ink-dark） */
export function starInkDark(tier: 'major' | 'aux' | 'misc', isBorrowed: boolean): InkStep | null {
  if (isBorrowed || tier === 'major') return null;
  return INK_DARK_BY_TIER[tier] ?? null;
}
