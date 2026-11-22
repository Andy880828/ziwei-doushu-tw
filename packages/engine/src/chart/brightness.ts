// 各星亮度：星 × 宮支 → 7 級（廟旺得利平不陷），以及上游的粗分（bright／normal／dim）。純函式。
// 規則出處：上游 lib/ziwei/school-tables.generated.ts 的 SB_QS（《斗數全書》派，上游預設口徑 currentBrightSchool='QS'），
// 取值方式見 school-data.ts schoolStarBrightness：表為「子起一」，數值 1=廟 2=旺 3=得 4=利 5=平 6=不 7=陷，0=留白（無亮度）。
// 下表每顆星一串 12 個數字，依宮支子、丑、寅 … 亥排列；0 表示該宮沒有亮度。表由開發期腳本從上游表導出，
// 星名對應用 domain 的 upstream 名（上游 SCHOOL_STAR_ID_TO_NAME，另加 SCHOOL_NAME_ALIAS：副截共用截空的列、旬空共用副旬的列）。
// 不在表內的星（台輔、天巫、封誥、月德、天廚、天月、劫煞、龍德、蜚廉、陰煞）沒有亮度，與上游一致。
//
// 上游怪癖（照抄、不修）：
//   - 粗分 mapBrightness：廟旺 → bright；陷不閒 → dim；其餘（得利平地）→ normal。7 級表只出現其中的七級，閒與地不會出現。
//   - 魁鉞被辛年修正搬動後，上游按「新宮的地支」重算亮度（relocateStar）；截空副截陰干對調後同樣按新宮重算。
//     這兩者的結果等於「按最終落宮查表」，所以這裡一律用最終宮支查，不需要特例。
//   - 劫煞、龍德是上游另外補上的，不查亮度表（即使表有龍德的列也不會用到）。
import { BRIGHTNESSES, type Brightness, type BrightnessId, type BrightnessToneId, type StarId } from "@ziwei/domain";

const ROWS: Partial<Record<StarId, string>> = {
  ziwei: "512232112232",
  tianji: "173245173245",
  taiyang: "762122233567",
  wuqu: "213415213415",
  tiantong: "264551762551",
  lianzhen: "541547541547",
  tianfu: "111313213213",
  taiyin: "112777664221",
  tanlang: "215417215417",
  jumen: "261172261172",
  tianxiang: "111733131733",
  tianliang: "121113127317",
  qisha: "211215211215",
  pojun: "123725123725",
  zuofu: "211715215716",
  youbi: "112715216715",
  wenchang: "317431743174",
  wenqu: "315231723172",
  tiankui: "220100100002",
  tianyue: "002002021100",
  lucun: "101101101101",
  tianma: "002005002005",
  santai: "515715212125",
  bazuo: "711521251151",
  fengge: "151271576112",
  huagai: "070010070050",
  tianxi: "271271172172",
  tianguan: "005222110552",
  tianshou: "512715522512",
  tiande: "115512215615",
  tiancai: "251271251271",
  tianfuBless: "502502501101",
  tiangui: "125225127125",
  nianjie: "131112134213",
  enguang: "515115125716",
  hongluan: "172112271271",
  jieshen: "151112156215",
  longchi: "255117615172",
  xianchi: "700500700500",
  tianyao: "752175527117",
  posui: "070007000500",
  qingyang: "710710710710",
  tuoluo: "017017017017",
  huoxing: "731473147314",
  lingxing: "731473147314",
  dikong: "577571151177",
  dijie: "775576151557",
  jiekong: "767571111100",
  fujie: "767571111100",
  xunkong: "757571171175",
  fuxun: "757571171175",
  dahao: "257657257657",
  tianshang: "755755775552",
  tianshi: "775575555772",
  tianxing: "571157577117",
  tianku: "515156751655",
  tiankong: "757511172275",
  tianxu: "712172571275",
  guchen: "005007005007",
  guasu: "050070060070",
};
/** 上游補上、不查亮度表的星（雖然表內可能有同名的列） */
const NO_BRIGHTNESS: ReadonlySet<StarId> = new Set<StarId>(["jiesha", "longde"]);

/** 7 級 → 上游粗分，由 domain 的 BRIGHTNESSES[].tone 推導（單一決定點）。 */
export const BRIGHTNESS_TONE_OF: Readonly<Record<BrightnessId, BrightnessToneId>> = Object.fromEntries(
  BRIGHTNESSES.map((b) => [b.id, b.tone]),
) as Record<BrightnessId, BrightnessToneId>;

/** 某星在某宮支（子=0）的亮度；沒有亮度回 undefined（不是 0、不是「平」）。 */
export function brightnessOf(star: StarId, branchIdx: number): Brightness | undefined {
  if (!Number.isInteger(branchIdx) || branchIdx < 0 || branchIdx > 11) throw new RangeError(`宮支必須是 0–11 的整數：${branchIdx}`);
  if (NO_BRIGHTNESS.has(star)) return undefined;
  const row = ROWS[star];
  if (row === undefined) return undefined;
  const n = Number(row[branchIdx]);
  return n === 0 ? undefined : BRIGHTNESSES[n - 1];
}

/** 供差分與顯示用：上游的 brightness（粗分）與 brightnessRaw（原字元）；沒有亮度時兩個欄位都不出現。 */
export function brightnessUpstream(star: StarId, branchIdx: number): { brightness?: string; brightnessRaw?: string } {
  const b = brightnessOf(star, branchIdx);
  if (!b) return {};
  return { brightness: BRIGHTNESS_TONE_OF[b.id], brightnessRaw: b.upstream };
}

/** 有亮度表的星（供測試）。 */
export const BRIGHTNESS_STAR_IDS: readonly StarId[] = (Object.keys(ROWS) as StarId[]).filter((id) => !NO_BRIGHTNESS.has(id));
