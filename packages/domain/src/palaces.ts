// 十二宮宮名（順序為命宮起逆排的慣用順序）。
// name 為「預設繁體名」；台灣慣用語屬於具名設定，住在 profiles.ts 的 PALACE_NAMES，不改這裡。

export const PALACES = [
  { id: "ming", name: "命宮", upstream: "命宫" },
  { id: "xiongdi", name: "兄弟", upstream: "兄弟" },
  { id: "fuqi", name: "夫妻", upstream: "夫妻" },
  { id: "zinv", name: "子女", upstream: "子女" },
  { id: "caibo", name: "財帛", upstream: "财帛" },
  { id: "jie", name: "疾厄", upstream: "疾厄" },
  { id: "qianyi", name: "遷移", upstream: "迁移" },
  { id: "puyi", name: "僕役", upstream: "仆役" },
  { id: "guanlu", name: "官祿", upstream: "官禄" },
  { id: "tianzhai", name: "田宅", upstream: "田宅" },
  { id: "fude", name: "福德", upstream: "福德" },
  { id: "fumu", name: "父母", upstream: "父母" },
] as const;

export type Palace = (typeof PALACES)[number];
export type PalaceId = Palace["id"];

/**
 * 解讀主題（v4 資料集一盤 13 篇的維度）。id 就是資料集 MANIFEST 的 topics（也是入庫的欄名）。
 * name 是資料集自己用的主題稱呼（v4 內文「三方四正煞星累计 N 颗，…命格总览进展…」那一行的 13 種寫法）轉繁體。
 * palace 是該主題的主要宮位：P2-3a 歸納與 P2-3b 全量渲染驗證（三方四正行以此宮為本宮）實測，
 * overview 與 personality 都看命宮。
 */
export const TOPICS = [
  { id: "overview", name: "命格總覽", palace: "ming" },
  { id: "personality", name: "性格特質", palace: "ming" },
  { id: "love", name: "感情婚姻", palace: "fuqi" },
  { id: "career", name: "事業職業", palace: "guanlu" },
  { id: "wealth", name: "財富運勢", palace: "caibo" },
  { id: "health", name: "健康狀況", palace: "jie" },
  { id: "family", name: "兄弟合夥", palace: "xiongdi" },
  { id: "children", name: "子女緣分", palace: "zinv" },
  { id: "move", name: "遷移外出", palace: "qianyi" },
  { id: "friends", name: "人際貴人", palace: "puyi" },
  { id: "home", name: "田宅不動產", palace: "tianzhai" },
  { id: "spirit", name: "精神福德", palace: "fude" },
  { id: "parents", name: "父母長輩", palace: "fumu" },
] as const satisfies readonly { id: string; name: string; palace: PalaceId }[];

export type Topic = (typeof TOPICS)[number];
export type TopicId = Topic["id"];
