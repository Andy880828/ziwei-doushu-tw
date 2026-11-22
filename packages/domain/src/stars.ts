// 星曜：識別碼、分類、繁體名、上游名。全 repo 唯一決定點。
// 分類沿用上游實際輸出的四類（見 baseline/upstream-inventory.json「星曜:*」）：
//   major 十四主星／lucky 吉輔雜曜／minor 其餘雜曜／sha 煞與凶曜。
// 注意：lucky 與 sha 是上游的分類，不是自行判斷吉凶；分類有疑義處以上游為準。

export const STAR_CATEGORIES = ["major", "lucky", "minor", "sha"] as const;
export type StarCategory = (typeof STAR_CATEGORIES)[number];

interface StarDef {
  category: StarCategory;
  /** 預設繁體名 */
  name: string;
  /** 上游輸出的原字串（簡體），用來對照差分 */
  upstream: string;
}

/** 以 Record 為唯一來源：識別碼型別由 key 推導，重複 key 會是編譯錯誤。 */
export const STARS = {
  // 主星（14）
  ziwei: { category: "major", name: "紫微", upstream: "紫微" },
  tianji: { category: "major", name: "天機", upstream: "天机" },
  taiyang: { category: "major", name: "太陽", upstream: "太阳" },
  wuqu: { category: "major", name: "武曲", upstream: "武曲" },
  tiantong: { category: "major", name: "天同", upstream: "天同" },
  lianzhen: { category: "major", name: "廉貞", upstream: "廉贞" },
  tianfu: { category: "major", name: "天府", upstream: "天府" },
  taiyin: { category: "major", name: "太陰", upstream: "太阴" },
  tanlang: { category: "major", name: "貪狼", upstream: "贪狼" },
  jumen: { category: "major", name: "巨門", upstream: "巨门" },
  tianxiang: { category: "major", name: "天相", upstream: "天相" },
  tianliang: { category: "major", name: "天梁", upstream: "天梁" },
  qisha: { category: "major", name: "七殺", upstream: "七杀" },
  pojun: { category: "major", name: "破軍", upstream: "破军" },
  // lucky（28）
  zuofu: { category: "lucky", name: "左輔", upstream: "左辅" },
  youbi: { category: "lucky", name: "右弼", upstream: "右弼" },
  wenchang: { category: "lucky", name: "文昌", upstream: "文昌" },
  wenqu: { category: "lucky", name: "文曲", upstream: "文曲" },
  tiankui: { category: "lucky", name: "天魁", upstream: "天魁" },
  tianyue: { category: "lucky", name: "天鉞", upstream: "天钺" },
  lucun: { category: "lucky", name: "祿存", upstream: "禄存" },
  tianma: { category: "lucky", name: "天馬", upstream: "天马" },
  santai: { category: "lucky", name: "三台", upstream: "三台" },
  bazuo: { category: "lucky", name: "八座", upstream: "八座" },
  fengge: { category: "lucky", name: "鳳閣", upstream: "凤阁" },
  huagai: { category: "lucky", name: "華蓋", upstream: "华盖" },
  taifu: { category: "lucky", name: "台輔", upstream: "台辅" },
  tianxi: { category: "lucky", name: "天喜", upstream: "天喜" },
  tianguan: { category: "lucky", name: "天官", upstream: "天官" },
  tianshou: { category: "lucky", name: "天壽", upstream: "天寿" },
  tianwu: { category: "lucky", name: "天巫", upstream: "天巫" },
  tiande: { category: "lucky", name: "天德", upstream: "天德" },
  tiancai: { category: "lucky", name: "天才", upstream: "天才" },
  tianfuBless: { category: "lucky", name: "天福", upstream: "天福" },
  tiangui: { category: "lucky", name: "天貴", upstream: "天贵" },
  fenggao: { category: "lucky", name: "封誥", upstream: "封诰" },
  nianjie: { category: "lucky", name: "年解", upstream: "年解" },
  enguang: { category: "lucky", name: "恩光", upstream: "恩光" },
  yuede: { category: "lucky", name: "月德", upstream: "月德" },
  hongluan: { category: "lucky", name: "紅鸞", upstream: "红鸾" },
  jieshen: { category: "lucky", name: "解神", upstream: "解神" },
  longchi: { category: "lucky", name: "龍池", upstream: "龙池" },
  // minor（6）
  jiesha: { category: "minor", name: "劫煞", upstream: "劫煞" },
  xianchi: { category: "minor", name: "咸池", upstream: "咸池" },
  tianchu: { category: "minor", name: "天廚", upstream: "天厨" },
  tianyao: { category: "minor", name: "天姚", upstream: "天姚" },
  posui: { category: "minor", name: "破碎", upstream: "破碎" },
  longde: { category: "minor", name: "龍德", upstream: "龙德" },
  // sha（22）
  qingyang: { category: "sha", name: "擎羊", upstream: "擎羊" },
  tuoluo: { category: "sha", name: "陀羅", upstream: "陀罗" },
  huoxing: { category: "sha", name: "火星", upstream: "火星" },
  lingxing: { category: "sha", name: "鈴星", upstream: "铃星" },
  dikong: { category: "sha", name: "地空", upstream: "地空" },
  dijie: { category: "sha", name: "地劫", upstream: "地劫" },
  jiekong: { category: "sha", name: "截空", upstream: "截空" },
  fujie: { category: "sha", name: "副截", upstream: "副截" },
  xunkong: { category: "sha", name: "旬空", upstream: "旬空" },
  fuxun: { category: "sha", name: "副旬", upstream: "副旬" },
  dahao: { category: "sha", name: "大耗", upstream: "大耗" },
  tianshang: { category: "sha", name: "天傷", upstream: "天伤" },
  tianshi: { category: "sha", name: "天使", upstream: "天使" },
  tianxing: { category: "sha", name: "天刑", upstream: "天刑" },
  tianku: { category: "sha", name: "天哭", upstream: "天哭" },
  tianyueMonth: { category: "sha", name: "天月", upstream: "天月" },
  tiankong: { category: "sha", name: "天空", upstream: "天空" },
  tianxu: { category: "sha", name: "天虛", upstream: "天虚" },
  guchen: { category: "sha", name: "孤辰", upstream: "孤辰" },
  guasu: { category: "sha", name: "寡宿", upstream: "寡宿" },
  feilian: { category: "sha", name: "蜚廉", upstream: "蜚廉" },
  yinsha: { category: "sha", name: "陰煞", upstream: "阴煞" },
} as const satisfies Record<string, StarDef>;

export type StarId = keyof typeof STARS;

export interface Star extends StarDef {
  id: StarId;
}

export const STAR_IDS = Object.keys(STARS) as StarId[];

/** 全部星曜，依 STARS 宣告順序。 */
export const STAR_LIST: readonly Star[] = STAR_IDS.map((id) => ({ id, ...STARS[id] }));

const byUpstream: ReadonlyMap<string, Star> = new Map(STAR_LIST.map((s) => [s.upstream, s]));

/** 由上游星名反查；查不到回 undefined（不猜）。 */
export function starByUpstream(upstream: string): Star | undefined {
  return byUpstream.get(upstream);
}

/** 同上，但查不到就丟錯，給「上游值必定存在」的差分路徑用。 */
export function requireStarByUpstream(upstream: string): Star {
  const s = byUpstream.get(upstream);
  if (!s) throw new Error(`domain: 未知的上游星名 ${JSON.stringify(upstream)}`);
  return s;
}
