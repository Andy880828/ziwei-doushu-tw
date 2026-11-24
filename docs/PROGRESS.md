# 現況

> **新 session 從這裡開始。**
> 要做什麼 → PRD.md｜怎麼做 → ARCHITECTURE.md｜接下來 → ROADMAP.md｜前端長相 → `apps/web/DESIGN.md`

**最後更新：2026-11-25**

## §0 接手速覽

- **交接狀態**：P0–P6 完成並在主線驗收。使用者 2026-11-25 審過 P6 的畫面、提出 8 點，已寫成 **P7 工作包**（16 張派工單，全部 ⬜），**由 Opus 主線派工**；接手只要讀「P7 工作包」一節。本機部署（`deploy/compose.yml`）仍是 P6 的最終版本，`/api/health` knowledge ready。上 homelab 正式服由使用者決定時間，不可自己推遠端。
- **目前驗證基準（HEAD `d763800` 之後）**：
  - `pnpm --filter @ziwei/web test` 210/210；`pnpm exec vitest run packages apps/api` 808 過 9 跳過；`pnpm typecheck` 0 錯（含 e2e 的 tsconfig）。
  - e2e（`pnpm e2e`，要 `E2E_ADMIN_USER=e2eadmin2`、`E2E_ADMIN_PASSWORD_FILE=data/derived/e2e/admin-password.txt`）：桌機 8/8、手機 3/3；axe 17 個畫面 serious／critical 0。只跑匿名（不花錢、不註冊）：`pnpm --filter @ziwei/web exec playwright test anonymous` 6/6。
  - web 建置 gzip：入口 115.85 KB、命盤頁 49.97、排盤頁 66.79、帳號頁 14.03、About 1.56、fx 7.35（延遲載入）、CSS 217.74。**實際傳輸**（部署預壓縮後）：首屏 CSS br 101.7 KB／zstd 109.1，入口 JS br 97.8。
  - 引擎：不帶 `--suite` 全量差分 2,895,762 筆不一致 0、未覆蓋無；`pnpm baseline self-test` 全過。
  - 知識圖譜：`kg:check` 全量 674,976 盤、8,774,688 讀本集合全部相等（圖譜 `4ac31193…`）。
- **下一步**：① 照 P7 的波次派工，第 0 波（P1、M1、A0、W1、W5）可同時開。② 派工途中要用問答請使用者決定的：M1 挑 LOGO 與導覽配置、W5 挑宣紙強度、P1 超出門檻時、P2 的結果。③ 舊的待決不變：是否修辛年以外九個年干的【经典出处】星序（4,256 份兩行對調）；LiteLLM 工具結果後整段送出（見「阻塞中」）；本 repo 的授權條款。
- **e2e 的管理員**是 `e2eadmin2`，密碼檔 `data/derived/e2e/admin-password.txt`（不進版控；使用者 2026-11-24 授權自建，上線前會全部清掉）。原本的 `e2eadmin` 密碼不明。
- **動手前只要讀**：`AGENTS.md` 全文；做引擎加讀 ARCHITECTURE.md「引擎」與 `packages/engine/baseline/cli.ts` 檔頭；做 AI 互動加讀「AI 互動」；做前端加讀 `apps/web/DESIGN.md`。

### 待辦（附重評觸發）

| 項目 | 現況 | 觸發條件 |
|---|---|---|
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

### P2 資料與知識圖譜

- 指令：`pnpm --filter @ziwei/ontology-pipeline v4 load｜verify｜status`、`units:build｜units:verify`、`render:induce` → `select:induce` → 兩個 verify、`kg:compile`（約 6.5 分鐘）、`kg:check --years`、`sources/main.ts import｜draft｜load-drafts｜verify`。執行期程式不可 import `pipelines/`。
- 規模：996,322 個單元（樣板 6,101）；事實字典 93,394；倪師原話 1,848 條、康奈爾筆記 5,086 單元，全部標 NC；上游古籍 75 段比對維基文庫後 0 段是公有領域原文（全部標上游改寫，MIT）；去倪師草稿 507 個維持 pending。
- **未驗**：格局事實 `g.*` 沒對 v4 驗；結構單元的反方向；繁體渲染只驗分段；次序差的 4,256 份與範圍內文不同 8,512 處沒逐筆分類；沒有「拿掉一個事實」的探針；同坐樣板草稿每樣板只渲染 2,000 行；43 條自然條件全量精確但留出有誤差。
- 重評觸發：實驗庫 vhdx 所在磁碟剩餘低於 40 GiB 時 `load` 會自己停；屆時改成只存正規化形狀。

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
- 收尾審查（`impeccable-finish-reviewer`）採用的修正已做完；主線駁回：手機盤格隱藏雜曜（既有決定）、手機排盤鈕不在首屏（長表單）、改寫資料集引文的引號（CC BY 原文不可改字）。
- **未驗**：只測 Chromium；真機與手機的 fx 流暢度；倪師層開啟時的小結卡真畫面；反問的真畫面（只有 vitest）；減少動態時墨點靜止只寫了 CSS；live region 沒用真報讀器驗；帳號頁暗色與手機只看過未登入；模型出小結卡是機率（各輪都出了，但樣本小、同一張盤）。

## P7 工作包（第二輪前端改版）

使用者 2026-11-25 審完 P6 提出 8 點：① LOGO、桌機盤太小 ② 導覽混亂 ③ 用詞太像 AI、操作不直覺 ④ 流年要可調 ⑤ 初次就給固定結構的總覽、更多推薦提問 ⑥ 水墨多用 ⑦ 看不出 AG-UI ⑧ 底紙要更像宣紙。**全部由 Opus 主線派工**；架構理由在 ARCHITECTURE 決策表。派工單讓本檔超過 30 KB 的上限（本節約 24 KB）：做完一張刪一張，W11 收成結案摘要。

### 已定案（使用者 2026-11-25）

- LOGO 畫 3 個候選給使用者挑；桌機盤面改橫向長方形、一屏看完、字放大。
- **總覽**：骨架立即出現（零 LLM、匿名也有）；已登入且額度可用者第一次打開已保存的盤時自動生成白話，每張盤一次並存起來。「今年運勢」先過 P2 才給白話；跨年標過期、按了才重生。健康段不放聲明文字，改管內容。
- AI 邊講邊指盤要看得見（盤邊一行當下在看什麼）；底紙加強宣紙質感（冷白、不做舊）。
- **AG-UI 現在做的事**（回答 ⑦）：`STATE_DELTA` 讓盤面跟著 AI 聚焦、畫三方四正與四化線、切時間層；`ACTIVITY_SNAPSHOT` 送小結卡；interrupt 是反問；另有取消。P6 拿掉步驟清單後可見訊號只剩呼吸墨點，指盤在系統提示裡只是建議——由 W8 補。
- 同類軟體的做法只當參考（帳號收進選單、主題切換用圖示、流年三分頁加 ◀ ▶、首份報告由命宮總評到流年）；每段字數與結構化元素沒有外部依據，用 P1 調。

### 派工共同規則

1. **開工前只讀**：自己那張單、上面「已定案」、根 `AGENTS.md` 相關節；動 UI 加讀 `apps/web/DESIGN.md` 與 `C:/Users/Andy/.claude/plugins/cache/impeccable/impeccable/4.10.0/skills/impeccable/reference/craft-floor.md`。Astryx props 用 `pnpm exec astryx component <名> --dense`。
2. **一律不可**：寫死色碼；測試用 class 選擇器；改 `testids.ts` 既有值（只在檔尾 `// P7-Wx` 段新增）；加 `shaders`、`@a2ui/react`；操作畫面放聲明；改 e2e 或跑完整 `pnpm e2e`（只在 W11；改了可見文案或 role 名稱就在回報列「舊 → 新」）；commit（主線驗收後才 commit）。
3. **平行**：檔案不重疊的包各開 git worktree。會撞的檔照順序做：`contracts/src/chart.ts` W1 → W6｜`ChartViewScreen.tsx`、`chart-page.css` W2 → W4 → W7b → W8 → W9｜`src/fx/**` W5 → W8 → W10｜`board-state.ts` W2 → W8｜`App.tsx` W3 → W10 → W9｜`base.css` W5 → W4 → W10｜web 測試夾具 W1 → W6。W9 會動到各處的字串，不與任何包平行。
4. **看畫面**：`ZIWEI_API_TARGET=http://127.0.0.1:8080/api pnpm exec vite --port <各包不同> --strictPort`，開 `localhost`（vite 只聽 `::1`）；1920×1080、1440×900、390×844、亮暗；console 與 network 零未預期錯誤。收工用埠號確認 vite 關了（子 agent 說「已關」不可信）。
5. **真閘道與帳號**：只有單上寫明的可以花錢。管理員 `e2eadmin2`，密碼檔 `data/derived/e2e/admin-password.txt`（不可印出）；測試帳號用完刪掉。
6. **主線收包**：重跑驗收比差額、親自看一兩張截圖、commit、該列改 ✅ 並刪掉那張單。子 agent 回報 ≤ 20 行，完整輸出寫 scratchpad。W4、W5、W8、W10 建議 `model: "opus"`。
7. **基準（HEAD `93381b4`）**：web 210/210；`pnpm exec vitest run packages apps/api` 808 過 9 跳過；typecheck 0；gzip 入口 115.85 KB、命盤頁 49.97、排盤頁 66.79、帳號頁 14.03、fx 7.35、CSS 217.74。

| 編號 | 狀態 | 範圍 | 相依 |
|---|---|---|---|
| P7-P1 | ⬜ 未開始 | 總覽探針：每段一次呼叫的花費、延遲、引文通過率 | — |
| P7-P2 | ⬜ 未開始 | 今年運勢探針：20 段逐句核對出處 | P1 |
| P7-M1 | ⬜ 未開始 | LOGO 3 候選 × 導覽 2 配置的草圖，使用者挑 | — |
| P7-A0 | ⬜ 未開始 | Impeccable 審計：用詞與操作兩份清單 | — |
| P7-W1 | ⬜ 未開始 | 時間層契約與 API：DTO 帶全部大限與流年 | — |
| P7-W5 | ⬜ 未開始 | 宣紙底紋（shader 與靜態後備） | — |
| P7-W2 | ⬜ 未開始 | 前端時間軸：大限全可選、流年可換年 | W1 |
| P7-W3 | ⬜ 未開始 | 外殼：LOGO、導覽分組、主題圖示、帳號入口 | M1 |
| P7-W6 | ⬜ 未開始 | 總覽契約與零 LLM 骨架 | W1、P1 |
| P7-W4 | ⬜ 未開始 | 桌機橫式盤面與字級 | W2 |
| P7-W7a | ⬜ 未開始 | 總覽生成端點與落庫 | W6、P1、P2 |
| P7-W7b | ⬜ 未開始 | 前端總覽渲染與自動生成 | W6、W4 |
| P7-W8 | ⬜ 未開始 | AI 指盤看得見：盤邊文案與水墨過場 | W2、W5、W7b |
| P7-W10 | ⬜ 未開始 | 水墨多用：安星落墨、換頁與亮暗過場 | W8 |
| P7-W9 | ⬜ 未開始 | 文案、操作、六類推薦提問 | A0、W3、W7b、W10 |
| P7-W11 | ⬜ 未開始 | 總驗收、e2e、DESIGN.md、部署 | 全部 |

可平行的波次：**0** P1、M1、A0、W1、W5 → **1** P2、W2、W3、W6 → **2** W4 與 W7a 平行，再 W7b → **3** W8 → W10 → W9（依序，不平行）→ **4** W11。

### 派工單

做完一張就刪一張。每張的「可改」之外一律不可改。

#### P7-P1　總覽探針

- **做**：丟棄式腳本放 `data/derived/probes/overview/`（不進版控、不進產品路徑）。5 張盤 × 6 段（命格總覽、性格、事業、財運、感情、健康）：先用 `readingFor`（`apps/api/src/knowledge/readings.ts`）取該主題讀本放進提示，每段一次 LLM 呼叫，輸出 `{prose ≤240 字, keywords ≤3, points ≤3, quotes 1–2 個單元鍵}`。對照組：一次呼叫產六段。要量：每段輸入／輸出 token（含 thinking）、每張盤花費（usage 算）、平行 6 與池 3 的首段／末段延遲、429 數、`output_config.format` 經閘道可否用（不行改 strict 工具加 `tool_choice: auto`）、引文一次通過率（`unknownKeys`）、白話字數分佈、白話夾帶單元鍵次數、倪師層開時存的引文在關閉後的可用率。
- **可改**：只有 `data/derived/probes/overview/`。**不可改**：repo 內任何檔。
- **驗收**：數字表，加上建議的平行度、`OVERVIEW_LIMITS`、各欄位上限。預算 US$3。**每張盤 > US$0.3 或引文通過率 < 95% → 主線先問使用者再往下。**
- **探針**：塞一個不在讀本的單元鍵，驗證要擋下。**回報**：數字表、3 段樣本、花費合計。

#### P7-P2　今年運勢探針

- **做**：沿用 P1 的腳本生成 20 段（5 張盤 × 4 個年份）。骨架事實取 `yearView`（`apps/api/src/agent/chart-view.ts`）；提示只給「命格總覽，加上流年命宮與流年化忌落宮所對應主題」的讀本，只准引用其中的單元。預算 US$1。
- **可改**：只有 `data/derived/probes/overview/`。**不可改**：repo 內任何檔。
- **驗收**：主線逐句核對每句白話對得回它引用的單元。0 句對不回 → W7a、W7b 的 year 段做白話；否則 year 段只留盤面事實。結果與 3 段樣本用問答給使用者看。
- **探針**：混入一段故意引用不相干單元的假樣本，核對要抓得到。**回報**：逐段判定表。

#### P7-M1　LOGO 與導覽草圖

- **做**：`apps/web/.impeccable/mocks/p7-nav/index.html`（Impeccable 預設忽略 mocks，定案那頁要 `git add -f`）。3 個水墨極簡 LOGO（純 SVG、單色、16px 仍可辨；不可用印章、不可滿版毛筆字）× 2 種導覽配置，亮暗、1440 與 390。配置提案：左 LOGO（不帶站名字，`aria-label` 留「紫微斗數台灣版」）；主導覽「命盤・排盤・命盤庫」；右側主題圖示鈕（日／月墨形，accessible name 仍是「改用暗色」「改用亮色」）、帳號入口（未登入「登入」；登入後使用者名稱選單：額度、登出）、「關於」。
- **可改**：只有該資料夾。**不可改**：`apps/web/src/**`。
- **驗收**：主線附截圖用問答讓使用者挑 LOGO 與配置。**探針**：16px 與暗色下截圖確認可辨。**回報**：檔案與截圖路徑。

#### P7-A0　Impeccable 審計

- **做**：對本機部署 `http://127.0.0.1:8080` 四頁 × 1440／390 跑 Impeccable 的 critique 與 audit（唯讀）。另逐條判斷文案：`ChartViewScreen.tsx`（AI 解讀、重播安星順序、跳過、收合）、`chart/BoardCenter.tsx`（排盤口徑）、`ChartInputScreen.tsx`（進階、排盤設定組）、`agent/{TalkSection,ChatPanel,chat-state,tool-labels}`、`api/account.ts` 的 `QUOTA_STATUS_TEXT`、`chart/TimeAxis.tsx`。
- **可改**：無（唯讀，產出寫 scratchpad）。**不可改**：全部。
- **驗收**：兩份清單——用詞（位置、現文、建議、理由）與操作（哪一步卡住、建議），每條附截圖；主線篩過後貼進 W9 的單。**探針**：主線抽 5 條對照畫面。**回報**：兩份清單的路徑與條數。

#### P7-W1　時間層契約與 API

- **做**：`timeLayersSchema` 的 resolved 分支新增 `decadals`（固定 12 筆，形狀同 `decadal`）、`years`（`{year, nominalAge, stem, branch, transforms, decadalIndex|null, childhood|null}`）、`yearRange {min, max}`；既有 `decadal`／`childhood`／`yearly` 仍是「今天」。年份範圍抽成一個函式，`buildChartContext`（`chart-view.ts`）與 `toTimeLayers` 共用。實測依據：114 年全算 0.23 ms、JSON 36 KB、gzip 1.8 KB。
- **可改**：`packages/contracts/src/chart.ts`、`packages/contracts/test/**`、`apps/api/src/charts/chart-dto.ts`、`apps/api/src/agent/chart-view.ts`、`apps/api/test/{chart-dto,compute}.test.ts`、`apps/web/test/` 的夾具 JSON（只重產）。**不可改**：`packages/engine/**`（引擎不改、不加關卡）、`apps/web/src/**`。
- **驗收**：`pnpm exec vitest run packages apps/api` 與 web 測試比差額；逐年逐限對 `horoscope`；新測試「`validTimeLayer` 接受的每個值 DTO 都有資料」；邊界：2015 年生的盤（後段大限的流年超出曆法表：年不在 `years`、大限仍在）；實打 `POST /charts/compute` 量回應位元組。
- **探針**：`years` 少帶一年 → 新測試紅在那一年。**回報**：欄位、位元組數、測試數。

#### P7-W5　宣紙底紋

- **做**：改 `PAPER_FS`（`src/fx/shaders.ts`）：長纖維、雲龍紋、低頻的厚薄不均；冷白（不可偏米黃、不做舊、不加污漬）；暗色是墨底上的淡纖維。閘門不成立時的靜態後備要有同等質感（同參數預先產生的可平鋪貼圖，或 CSS／SVG `feTurbulence`），不可退回純色。
- **可改**：`src/fx/{shaders,engine}.ts`（只限紙紋）、`src/styles/base.css`、`apps/web/public/`、`test/{fx-gate,theme-contrast}.test.ts`。**不可改**：花青與乾筆 shader、`fx/bus.ts`。
- **驗收**：弱／中／強三種強度 × 亮暗的排盤頁與命盤頁截圖，主線用問答讓使用者挑；紙面最暗處對 `ink-4` ≥ 3:1、對內文 ≥ 4.5:1；fx chunk ≤ 15 KB gzip；閒置 2 秒 rAF 0；減少動態時 fx 請求 0 且後備紙紋看得見。
- **探針**：拿掉後備 → 「閘門不成立仍有紙紋」的檢查紅。**回報**：截圖、chunk 大小、對比數字。

#### P7-W2　前端時間軸

- **做**：`resolveLayerView` 依序號／年份查 `decadals`／`years`，刪掉「尚未接上」；12 段大限全可選；流年列啟用 ◀ ▶ 與直接選年，到 `yearRange` 邊界或超出曆法的年份停用並寫原因；`{layer:'childhood'}` 改帶 `year`，第一限起始歲數 > 1 時時間軸前多一段「童限」（送給 AI 的狀態仍轉本命）；預設停在今天所在的層。AI 用 `set_time_layer` 指到的任何一層都要畫得出來。
- **可改**：`src/chart/{board-state,time-layers,TimeAxis}.ts(x)`、`src/screens/ChartViewScreen.tsx`（只限時間層接線）、`src/styles/chart-page.css`（只限時間軸）、`src/agent/ui-state.ts`（童限轉換）、`src/testids.ts`、`test/{time-axis,board-state}.test.*`。**不可改**：`ChartBoard`、`BoardOverlay`、`src/fx/**`。
- **驗收**：web 測試比差額（`time-axis.test` 三處「不能切／不能換年」反轉）；瀏覽器：換 3 個大限、流年前後各 5 年、直接選年、鍵盤操作、390 橫向捲動；每換一層四化標記與命宮外框跟著變。
- **探針**：夾具拿掉某一年 → 該年停用並顯示原因。**回報**：role 與名稱的舊 → 新。

#### P7-W3　外殼與導覽

- **做**：照使用者挑定的草圖：LOGO（`public/favicon.svg` 一起換）、導覽分組、主題圖示鈕、帳號入口（讀 `GET /auth/session`，顯示登入狀態與登出）。外殼從 `App.tsx` 抽到新的 `src/shell/`。`document.title` 與各頁 h1 不變；每頁仍有通往 `/about` 的連結。
- **可改**：`src/App.tsx`、`src/router.tsx`、`src/shell/**`、`src/styles/shell.css`、`apps/web/public/`、`src/testids.ts`、`test/about.test.tsx`。**不可改**：`src/screens/**`。
- **驗收**：web 測試；四頁 × 1440／390 × 亮暗截圖；鍵盤走訪導覽與帳號選單（Esc 關閉、焦點回到觸發鈕）；axe 無 serious。
- **探針**：拿掉 `/about` 連結 → `about.test` 紅。**回報**：舊 → 新（e2e 用到 `button「改用暗色」`、`link「排盤」`）。

#### P7-W6　總覽契約與骨架

- **做**：新 `packages/contracts/src/overview.ts`：段落列舉（overview、personality、career、wealth、love、health、year）、catalog `urn:ziwei:a2ui:catalog:overview:v1`、元件 `Overview`／`Section`（狀態 skeleton｜ready｜failed｜stale）／`Fact`／`Prose`／`Keyword`／`Point`／`Quote`（沿用 `unitKey`、`topic`、`asOf`）、模型參數 schema（上限用 P1 的數字）、`toOverviewOperations`。後端純函式 `apps/api/src/overview/skeleton.ts` 產生盤面事實（該段對應宮位的主星與亮度、四化、五行局；year 段取 `yearView`），掛進 `computeChartResponseSchema` 的 `overview` 欄位，匿名盤也有。同一筆 commit 更新 ARCHITECTURE「AI 互動」。
- **可改**：`packages/contracts/src/{overview,chart,index}.ts`、`packages/contracts/test/**`、`apps/api/src/overview/skeleton.ts`、`apps/api/src/charts/**`、`apps/api/test/**`、web 夾具（只重產）、`docs/ARCHITECTURE.md`。**不可改**：`apps/web/src/**`。
- **驗收**：骨架在 1,000 張盤上與引擎逐欄一致；操作用 `@a2ui/web_core@0.15.0` 的 `MessageProcessor` 收得下；不在 catalog 的元件名被 schema 擋下。
- **探針**：骨架的宮位對錯一格 → 一致性測試紅。**回報**：schema 上限、測試數。

#### P7-W4　桌機橫式盤面

- **做**：60rem 以上盤改橫向：寬占滿左欄、高是 `100dvh` 扣導覽與時間軸；`.page`、`.chart-page`、`.shell-bar-inner` 的上限放寬到約 120rem；宮格字級改用 container query 單位加下限（主星 ≥ 22px、輔星 ≥ 14px、雜曜 ≥ 12px、歲數干支 ≥ 11px），中宮跟著放大；檢討解讀欄預設寬度。390 寬與既有 36rem／48rem 門檻的行為不變。現況：盤邊長是 `min(100%, 100dvh − 12.5rem)`，雜曜 9px。
- **可改**：`src/styles/{chart-page,board,base,shell}.css`、`src/screens/ChartViewScreen.tsx`（只限尺寸）、`test/chart-board.test.tsx`。**不可改**：DOM 結構、testid、`TimeAxis.tsx`。
- **驗收**：1920×1080、1440×900、1280×720 命盤頁一屏看完、沒有頁面捲軸；用 `getComputedStyle` 量四層字級；三方四正、四化線、fx 落墨仍對齊；390 截圖與改前比對無差異。
- **探針**：視窗縮到 1024×600 不破版（列出當時字級）。**回報**：各寬度的盤尺寸與字級表。

#### P7-W7a　總覽生成與落庫

- **做**：`apps/api/src/overview/`——`GET /charts/:id/overview`（骨架加已存段落，讀取時重驗引文並組 A2UI）；`POST /charts/:id/overview/run`（SSE、AG-UI 事件；每段一次獨立呼叫、平行度照 P1；每段完成就落庫並送整份 `ACTIVITY_SNAPSHOT`（固定 messageId）；body `sections?` 做單段重生；這一輪不送 `STATE_DELTA`）；`DELETE`。`packages/agent/src/single.ts`（單次呼叫的串流、計價、錯誤分類；不動 `loop.ts`）。migration `0004_chart_overview_sections`（`(chart_id, user_id)` cascade、`section_id`、`status`、`params jsonb`、`as_of`、`lunar_year`、`ni_layer`、圖譜摘要、`prompt_version`、`UNIQUE(chart_id, section_id)`；存驗過的參數，不存 A2UI）。規則：開串流前查額度、每次呼叫記帳；該盤已有任何一列（含 failed）就不自動生成；每段至少一則引文且在讀本內，白話出現單元鍵就退回；year 段 `lunar_year` 不是今年 → stale；倪師層開 → 關 → stale；健康段提示寫明不寫診斷、不給用藥或就醫建議、不附聲明文字；閘道錯誤只取狀態、type、code。year 段有沒有白話照 P2。
- **可改**：`apps/api/src/overview/**`、`apps/api/src/db/migrations/0004_*.sql`、`apps/api/src/app.ts`、`packages/agent/src/{single,index}.ts`、`packages/agent/test/**`、`apps/api/test/**`、`deploy/api/`（打包清單）。**不可改**：`packages/agent/src/loop.ts`、`apps/web/**`。
- **驗收**：api 測試比差額；實打 401、別人的盤 404、未核可 403、額度用完；刪命盤與刪帳號後 SQL 查無列；斷線後已完成的段留著；真閘道生成 2 張盤（約 US$0.6）的花費、首段與末段延遲；事件過官方 schema 與 `verifyEvents`。
- **探針**：一段引用不在讀本的鍵 → 只有該段 failed；拿掉額度檢查 → 「未核可送出了 LLM 請求」紅。**回報**：端點、migration、花費。

#### P7-W7b　前端總覽

- **做**：`src/a2ui/overview.ts(x)` 渲染器（只認 overview catalog，不認得的元件不畫）；`src/overview/`（取 `GET`、跑 `run`、狀態、固定追問清單）。放解讀欄頂端、`TalkSection` 之外。匿名：骨架加登入入口。已保存、額度可用、沒有任何已存段落：自動跑一次。白話黑體、引文楷體加花青筆觸（沿用小結卡的引文元件）、關鍵字是墨點字；沒有卡片框。點段落 → 盤面聚焦該宮並點亮三方四正（使用者動作，用濃墨）。每段兩個固定追問走 `chat.send`，沒有對話面板時停用。stale 段顯示盤面事實與「更新今年」；failed 段顯示「重試」。
- **可改**：`src/a2ui/**`、`src/overview/**`、`src/api/account.ts`、`src/screens/ChartViewScreen.tsx`（只限掛載）、新增 `src/styles/overview.css`、`src/index.css`（import 一行）、`src/testids.ts`、`test/overview*.test.tsx`。**不可改**：`src/agent/**`。
- **驗收**：vitest——重播事件得到七段、單段 failed 只壞那段、匿名不發 `run`、已有段落不自動跑；瀏覽器真的生成一次（約 US$0.3）、重整還原、點段落盤面跟著動、1440 與 390 亮暗截圖。
- **探針**：送陌生元件名 → 不畫且其他段正常。**回報**：文案與 role 清單。

#### P7-W8　AI 指盤看得見

- **做**：① 先量真閘道 3 題裡各 `STATE_DELTA` 與文字的到達時間，再決定要不要讓每步停留（只調前端節奏，不可做假分段）。② 新 `src/chart/pointer.ts`：由 `focusPalace`、`sanfang`、`sihuaPath`、`timeLayer` 的變化導出一行文案（優先序：四化路徑 → 三方四正 → 時間層 → 聚焦；宮名取 DTO 的 `palaceNaming`），與 `MarksCaption` 共用一個 aria-live；只有 `onWireState`（`use-agent-chat.ts`）套用的變化標成 AI 動的（純前端欄位，不進 wire）。③ `fx/bus.ts` 的 `FxBoardSnapshot` 加 `focus` 與 `layer {kind, mingBranch, key}`，`engine.update()` 比對前後：聚焦變 → 該格暈墨；層變 → 從舊命宮掃到新命宮；閘門不成立時靠既有 SVG 外框滑動。④ 系統提示的「指盤」從建議改成要求。
- **可改**：`src/chart/{pointer,board-state,BoardOverlay}.ts(x)`、`src/agent/use-agent-chat.ts`、`src/screens/ChartViewScreen.tsx`、`src/fx/{bus,engine,shaders}.ts`、`src/styles/{board,chart-page}.css`、`apps/api/src/agent/system-prompt.ts`、相關測試。**不可改**：`UiState` 的欄位（不加共享狀態）、`packages/agent/src/loop.ts`。
- **驗收**：真閘道 3 題（約 US$0.2）：每題盤面至少動 2 次、盤邊文字同步、AI 動的是花青而使用者動的是濃墨；`STATE_DELTA` 契約測試不變；閒置 rAF 0；fx chunk ≤ 15 KB。
- **探針**：對調優先序 → pointer 測試紅；拿掉 `onWireState` 的標記 → 「分得出 AI 與使用者」紅。**回報**：時間差的量測、是否做停留與理由。

#### P7-W10　水墨多用

- **做**：安星順序改由 fx 落墨（星名的 DOM 淡入照舊，墨暈疊在同位置；CSS 版是後備）；換頁與亮暗切換的墨色過場（先查 View Transitions，不支援就直接切）；總覽段落落定時一筆淡墨。每種效果都要畫完就停。
- **可改**：`src/fx/**`、`src/chart/reveal.ts`、`src/styles/{base,board}.css`、`src/App.tsx`（過場掛點一處）、`test/fx-gate.test.ts`。**不可改**：語義層（SVG 與 DOM 的內容）。
- **驗收**：閒置 rAF 0；fx chunk ≤ 15 KB gzip；三頁首載 JS 不高於基準 +1 KB；減少動態時直接出現且 fx 請求 0；1440 與 390 各錄一段給主線看。
- **探針**：讓一種效果不停 → 閒置 rAF 檢查紅。**回報**：chunk 大小、錄影路徑；未覆蓋寫明真機流暢度。

#### P7-W9　文案、操作與推薦提問

- **做**：照主線篩過的 A0 清單改用詞與操作（清單由主線派工時貼進來）。起手問題改成六類（今年運勢、感情、財運、事業、大運、健康人際）各 3–4 題，一個決定點 `src/agent/starters.ts`；空狀態先顯示類別，點開才列題目。`QUOTA_STATUS_TEXT` 與錯誤橫幅改短，仍要說清楚使用者該做什麼。
- **可改**：`apps/web/src/**` 的字串、`src/agent/{ChatPanel,TalkSection,starters}.ts(x)`、`src/styles/talk.css`、`src/testids.ts`、受影響的 vitest。**不可改**：role 結構（改名稱要列舊 → 新）、`packages/**`、`apps/api/**`。
- **驗收**：web 測試；`rg` 確認清單上的舊字串 0 筆；聲明位置守門仍綠；1440 與 390 截圖。
- **探針**：清單少一類 → 型別或測試紅。**回報**：文案舊 → 新對照。

#### P7-W11　總驗收

- **做**：e2e 依各包的「舊 → 新」更新並完整跑一次（桌機與手機；新增：換流年與大限、匿名的總覽骨架、總覽生成與重整還原、帳號選單）；axe 加總覽與帳號選單。先用截圖腳本把最新畫面放進 `apps/web/.impeccable/review/`（審查 agent 沒有瀏覽器），派 `impeccable:impeccable-finish-reviewer` 並照處置修一輪；`impeccable:impeccable-documenter` 更新 `DESIGN.md`。`pnpm deploy:local:up`、`/api/health` 的 knowledge ready；量首屏 CSS 與 JS 的實際傳輸。本節收成結案摘要。
- **可改**：`apps/web/e2e/**`、`apps/web/DESIGN.md`、`docs/**`，以及審查要求的修正。**不可改**：已定案的決定。
- **驗收**：e2e 全綠；瀏覽器在 1920／1440／390、亮暗走完：排盤 → 骨架立即出現 → 登入保存 → 總覽自動生成 → 點段落盤面跟著動 → 換流年與大限 → 問一題看 AI 指盤。
- **探針**：暫時不渲染總覽骨架 → 新的 e2e 案例紅。**回報**：數字、花費、未覆蓋。

**已知未覆蓋（P7）**：總覽每張盤的花費、延遲、引文通過率要等 P1；今年運勢有沒有白話要等 P2；同類軟體研究抓不到科技紫微網等站的正文；2015 年以後出生的盤後段流年超出曆法表的畫面沒實跑過（W1、W2 用測試守）。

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

一次性探針的原始碼保存在 `data/derived/probes/`（不進版控，換機器就沒有）。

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
