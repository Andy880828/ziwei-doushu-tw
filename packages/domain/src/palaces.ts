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
