// 對話空狀態的起手問題（P7-W9a）。類別與題目只住在這裡：ChatPanel 照這份清單畫，測試照這份清單驗。
//
// 題目的條件（改題目前先對一次）：
//   - AI 要能用工具回答：read_chart（本命盤）、read_year（流年）、set_time_layer（大限）、lookup_readings（主題斷語，
//     主題見 @ziwei/domain 的 TOPICS）。讀本答不了的不要問，例如「哪一天適合簽約」這種具體日期的吉凶。
//   - 健康類只問體質傾向與平常該留意的方向，不可引導到診斷、用藥或就醫（AGENTS.md「健康內容」）；test/starters.test.ts 會擋。
//   - 白話、用「我」發問，一題一件事。
//
// 類別用 STARTER_CATEGORY_IDS 當鍵的 Record：少寫一類或多一類都是型別錯誤；每類 3–4 題也由型別擋。

/** 類別的順序就是畫面上的順序 */
export const STARTER_CATEGORY_IDS = ['year', 'love', 'wealth', 'career', 'decade', 'health-people'] as const;
export type StarterCategoryId = (typeof STARTER_CATEGORY_IDS)[number];

type Questions = readonly [string, string, string] | readonly [string, string, string, string];

interface StarterCategory {
  label: string;
  questions: Questions;
}

const STARTERS: Readonly<Record<StarterCategoryId, StarterCategory>> = {
  year: {
    label: '今年運勢',
    questions: ['今年整體運勢怎麼樣？', '今年哪方面比較順、哪方面要多留意？', '今年的流年命宮落在哪裡？代表什麼？'],
  },
  love: {
    label: '感情',
    questions: ['我的感情和婚姻大致是什麼樣子？', '我適合什麼樣的另一半？', '我在感情裡容易遇到什麼課題？', '今年感情上要注意什麼？'],
  },
  wealth: {
    label: '財運',
    questions: ['我的財運整體怎麼樣？', '我比較適合穩定累積，還是有偏財運？', '我在用錢上要注意什麼？'],
  },
  career: {
    label: '事業',
    questions: ['我適合什麼樣的工作？', '我比較適合上班，還是自己創業？', '我在職場上的優勢和弱點是什麼？', '今年工作上要注意什麼？'],
  },
  decade: {
    label: '大運',
    questions: ['我現在走的是哪一個大限？這十年的重點是什麼？', '這個大限的四化落在哪裡，影響哪些方面？', '我的大限從幾歲開始，每十年各落在哪一宮？'],
  },
  'health-people': {
    label: '健康與人際',
    questions: ['我的體質傾向是什麼？平常該留意哪些方向？', '我容易在哪些地方累積壓力？', '我的人緣和貴人運怎麼樣？', '我跟兄弟姊妹、合夥人相處要注意什麼？'],
  },
};

/** 依畫面順序排好的類別（ChatPanel 用這個） */
export const STARTER_CATEGORIES: readonly ({id: StarterCategoryId} & StarterCategory)[] = STARTER_CATEGORY_IDS.map((id) => ({id, ...STARTERS[id]}));
