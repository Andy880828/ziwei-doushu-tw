// P2-4 外部來源與授權的唯一決定點。匯入時每一列的 license、nc 都從這裡取，不在別處手寫。
//
// 授權判定理由（細節見 P2-4 報告）：
//   - tianji：上游 docs/tianji-ziwei/LICENSE.md 宣告 CC BY-NC-SA 4.0，並註明著作權屬倪海廈先生及其權利繼承人、
//     「收到权利方异议将立即下架」。AGENTS.md：倪師原話禁止商用 → 整層 NC。
//   - cornell：research/nishi-video-reading 的 LICENSE 是 MIT（程式碼），README 第十一節寫明「文档 CC BY 4.0」。
//     筆記是對倪師影片的整理、內嵌倪師原話，AGENTS.md：內嵌倪師引文 → NC。授權寫成兩者並列。
//   - classics-pd：經維基文庫原文比對確認的古籍原文 → 公有領域（SPDX 沒有公有領域的識別碼，用 LicenseRef）。
//   - classics-mit：上游 lib/classics 自稱「核心精选」，比對不到原文的段落是上游的改寫或白話 → 上游著作，MIT，
//     不可標成古籍。
export const SOURCE_DEFS = {
  tianji: {
    title: "倪海廈《天紀·紫微斗數》原話（上游 docs/tianji-ziwei）",
    upstreamPath: "docs/tianji-ziwei",
    license: "CC-BY-NC-SA-4.0",
    commercial: false,
    isNc: true,
    attribution: "倪海廈《天紀》課程原話；整理：ziwei-doushu（docs/tianji-ziwei，CC BY-NC-SA 4.0）。著作權屬倪海廈先生及其權利繼承人，權利方異議即下架。",
  },
  cornell: {
    title: "倪海廈天紀紫微斗數 17 集康奈爾筆記（上游 research/nishi-video-reading）",
    upstreamPath: "research/nishi-video-reading/康奈尔笔记",
    license: "CC-BY-4.0 AND LicenseRef-NiHaixia-Quotes",
    commercial: false,
    isNc: true,
    attribution: "康奈爾筆記：Ouranic（ziwei-doushu research/nishi-video-reading，文件 CC BY 4.0）；內嵌倪海廈《天紀》原話（LicenseRef-NiHaixia-Quotes：著作權屬權利人，未授權商用）。",
  },
  "classics-pd": {
    title: "古籍原文（經維基文庫《紫微斗數全書》卷一至卷三、續道藏《紫微斗數》比對確認）",
    upstreamPath: "lib/classics/data",
    license: "LicenseRef-PublicDomain",
    commercial: true,
    isNc: false,
    attribution: "古籍原文，公有領域；比對底本：維基文庫（revid 見 kg.classics_checks）。",
  },
  "classics-mit": {
    title: "上游 lib/classics 的改寫或白話（比對不到古籍原文）",
    upstreamPath: "lib/classics/data",
    license: "MIT",
    commercial: true,
    isNc: false,
    attribution: "ziwei-doushu lib/classics（MIT，Copyright (c) 2026 紫微研究）。上游自稱「核心精选」，非古籍原文。",
  },
} as const satisfies Record<string, { title: string; upstreamPath: string; license: string; commercial: boolean; isNc: boolean; attribution: string }>;

export type SourceId = keyof typeof SOURCE_DEFS;
export const SOURCE_IDS = Object.keys(SOURCE_DEFS) as SourceId[];

/** LicenseRef 的定義，寫進 kg.ext_sources 的 COMMENT 與報告。 */
export const LICENSE_REFS = {
  "LicenseRef-NiHaixia-Quotes": "倪海廈先生的口述原話。著作權屬倪海廈先生及其權利繼承人；上游以 CC BY-NC-SA 4.0 整理發布，未取得商用授權，禁止商用。",
  "LicenseRef-PublicDomain": "公有領域（古籍原文，作者亡故逾數百年）。",
} as const;

/** 一個匯入單元（寫進 kg.source_units 的一列）。 */
export interface SourceUnit {
  sourceId: SourceId;
  /** 來源內穩定的鍵，例 tianji:0001、cornell:P07:s01:r03、classics:qs-1-1 */
  key: string;
  /** 單元種類（各來源自己的版面角色） */
  kind: string;
  /** 原文（上游的字，不改；script 欄記它是簡體、繁體或混雜） */
  text: string;
  /** 上游檔案路徑（相對上游根目錄） */
  path: string;
  /** 1 起算的行號（檔案內）；jsonl 是第幾行 */
  line: number;
  /** 條目內的出處：講次、時間點、bvid／part、章節… */
  locator: Record<string, unknown>;
}
