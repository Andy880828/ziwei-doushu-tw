// 事實名稱（條件鍵的原子）的字典：全部「可能出現」的事實名稱，排序後依序編號。
//
// 名稱格式（ARCHITECTURE「知識圖譜／條件鍵」）：
//   c.<欄位>.<值>                    全盤事實            c.ystem.jia  c.cur.guanlu  c.shamax.branch.yin
//   p.<宮>.<局部事實>                 絕對宮位事實        p.guanlu.star.tianxiang  p.guanlu.v4tone.qisha.dim
//   t.<主題>.<角色>.<局部事實>         主題相對事實        t.career.self.star.tuoluo  t.career.sf.n.sha7.ge2
//   g.<格局>                          格局命中            g.ziFuTongGong  g.huaLuRuMing.wuqu  g.q.dinggui.22
// 值一律是 @ziwei/domain 的 id；數字只出現在計數（eq<n>／ge<n>）與大限起歲。
//
// 「局部事實」是一個宮位自己的事實，同一份清單同時用在 p.<宮> 與 t.<主題>.<角色>（見 LOCALS）。
// 字典只依賴 domain 列舉、引擎的固定表（亮度、四化、主星排法）與 v4 亮度表，與任何一張盤無關：
// 同樣的程式碼永遠產生同樣的字典。名稱排序後的序號就是執行期的整數 id，所以加減事實會改動 id，
// test/facts.test.ts 釘住字典的摘要；摘要變了就要重新編譯圖譜（P2-3e）。
import {
  BRANCHES, GENDERS, MAIN_PATTERNS, PALACES, QUANSHU_GE, QUANSHU_TABLES, SIHUA, STAR_IDS, STARS, STEMS, TOPICS,
  WUXING_JU, YINYANG_GENDERS, type SihuaId, type StarId,
} from "@ziwei/domain";
import { brightnessOf, natalSihua, placeMajors } from "@ziwei/engine";
import { V4_LEVEL_TABLE, V4_TONE_TABLE } from "./v4-brightness.generated.ts";

// ── 角色 ──

/** 單宮角色與它相對主題宮位的宮序位移（宮序寅=0、依寅卯辰…遞增；三方四正＝本宮、+4、+8、對宮 +6，夾宮＝±1）。 */
export const SINGLE_ROLES = [
  { id: "self", offset: 0 },
  { id: "opp", offset: 6 },
  { id: "triA", offset: 4 },
  { id: "triB", offset: 8 },
  { id: "jiaL", offset: 11 },
  { id: "jiaR", offset: 1 },
] as const;
/** 多宮角色：sf＝三方四正（本宮、兩個三合、對宮）；ot＝三方四正扣掉本宮。 */
export const GROUP_ROLES = [
  { id: "sf", members: ["self", "triA", "triB", "opp"] },
  { id: "ot", members: ["triA", "triB", "opp"] },
] as const;
export type SingleRoleId = (typeof SINGLE_ROLES)[number]["id"];
export type GroupRoleId = (typeof GROUP_ROLES)[number]["id"];

// ── 計數用的星曜集合 ──

/**
 * v4 的「煞星」清單：v4 自己的〔词义〕寫「煞星：擎羊、陀罗、火星、铃星、地空、地劫、天空」（54 萬次出現）。
 * 注意 v4 的不同段落用不同口徑（P2-3b 由 v4 行全量驗證，見 pipelines/ontology/src/derive/verify-render.ts）：
 *   - 「三方四正煞星累计 N 颗」數的是 sha6（不含天空）：N＝sf 的 sha6 計數，N ≥ 4 才出現；
 *   - 「全盘杀星相对最集中」數的是 kill（V4_SHA 再加化忌的那顆星），列出的星也是這個集合。
 */
export const V4_SHA: readonly StarId[] = ["qingyang", "tuoluo", "huoxing", "lingxing", "dikong", "dijie", "tiankong"];

/** 計數集合。sha6、kill、kong4 是 v4 實際用到的口徑（見 V4_SHA）；sha4、sha7、ji8 是 P2-3a 歸納用的候選，保留給 P2-3d 選用。 */
export const COUNT_SETS = [
  { id: "sha4", stars: ["qingyang", "tuoluo", "huoxing", "lingxing"], withJi: false },
  { id: "sha6", stars: ["qingyang", "tuoluo", "huoxing", "lingxing", "dikong", "dijie"], withJi: false },
  { id: "sha7", stars: V4_SHA, withJi: false },
  { id: "kill", stars: V4_SHA, withJi: true },
  { id: "ji8", stars: ["zuofu", "youbi", "wenchang", "wenqu", "tiankui", "tianyue", "lucun", "tianma"], withJi: false },
  // P2-3d2c：v4「天马落空」的空亡星（「{天马}与{地空、旬空}同宫」列的就是這四顆裡同宮的那幾顆）
  { id: "kong4", stars: ["dikong", "dijie", "xunkong", "jiekong"], withJi: false },
] as const satisfies readonly { id: string; stars: readonly StarId[]; withJi: boolean }[];
/** 四化計數：hua＝任一化，hua_<化>＝某一化。 */
export const HUA_COUNT_SETS = ["hua", ...SIHUA.map((h) => `hua_${h.id}` as const)] as const;
export type CountSetId = (typeof COUNT_SETS)[number]["id"] | (typeof HUA_COUNT_SETS)[number];
/** 每個計數集合的上限（eq0…eqMax、ge1…geMax）。kill 多一顆化忌星；四化每種只有一顆星。 */
export const COUNT_MAX: Readonly<Record<CountSetId, number>> = {
  ...Object.fromEntries(COUNT_SETS.map((s) => [s.id, s.stars.length + (s.withJi ? 1 : 0)])),
  hua: SIHUA.length,
  ...Object.fromEntries(SIHUA.map((h) => [`hua_${h.id}`, 1])),
} as Record<CountSetId, number>;
export const COUNT_SET_IDS: readonly CountSetId[] = [...COUNT_SETS.map((s) => s.id), ...HUA_COUNT_SETS];

// ── 由引擎固定表列舉「可能出現」的值 ──

const BRANCH_COUNT = BRANCHES.length;

/** 會有生年四化的 (星, 化)：十個年干的四化表聯集。 */
export const SIHUA_PAIRS: readonly (readonly [StarId, SihuaId])[] = (() => {
  const seen = new Map<string, readonly [StarId, SihuaId]>();
  for (let stem = 0; stem < STEMS.length; stem++) {
    for (const [s, h] of Object.entries(natalSihua(stem)) as [StarId, SihuaId][]) seen.set(`${s}.${h}`, [s, h]);
  }
  return [...seen.values()];
})();

/** 主星組合的名稱：主星依引擎的排列順序（紫微系先、天府系後）以「+」相連；空宮沒有組合名稱。 */
export const comboName = (majors: readonly StarId[]): string => majors.join("+");

/** 一宮可能出現的主星組合：五個局數 × 農曆日 1–30 涵蓋紫微的全部 12 個位置。 */
export const MAJOR_COMBOS: readonly string[] = (() => {
  const set = new Set<string>();
  for (const ju of WUXING_JU) for (let day = 1; day <= 30; day++) {
    const m = placeMajors({ wuxingJu: ju }, day);
    for (const p of m.palaces) if (!p.isEmpty) set.add(comboName(p.majors));
  }
  return [...set].sort();
})();

export const MAJOR_IDS: readonly StarId[] = STAR_IDS.filter((s) => STARS[s].category === "major");

/** 某星在某地支（子=0）的局部事實：星本身、上游 7 級與粗分、v4 粗分與 7 級。 */
export function starAtBranchLocals(s: StarId, b: number): string[] {
  const out = [`star.${s}`];
  const up = brightnessOf(s, b);
  if (up) out.push(`bright.${s}.${up.id}`, `tone.${s}.${up.tone}`);
  const vt = V4_TONE_TABLE[s]?.[b];
  if (vt) out.push(`v4tone.${s}.${vt}`);
  const vl = V4_LEVEL_TABLE[s]?.[b];
  if (vl && vl !== "unmarked") out.push(`v4bright.${s}.${vl}`);
  return out;
}

export const huaLocals = (s: StarId, h: SihuaId): string[] => [`hua.${h}`, `hua.${s}.${h}`];

export const countLocals = (set: CountSetId, n: number): string[] => {
  const out = [`n.${set}.eq${n}`];
  for (let k = 1; k <= n; k++) out.push(`n.${set}.ge${k}`);
  return out;
};

/** 不進多宮角色（sf、ot）的局部事實前綴：它們描述「這一宮」的結構，多宮合併沒有意義。計數另外加總，也不直接併。 */
const SINGLE_ONLY_PREFIXES = ["combo.", "borrow.", "eff.", "effcombo.", "branch.", "n."] as const;
export const isSingleOnlyLocal = (local: string): boolean => local === "empty" || SINGLE_ONLY_PREFIXES.some((p) => local.startsWith(p));

/**
 * 全部局部事實（排序）。
 * - star／bright／tone／v4tone／v4bright：星與亮度（見 starAtBranchLocals）
 * - hua.<化>、hua.<星>.<化>：生年四化；huamajor（P2-3d2c）：有帶生年四化的主星（v4「大限走到有本命四化的宫」只看主星）
 * - combo.<組合>、empty、borrow.<組合>（空宮借對宮）、eff.<星>／effcombo.<組合>（有效主星：本宮主星，空宮時借對宮）
 * - branch.<地支>、shen（身宮在此）
 * - cur（asOf 的目前大限在此）、shamax（全盤 kill 數最多的宮之一）
 * - n.<集合>.eq<n>／ge<n>：計數
 */
export const LOCALS: readonly string[] = (() => {
  const set = new Set<string>();
  for (const s of STAR_IDS) for (let b = 0; b < BRANCH_COUNT; b++) for (const l of starAtBranchLocals(s, b)) set.add(l);
  for (const [s, h] of SIHUA_PAIRS) for (const l of huaLocals(s, h)) set.add(l);
  for (const c of MAJOR_COMBOS) set.add(`combo.${c}`).add(`borrow.${c}`).add(`effcombo.${c}`);
  for (const s of MAJOR_IDS) set.add(`eff.${s}`);
  set.add("empty").add("shen").add("cur").add("shamax").add("huamajor");
  for (const b of BRANCHES) set.add(`branch.${b.id}`);
  for (const id of COUNT_SET_IDS) for (let n = 0; n <= COUNT_MAX[id]; n++) for (const l of countLocals(id, n)) set.add(l);
  return [...set].sort();
})();

/** 大限可能的起歲：局數 + 10 × 第幾限（0–11）。 */
const DECADAL_STARTS: readonly number[] = [...new Set(WUXING_JU.flatMap((j) => Array.from({ length: 12 }, (_, i) => j.num + 10 * i)))].sort((a, b) => a - b);

/** 含 {star} 的主格局（化祿入命、化忌入命、化忌入遷）命中時帶星：g.<id>.<星>。 */
const STAR_PATTERN_IDS: ReadonlySet<string> = new Set(MAIN_PATTERNS.filter((p) => p.name.includes("{star}")).map((p) => p.id));
export const isStarPattern = (id: string): boolean => STAR_PATTERN_IDS.has(id);

function chartNames(): string[] {
  const out: string[] = [];
  for (const g of GENDERS) out.push(`c.gender.${g.id}`);
  for (const y of YINYANG_GENDERS) out.push(`c.yy.${y.id}`);
  for (const j of WUXING_JU) out.push(`c.ju.${j.id}`);
  for (const s of STEMS) out.push(`c.ystem.${s.id}`);
  for (const b of BRANCHES) out.push(`c.ybranch.${b.id}`, `c.hour.${b.id}`, `c.ming.${b.id}`);
  for (const s of STAR_IDS) out.push(`c.mingzhu.${s}`, `c.shenzhu.${s}`);
  for (const [s, h] of SIHUA_PAIRS) out.push(`c.hua.${s}.${h}`);
  for (const p of PALACES) out.push(`c.cur.${p.id}`);
  out.push("c.cur.none");
  // 衍生事實（P2-3d2c，v4 選句行的自然條件；「某宮同時有 A 與 B」寫成 DNF 要 12–24 項，歸納器的貪婪法找不到）：
  //   c.cur.empty／c.cur.major：目前大限宮是空宮／有主星（〔倪师断法·应期〕「走【X宫】：空宫」與列主星的兩種行）
  //   c.huabranch.<化>.<地支>：生年某化的星所在地支（〔疾厄真法〕「生年化忌（X）坐丑宫」）
  //   c.luma：有一宮同時有天馬與祿（祿存或生年化祿）（〔倪师断法·格局〕【禄马交驰】）
  //   c.makong：天馬與空亡星（kong4：地空地劫旬空截空）同宮（「天马落空」）
  out.push("c.cur.empty", "c.cur.major", "c.luma", "c.makong");
  for (const h of SIHUA) for (const b of BRANCHES) out.push(`c.huabranch.${h.id}.${b.id}`);
  for (const a of DECADAL_STARTS) out.push(`c.cur.start.${a}`);
  for (let n = 0; n <= COUNT_MAX.kill; n++) out.push(`c.shamax.n.eq${n}`);
  for (let n = 1; n <= PALACES.length; n++) out.push(`c.shamax.top.eq${n}`);
  // 衍生事實（P2-3d1）：shamax 宮所在的地支。v4 的「杀星分散（寅、卯…宫各 1 处）」「杀星分散在 **寅宫**…」以地支列出
  // kill 數最多（並列）的宮；只有宮名的 p.<宮>.shamax 要對每種宮位排列各寫一項，有地支事實就是單一合取。
  for (const b of BRANCHES) out.push(`c.shamax.branch.${b.id}`);
  // 衍生事實（P2-3d2c）：並列最多的宮依地支「寅卯辰…丑」排，第 1、第 2 個的地支。v4 的〔疾厄真法〕「全盘杀星相对最集中在 X 宫」
  // 並列時只列前兩個，次序就是這個（1990–1991 實測 6,136 份並列讀本全部相符，其餘 138 份是「杀星分散」不列宫）。
  for (const b of BRANCHES) out.push(`c.shamax.first.${b.id}`, `c.shamax.second.${b.id}`);
  for (const p of MAIN_PATTERNS) {
    if (STAR_PATTERN_IDS.has(p.id)) for (const [s] of SIHUA_PAIRS) out.push(`g.${p.id}.${s}`);
    else out.push(`g.${p.id}`);
  }
  for (const t of QUANSHU_TABLES) for (const g of QUANSHU_GE[t.id]) out.push(`g.q.${t.id}.${g.no}`);
  for (const p of PALACES) for (const l of LOCALS) out.push(`p.${p.id}.${l}`);
  for (const t of TOPICS) {
    for (const r of SINGLE_ROLES) for (const l of LOCALS) out.push(`t.${t.id}.${r.id}.${l}`);
    for (const r of GROUP_ROLES) for (const l of LOCALS) {
      // 多宮角色：結構類不收；計數收（值是成員宮的加總）
      if (!isSingleOnlyLocal(l) || l.startsWith("n.")) out.push(`t.${t.id}.${r.id}.${l}`);
    }
  }
  return out;
}

/** 全部事實名稱，排序後的位置就是整數 id。 */
export const FACT_NAMES: readonly string[] = (() => {
  const names = [...new Set(chartNames())].sort();
  return names;
})();
export const FACT_COUNT = FACT_NAMES.length;

const ID_OF: ReadonlyMap<string, number> = new Map(FACT_NAMES.map((n, i) => [n, i]));

/** 事實名稱 → 整數 id；名稱不在字典裡就丟錯（字典是封閉的，不猜）。 */
export function factId(name: string): number {
  const id = ID_OF.get(name);
  if (id === undefined) throw new Error(`事實名稱不在字典裡：${name}`);
  return id;
}
/** 名稱不一定存在時用（例如組合規則前先查）；不存在回 undefined。 */
export const tryFactId = (name: string): number | undefined => ID_OF.get(name);
export function factName(id: number): string {
  const n = FACT_NAMES[id];
  if (n === undefined) throw new RangeError(`事實 id 超出範圍：${id}`);
  return n;
}

/** 可序列化的字典（給 P2-3e 的圖譜編譯檔）。 */
export interface FactDictionary {
  format: "ziwei-facts/1";
  names: readonly string[];
}
export const factDictionary = (): FactDictionary => ({ format: "ziwei-facts/1", names: FACT_NAMES });
