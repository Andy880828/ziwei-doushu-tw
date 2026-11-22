# 架構

> 系統**怎麼實作**。要做什麼看 PRD.md，做到哪看 PROGRESS.md。
> 開發時的硬性約束在 AGENTS.md——那是「不能做什麼」，本檔是「長什麼樣」。
>
> 本檔目前描述的是**已定案的設計**，還沒有對應的程式碼。標「未驗證」的項目要在 P0 實測後才算數。

## 技術棧

| 層 | 選擇 |
|---|---|
| 前端 | React 19 + Vite + TypeScript，SPA |
| UI 元件 | Astryx（Meta 的設計系統，建立在 StyleX 上，目前 Beta） |
| AI 互動協定 | AG-UI 1.0：前端 `@ag-ui/client`，後端依 `@ag-ui/core` 的事件型別以 SSE 送出 |
| 後端 | NestJS + TypeScript |
| 資料庫 | PostgreSQL 17（帳號、命盤、對話、額度帳本） |
| LLM | Claude，經自架的 LiteLLM；官方 `@anthropic-ai/sdk` |
| 知識圖譜 | 離線編譯成單一不可變檔案，後端啟動時載入記憶體 |
| 套件管理 | pnpm workspaces |
| 開發時的 agent 指南 | Impeccable（設計方向）、emilkowalski/skills（動畫）、modern-web-guidance（瀏覽器平台） |

與 `~/.claude/AGENTS.md` 技術預設的差異：

| 差異 | 原因 |
|---|---|
| React 而非 Vue | Astryx 只有 React 版，要求 React 19 以上 |
| StyleX 而非 Tailwind | Astryx 的樣式系統；顏色與間距只留一個決定點 |
| 知識圖譜不放 PostgreSQL | 唯讀、單一行程讀取；放資料庫會多一次網路往返與一個啟動相依 |
| 暫不引入 Redis | 目前沒有需要它的功能；session 與額度都在 PostgreSQL |

## 部署拓撲

```
瀏覽器（React SPA）
   │  HTTPS：REST + SSE（AG-UI 事件）
   ▼
NestJS 後端 ──────────────► LiteLLM ──► Claude
   │  記憶體內：知識圖譜            （掛掉：AI 解讀停用，其餘照常）
   │  純函式：排盤引擎
   ▼
PostgreSQL 17
（掛掉：無法登入與存取已存命盤；匿名排盤與圖譜內容仍可用）
```

實驗環境在開發機的 Docker，與上面的產品環境分開：PostgreSQL 17 + pgvector，裝載 v4 資料集與 NVIDIA auto-ontology 自己的儲存。

## 分層

```
packages/domain      列舉與型別的唯一決定點
      ▲
packages/engine      排盤（純函式）
      ▲
packages/knowledge   圖譜載入與條件鍵查詢
      ▲
packages/agent       Claude 迴圈、工具、Claude 串流 → AG-UI 事件
      ▲
apps/api             NestJS：帳號、額度、命盤、對話、AG-UI 端點
```

`apps/web` 只依賴 `packages/domain` 與 API 的契約型別。`pipelines/` 是離線工具，執行期程式不 import 它，只讀它產出的編譯檔。

不可違反的規則：

1. **列舉只在 `domain`。** 星曜、宮位、亮度、四化、主題在別處手寫字面值，就會出現兩套說法。
2. **`engine` 不做 IO、不讀時鐘。** 這是它能對 67 萬組輸入做差分測試的前提。
3. **前端不 import `engine` 與 `knowledge`。** 時間換算與斷語選取都在後端，前端只呈現。
4. **執行期不 import `pipelines`。** 離線管線的相依（資料庫驅動、解壓、LLM 批次）不該進到線上服務。

## 主要目錄

| 目錄 | 內容 |
|---|---|
| `apps/web` | React 前端 |
| `apps/api` | NestJS 後端 |
| `packages/domain` | 列舉、型別、繁體顯示名 |
| `packages/engine` | 排盤引擎 |
| `packages/knowledge` | 圖譜的載入與查詢 |
| `packages/agent` | LLM 閘道、agent 迴圈、AG-UI 事件轉接 |
| `pipelines/ontology` | 下載、解壓、入庫、去重、條件歸納、驗證、編譯 |
| `data/` | 原始資料與衍生物，不進版控 |
| `docs/` | 四份骨幹文件 |

## 知識圖譜

資料集的每張盤是 13 個維度的長文，由有限的句子依命盤條件組合而成。圖譜把「句子」與「它在什麼條件下出現」分開存：

- **節點**：星曜、宮位、亮度、四化、格局、斷語單元、出處、名詞解釋。
- **邊**：某個斷語單元在哪組條件下適用；某個斷語單元引用哪個出處。
- **每個斷語單元帶授權與來源**，執行期可依授權整層過濾。

查詢路徑：引擎算出命盤 → 命盤事實轉成條件鍵 → 在記憶體內的索引查出適用單元。沒有文字比對。使用者的自由提問由 Claude 透過工具參數對應到主題列舉，再走同一條查詢路徑。

條件鍵的確切格式與單元的切分粒度，等全量普查與入庫後才定。

## AI 互動

- 後端自己託管 agent 迴圈；Claude 的串流事件轉成 AG-UI 事件送給前端。
- **共享狀態**：目前的命盤、時間層（本命／大限／流年）、聚焦的宮位、畫面上的標示。前後端都能讀寫，用 AG-UI 的狀態快照與差異同步。
- **前端工具**（由 AI 呼叫、在瀏覽器執行）：聚焦宮位、畫四化路徑、點亮三方四正、切換時間層、開出處卡。
- **反問**：AI 需要使用者補充時，這一輪以中斷結束，使用者回答後接續。

未驗證：tool use 的串流經過 LiteLLM 是否完整；Astryx 與 Vite 的整合；AG-UI 中斷與續跑的事件細節。

## 重要技術決策

| 決策 | 選擇 | 被否決的替代方案錯在哪 |
|---|---|---|
| 斷語怎麼找 | 條件鍵查表 | 向量或全文檢索：命盤條件是精確的結構，相似度比對會回傳「看起來像」但條件不符的斷語 |
| 內容怎麼簡化 | 圖譜當依據，Claude 即時寫短解讀 | 直接刪節上游長文：每張盤平均 3 萬字，刪節規則難以驗證，也無法依提問調整 |
| ontology 怎麼建 | 產品路徑用自寫的 TS 管線；NVIDIA auto-ontology 作為對照實驗 | 只用 auto-ontology：它的輸入是資料庫 schema，產出是給 text-to-SQL 用的語意層，不是命理領域的條件圖譜 |
| auto-ontology 實驗設計 | 原樣與正規化兩種入庫形狀各跑一次；先用官方預設模型，再換 Claude | 只跑一種：無法區分結果來自資料形狀還是模型 |
| LLM 接法 | 官方 SDK + `baseURL` | OpenAI 相容介面：拿不到 prompt caching、thinking 與原生 tool use 的完整行為 |
| agent 迴圈在哪 | 自己的後端 | Anthropic 託管的 agent：請求必須經過使用者自己的 LiteLLM 才能計量與控管 |
| AG-UI 前端 | 只用 `@ag-ui/client` | CopilotKit：多養一套 UI 框架，而 UI 已由 Astryx 負責 |
| 引擎重寫如何驗收 | 上游引擎當基準答案，全量差分 | 只搬移既有 26 支回歸測試：它們只覆蓋已知的邊界案例 |
| 引擎在哪執行 | 後端 | 前端：時間與時區換算會散到瀏覽器，且圖譜查詢本來就在後端 |
| 登入 | 使用者名稱 + 密碼，AI 核可制 | 開放註冊即給額度：沒有 email 驗證時無法阻止大量假帳號消耗 LLM 費用 |

## 貫穿全系統的原則

**每一句斷語都要能回答「出自哪裡、能不能用」。** 來源與授權在匯入時就標在單元上，不事後回填。違反的代價是：轉商用時無法分辨哪些內容必須拿掉，只能整批重做。
