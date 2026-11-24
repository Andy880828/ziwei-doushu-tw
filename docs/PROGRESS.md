# 現況

> **新 session 從這裡開始。**
> 要做什麼 → PRD.md｜怎麼做 → ARCHITECTURE.md｜接下來 → ROADMAP.md｜前端長相 → `apps/web/DESIGN.md`

**最後更新：2026-11-24**

## §0 接手速覽

- **交接狀態**：P0–P6 全部完成並在主線驗收。P6（前端大翻修，視覺世界「水墨宣紙」）W1c–W9 ✅，本機部署已用最終版本重建（`deploy/compose.yml`，`/api/health` knowledge ready）。**等使用者審 P6 的畫面**；上 homelab 正式服由使用者決定時間，不可自己推遠端。
- **目前驗證基準（HEAD `d763800` 之後）**：
  - `pnpm --filter @ziwei/web test` 210/210；`pnpm exec vitest run packages apps/api` 808 過 9 跳過；`pnpm typecheck` 0 錯（含 e2e 的 tsconfig）。
  - e2e（`pnpm e2e`，要 `E2E_ADMIN_USER=e2eadmin2`、`E2E_ADMIN_PASSWORD_FILE=data/derived/e2e/admin-password.txt`）：桌機 8/8、手機 3/3；axe 17 個畫面 serious／critical 0。只跑匿名（不花錢、不註冊）：`pnpm --filter @ziwei/web exec playwright test anonymous` 6/6。
  - web 建置 gzip：入口 115.85 KB、命盤頁 49.97、排盤頁 66.79、帳號頁 14.03、About 1.56、fx 7.35（延遲載入）、CSS 217.74。**實際傳輸**（部署預壓縮後）：首屏 CSS br 101.7 KB／zstd 109.1，入口 JS br 97.8。
  - 引擎：不帶 `--suite` 全量差分 2,895,762 筆不一致 0、未覆蓋無；`pnpm baseline self-test` 全過。
  - 知識圖譜：`kg:check` 全量 674,976 盤、8,774,688 讀本集合全部相等（圖譜 `4ac31193…`）。
- **下一步**：① 使用者審 P6 畫面。② 下面「待辦（附重評觸發）」。③ 舊的待決不變：是否修辛年以外九個年干的【经典出处】星序（4,256 份兩行對調）；LiteLLM 工具結果後整段送出（見「阻塞中」）；本 repo 的授權條款。
- **e2e 的管理員**是 `e2eadmin2`，密碼檔 `data/derived/e2e/admin-password.txt`（不進版控；使用者 2026-11-24 授權自建，上線前會全部清掉）。原本的 `e2eadmin` 密碼不明。
- **動手前只要讀**：`AGENTS.md` 全文；做引擎加讀 ARCHITECTURE.md「引擎」與 `packages/engine/baseline/cli.ts` 檔頭；做 AI 互動加讀「AI 互動」；做前端加讀 `apps/web/DESIGN.md`。

### 待辦（附重評觸發）

| 項目 | 現況 | 觸發條件 |
|---|---|---|
| 時間軸換大限、換流年 | 只有目前大限可選、流年不能換年：DTO 只帶今天的時間層 | 使用者要求看別的大限或流年 → 後端補 `timeLayers`，前端 `TimeAxis` 開放 |
| 窄螢幕小字 | 390 寬的宮格底部與中宮小字用 `--font-size-3xs`（約 8px） | 使用者在手機上反映看不清，或 PRODUCT.md 的字級下限被引用 |
| 倪師提示的框線色 | 用警告色（亮色 `#836700`），與「科」的藤黃接近 | 倪師層改成預設開啟，或使用者反映分不清 |
| 暗色輔星 | 已降一階墨，仍比落陷主星醒目；再降要改用次要字色 | 使用者審畫面時指出 |
| WebGL 的 ReadPixels 警告 | e2e 窄放行「GPU stall due to ReadPixels」（headless＋本機 NVIDIA 才看過） | 在有真 GPU 的瀏覽器 console 看到同一則，就查 fx 是否有回讀 |
| 舊主題變數 | `--ziwei-on-shell`、`--ziwei-on-shell-muted` 仍有消費端 | 下次改 `shell.css` 或帳號頁樣式時改用 ink 階並刪掉 |
| fx 真機流暢度 | 只證明閒置時 rAF 為 0 | 使用者在真機或手機上看過落墨 |

## 結案摘要

每一包的範圍、探針與判斷理由在各自的 commit message（`git log --grep "<模組名>"`）；這裡只留之後仍適用的規則與未驗項目。

### P1 引擎（使用者 2026-11-23 審過）

- 上游 clone 唯讀；不可加 iztro 與 lunar-javascript 相依；不可手改 `golden-manifest.json`。除了 `candidates/engine.ts`，`baseline/` 只有在「先加關卡」時才可改。
- 驗收只認不帶 `--suite` 的全量差分：不一致 0、未覆蓋無。不可用 `--allow-missing` 或縮小 `--shard` 讓它過。新行為沒有關卡就先加關卡（`suites.ts`＋`upstream.ts`＋重建基準＋self-test），再實作。
- 基準規模：`natal` 674,976 筆（另 8 個分層視角各 674,976）、`calendar` 880,968、`true-solar` 200,000、`natal-leap` 58,752（72 筆是上游的錯，新引擎在 `chartBasis` 重現）、`natal-wide` 29,378、`as-of` 10,824、`horoscope` 200,000、`patterns` 674,976、`lunar-input` 165,888。上游 `39c0abd3`、iztro 2.6.1、lunar-javascript 1.7.7。

### P2 資料與知識圖譜

- 指令：`pnpm --filter @ziwei/ontology-pipeline v4 load｜verify｜status`、`units:build｜units:verify`、`render:induce` → `select:induce` → 兩個 verify、`kg:compile`（約 6.5 分鐘）、`kg:check --years`、`sources/main.ts import｜draft｜load-drafts｜verify`。執行期程式不可 import `pipelines/`。
- 規模：996,322 個單元（樣板 6,101）；事實字典 93,394；倪師原話 1,848 條、康奈爾筆記 5,086 單元，全部標 NC；上游古籍 75 段比對維基文庫後 0 段是公有領域原文（全部標上游改寫，MIT）；去倪師草稿 507 個維持 pending。
- 全量驗收：`kg:check` 77 個年份 8,774,688 讀本集合相等、誤判與漏判 0、繁體分段≠整行 0、倪師層關閉後 NC 殘留 0；整份行序列相同 99.95%。
- **未驗**：格局事實 `g.*` 沒對 v4 驗；結構單元的反方向；繁體渲染只驗分段；次序差的 4,256 份與範圍內文不同 8,512 處沒逐筆分類；沒有「拿掉一個事實」的探針；同坐樣板草稿每樣板只渲染 2,000 行；43 條自然條件全量精確但留出有誤差。
- 重評觸發：實驗庫 vhdx 所在磁碟剩餘低於 40 GiB 時 `load` 會自己停；屆時改成只存正規化形狀。
- auto-ontology 對照實驗（P2-5）結論：產出是欄位語意層，對產品路徑沒有幫助（已寫進 ARCHITECTURE 決策表）。

### P3 後端

- `apps/api`（NestJS、`pg` 直連、自寫 SQL migration）；密碼 argon2id；session 只存 token 的 SHA-256；額度單位美元、帳本只能新增；別人的資源一律 404。產品庫 `docker-compose.yml`（`127.0.0.1:54330`）與實驗庫分開。
- `POST /agent/run`（SSE）開串流前依序擋：401 → 400 → 503 `ai_unavailable` → 額度（403／503）→ 409 → 404；被擋時一個 LLM 請求都不送。
- migration 的 checksum 先把換行正規化成 LF（`.gitattributes` 也讓 `*.sql` 一律 LF）：autocrlf 會讓不同 checkout 拿到不同換行（P6 實測）。
- **未覆蓋**：log 輪替；多程序共用的速率限制與同一對話的鎖（只在單一程序內有效）；CSRF 只靠 SameSite=Lax；zod 預設的英文錯誤訊息。

### P4–P5 前端第一版與部署

- 前端只依賴 `@ziwei/domain` 與 `@ziwei/contracts`（`apps/web/test/layering.test.ts` 擋）。
- 部署：`deploy/Dockerfile`（api 與 web 兩個 target，非 root）、`deploy/compose.yml`、Caddy 同時送靜態檔與代理、SSE 不緩衝；靜態檔建置時預壓縮（`deploy/caddy/precompress.mjs`）。
- P5-1b ⛔：AI 文字整段出現的根因在 LiteLLM（只有最後一則是 `tool_result` 的請求會收齊才送）。重評觸發：使用者調整 LiteLLM 後跑 `AGENT_SMOKE=1 pnpm vitest run packages/agent/test/gateway.smoke.test.ts -t 文字串流時間`，工具之後那一項變紅就代表修好，屆時把斷言改成逐段。

### P6 前端大翻修（2026-11-24）

- 視覺世界「水墨宣紙」：方向契約 `apps/web/.impeccable/surfaces/src-screens-chartviewscreen-tsx.md`、選定草圖 `apps/web/.impeccable/mocks/decision/r2-pick.html`、成品的設計系統 `apps/web/DESIGN.md`（W9 依成品覆寫）。
- 使用者在 P6 定的：命盤 4×4 與宮內資訊種類不可改；390 寬雜曜移到宮位詳情（P4-2 既有、審過）；聲明只在 `/about`；A2UI 只當線上格式、渲染器自己寫；特效是自寫 WebGL2；手機鐘點欄位用原生選時器；楷體 CSS 用建置時預壓縮處理；DESIGN.md 覆寫。
- 交付：主題 `shuimo`（`theme-contrast` 守門：對比門檻、`light-dark()` 恰好兩引數）；細導覽與 `/about`（`about`、`disclaimer-placement` 守門）；命盤頁 `Layout`＋`Resizable`＋手機 `BottomSheet`＋`TimeAxis`；盤面 SVG 註記層與墨分五色（`chart/brightness.ts` 唯一決定點）；後端 `show_summary`→A2UI activity、`conversation_activities` 表、出處端點逐單元回報；前端 `src/a2ui/` 渲染器；`src/fx/` 延遲載入（能力閘門不成立時不下載）。
- 收尾審查（`impeccable-finish-reviewer`）採用的修正已做完；主線駁回：手機盤格隱藏雜曜（既有決定）、手機排盤鈕不在首屏（長表單）、改寫資料集引文的引號（CC BY 原文不可改字）。
- 平行派工的做法（有效）：檔案不重疊的包各開 git worktree；`testids.ts` 各包只在檔尾自己一段新增、主線合併；看畫面用 `ZIWEI_API_TARGET=http://127.0.0.1:8080/api` 代理到本機部署（vite 只聽 `::1`）。子 agent 回報「已關 vite」不可信，主線用埠號查。
- 真閘道花費（P6 合計約 US$0.8，另有兩輪查不到）：W6 smoke 0.40、W7 0.061、修正包 A 0.106、e2e 0.060。
- **未驗**：只測 Chromium；真機與手機的 fx 流暢度；倪師層開啟時的小結卡真畫面；反問的真畫面（只有 vitest）；減少動態時墨點靜止只寫了 CSS；live region 沒用真報讀器驗；帳號頁暗色與手機只看過未登入；模型出小結卡是機率（各輪都出了，但樣本小、同一張盤）。

## 阻塞中

需要使用者操作的事：

1. **決定這個 repo 自己的授權條款**。上游、iztro、lunar-javascript 都是 MIT，改寫後必須保留它們的版權聲明；新程式碼用什麼授權還沒決定。不擋目前的工作，公開前要定。
2. **LiteLLM 在工具結果之後的回應會整段才送出**（P5-1b 實測），所以使用者看到的 AI 回答不會逐字出現。這要看你的 LiteLLM 設定或版本，例如只對工具結果請求生效的 callback、guardrail 或轉換路徑。repo 這邊有一個可以重跑的 smoke 測試，修好的話它會變紅。

## 已知問題

- **v4 資料集由上游未公開的引擎版本產生**（`MANIFEST.json` 的 `engineCommit` 指向他們的私有 repo，日期 2026-10-15），而差分基準出自開源 repo 的 `39c0abd3`。用新引擎重算命盤去對資料集的斷語時，可能有少數盤對不上。影響範圍要等 P2 才量得出來。
- **差分沒有覆蓋到的**：
  - 還沒有關卡的行為：十二神、中國日光節約時間與鐘點換算、城市表。十二神與中國日光節約時間還沒排進工作包。
  - `patterns` 只用預設閏月口徑、1950–2026 年出生的盤；說明文字（`description`、`why`、`detail`）沒有比。上游 `patterns.ts` 的 `description` 內嵌 6 句倪師引文（第 863、881、898、933、986、1000 行），屬禁止商用，匯入知識單元時要標；`Ding*Hit.note` 是《全書》注文（公有領域）。`detectDingZa` 上游畫面沒有呼叫，帶 age 與不帶 age 兩種寫法都比。
  - 台灣口徑的宮名（使用者 2026-11-23 認可）只把僕役改交友、官祿改事業（依據：科技紫微網〈紫微斗數宮位解說〉、大紀元 2009 年文章，寫在 `PALACE_NAMINGS` 註解）。
  - 台灣縣市座標（使用者 2026-11-23 認可）取自中文維基百科各縣市政府條目的資訊框（CC BY-SA，每筆帶 URL；data.gov.tw 是瀏覽器端渲染，讀不到）。只到縣市、沒有鄉鎮；澎湖只精確到秒。公開前若要改用政府開放資料，換 `packages/domain/src/taiwan-cities.ts` 的值與來源即可。台灣日光節約 1937-10-01 至 1945-09-21 的 +540 是日本標準時，不是日光節約，同樣要扣回 UTC+8。
  - `lunar-input` 的值由上游 `lunar-solar.ts` 算出，上游同樣沒有呼叫端，只證明「與上游函式一致」。上游只受理 1900–2050 年，比產品的 2100 窄；台灣口徑已放寬到 1900–2100（P1-14）。
  - `natal-wide`（1900–1949、2027–2100 年出生）是每 37 筆取 1 筆的抽樣；`natal-leap` 只涵蓋 1950–2026 年的閏月；`true-solar` 是固定種子的 20 萬筆抽樣。它們不能證明抽樣以外的輸入沒問題。
  - 浮點數只比到小數 9 位。
  - `horoscope` 關卡的值由上游 `sihua.ts`／`yunxian-context.ts` 的函式算出，但**上游沒有呼叫端**（畫面只用目前大限與公曆年的流年干），哪個函式吃哪些參數是本關卡自己的接法（`upstream.ts` 的 `horoscopeView`）。它證明「與上游函式一致」，不證明「與上游畫面一致」。閏十二月在 1950–2100 不存在，跨年取次年干的分支沒有被驗到。
  - `natal-leap` 的 72 筆上游例外是**上游的錯誤**：origin-month 口徑下，閏月三十出生、而所閏的那個月只有 29 天（1952-07-21、1955-05-21、2017-08-21；3 天 × 12 時辰 × 2 性別）。lunar-lite 先用非閏月建日期，因此丟錯。新引擎在 `chartBasis` 這一處重現（`UpstreamOriginMonthDayError`）。台灣口徑改成正常排盤（使用者 2026-11-23 認可），日取閏月本身的三十日（不夾到所閏之月的 29 日）——三十日是真實的出生日，夾到 29 會改變紫微的位置。
  - 基準綁在特定版本的上游與兩個套件上；這些版本的錯誤會被當成正確答案照抄。
- **v4 入庫沒有覆蓋到的**（P2-2）：1950 年有 1,432 盤 `ms` 是空值（存成 NULL，原因未查）；入庫中途磁碟低於門檻時停下其他年份的路徑沒有探針，只驗了啟動時的檢查；只有在整輪沒有失敗年份時才清孤兒行。
- **簡轉繁沒有覆蓋到的**（P2-1）：沖／衝、剋／克在 OpenCC 輸出裡不一致（對沖 vs 衝照、刑剋 vs 孤克），查無可靠依據，沒有統一；P2-3 解析斷語時以 v4 實際用法統計後再決定。量小的 OpenCC 瑕疵未處理（干脆→幹脆、复盘→復盤）。沒有殘留簡體字偵測；P2-3 的管線輸出要加一道檢查。
- **上游 clone 的工作目錄不乾淨**：`next-env.d.ts`、`package-lock.json`、`tsconfig.json` 被先前跑基準測試時的工具改過。引擎目錄 `lib/ziwei` 是乾淨的（產生基準時會檢查，不乾淨就拒絕）。實際安裝的 iztro 是 2.6.1，上游 `package.json` 寫的是 `^2.5.8`。
- **AG-UI 探針沒有覆蓋到的**：
  - 閘道收到串流重置後，有沒有停止向 Anthropic 的請求（也就是計費有沒有停）。後端這一側已證實停止；閘道那一側要看 LiteLLM 的花費紀錄才知道。
  - 取消之後，前端畫面留著半截回答，後端沒有保存它。P3 要決定是否另存一份只供顯示的紀錄。
  - 官方 client 每一輪都送出完整的訊息紀錄（含 reasoning 訊息），後端只取尾端。對話一長請求就變大，P3 要改成只送新訊息或設上限。
  - 額度用盡與限流（429）、模型拒答、每位使用者的用量歸屬標頭、長對話的 prompt caching。
  - 瀏覽器的 network 面板沒有逐筆看（跨來源的請求成功，只能證明 CORS 可用）。
- **影片來源沒有直接看過**。驗證流程的設計依據是原始英文演講「All Code Is Slop (Except Mine)」的兩篇文字整理，不是使用者指定的那支中文精華影片。

## 接手前必知

已定案、不要重新提案的決定：

- 定位：公開、非商用起步、可能轉商用。授權分層是硬需求。
- 新 repo 在 `E:\github_and_my_repo\ziwei-doushu-tw`，目前只在本機，穩定後使用者才提供 GitHub repo。**不要自行建立遠端或 push。**
- 前端純 React（不用 Next），後端 NestJS，資料庫 PostgreSQL 17。實驗在本機 Docker，正式部署到 homelab。
- 內容簡化的方式：圖譜當依據，Claude 即時寫短解讀。
- 檢索用條件鍵查表，不建向量庫。
- auto-ontology 是使用者明確要做的實驗：兩種入庫形狀各跑一次，先官方預設模型再換 Claude。
- 引擎：上游等價加台灣設定組，不做多流派規則。安星與曆法自己實作，不依賴 iztro 與 lunar-javascript。
- 登入：使用者名稱加密碼，不收 email；新帳號 AI 額度為零，管理員核可才開。
- 保存命盤、對話、用量；對話保留到使用者自己刪除。對話紀錄以後端為準。
- 健康內容全部保留，加免責聲明。
- 知識來源：v4 資料集、古籍原文、倪師原話 1,848 條、17 集康奈爾筆記。
- AI 可以指盤、切換時間層、反問使用者；不做校正時辰。指盤是後端工具加共享狀態。
- LiteLLM 的接法照 `C:\Users\Andy\Desktop\stockStudy\stock-analysis-app` 的 `backend/app/clients/llm/`：用途對應模型、額度帳本、SDK 不重試。
- **本專案的 key 只開放 `claude-sonnet-5-5` 與 `claude-haiku-5-5`**（沒有 opus）。解讀用 sonnet，輕量任務用 haiku；要換模型得先請使用者在 LiteLLM 調整這把 key 的允許清單。

一次性探針的原始碼保存在 `data/derived/probes/`（不進版控，換機器就沒有）：

- `llm-smoke/`：LiteLLM 實測腳本與輸出。
- `astryx-spike/`：Astryx 探針的頁面、樣式與主題，可當 `apps/web` 的起點。
- `ag-ui-loop/`：AG-UI 探針。`src/translate.ts`（Claude 事件轉 AG-UI 事件）與 `src/contract.ts`（契約檢查）可以直接搬進 `packages/agent`；`src/server.ts` 是 agent 迴圈與 thread 處理的參考；`spec-1.0/` 是釘在特定 commit 的官方 JSON Schema 與規格文件；`result.txt` 是 13 個情境的輸出。

每筆輸出的差分雜湊在 `data/derived/engine-golden/`（不進版控）。換機器後執行 `pnpm baseline build` 可以重建，約需 50 分鐘（`natal` 約 32 分鐘），重建之後 `git diff packages/engine/baseline/golden-manifest.json` 應該沒有任何差異——有差異就表示上游或套件版本變了。

使用者偏好：決策用問答工具逐題問，每題附推薦選項。主線 context 太大就把進度寫回本檔、commit，換新 session。需要最高能力的步驟（探針、架構、驗收工具）由使用者指定的模型先做，其餘寫成工作包交給主線派工。

## 快速上手

```bash
# 校驗原始資料（預期 77 個 OK）
cd data/raw/v4 && sha256sum -c SHA256SUMS.txt

# 啟動本機實驗資料庫（127.0.0.1:54329，帳號 lab，資料庫 ziwei_lab，密碼在 .env）
docker compose -f docker-compose.lab.yml up -d --wait

# 安裝相依、型別檢查
pnpm install && pnpm -r typecheck

# 檢查差分工具本身（需要上游 clone；約 2 分鐘）
pnpm baseline self-test

# 驗收候選引擎（先快速模式，再全量）
pnpm baseline diff --candidate packages/engine/baseline/candidates/engine.ts --sample
pnpm baseline diff --candidate packages/engine/baseline/candidates/engine.ts
```

## 更新本檔的規則

完成一段有意義的工作後更新（docs-sync hook 會在每輪有程式變更時提醒）。
只記錄：做到哪、正在做什麼、卡在哪、下一步、下一個 session 必須知道的 context。
每次更新都要改「最後更新」日期與 §0。**不要寫成工作日誌。**
