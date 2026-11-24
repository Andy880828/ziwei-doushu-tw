// 每一段固定的兩個追問（唯一決定點）。Record 以段落 id 為鍵：新增段落時漏寫會是型別錯誤。
// 文字是使用者的下一句話，原樣送進對話（chat.send）；健康段只問體質與作息，不問診斷或就醫（見 AGENTS.md「健康內容」）。
import type {OverviewSectionId} from '@ziwei/contracts';

export const SECTION_FOLLOW_UPS: Record<OverviewSectionId, readonly [string, string]> = {
  overview: ['這張盤整體的格局重點是什麼？', '這張盤最需要留意的地方是什麼？'],
  personality: ['我的性格有哪些優點與盲點？', '別人眼中的我和真實的我差在哪裡？'],
  career: ['我適合走什麼樣的事業方向？', '事業上要留意哪些時機？'],
  wealth: ['我的財運屬於哪一種類型？', '什麼樣的理財方式比較適合我？'],
  love: ['我適合什麼樣的對象？', '感情上容易卡在哪裡？'],
  health: ['我的體質有哪些傾向要留意？', '日常作息可以怎麼調整？'],
  year: ['今年整體的運勢怎麼走？', '今年要把力氣放在哪個領域？'],
};
