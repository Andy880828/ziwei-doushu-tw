# 現況

> **新 session 從這裡開始。**
> 要做什麼 → PRD.md｜怎麼做 → ARCHITECTURE.md｜接下來 → ROADMAP.md｜前端長相 → `apps/web/DESIGN.md`

**最後更新：2026-11-28（P8 結案，等使用者審）**

## §0 接手速覽

- **交接狀態**：P0–P8 完成，**P8 等使用者審**（使用者 2026-11-28 說「整個 PHASE 全部做完再審」）。repo 公開在 GitHub（`origin`，main 已推到最新）；`https://ziwei.chlinandy.com` 經 Cloudflare Tunnel＋Access 上線（CUBI `~/services/ziwei-doushu-tw`，倪師層 on），管理員 `ziwei`、管理頁 `/admin`，CUBI 目前是 `8f14915`。P8 做了什麼、主線代做的決定、未驗：見「結案摘要」的 P8 節。解讀欄狀態都在 `apps/web/src/agent/TalkProvider.tsx`（`useTalk()`／`useChat()`），新的狀態放進那裡、不要放回欄內元件。
- **目前驗證基準（P8 結案）**：
  - `pnpm exec vitest run packages apps/api` 881 過 9 跳過（整合測試要開發庫：`docker compose -f docker-compose.yml up -d --wait`，127.0.0.1:54330；P8 第 1–3 波沒動後端）；`pnpm exec vitest run pipelines` 13 檔 160；`pnpm --filter @ziwei/web test` 376；`pnpm typecheck` 0。
  - e2e（`pnpm e2e`，對本機部署 `http://127.0.0.1:8080`）：完整 25 過 9 跳過（W3-3，`account-ai`／`ni-layer` 因密碼檔路徑重跑一次），axe 違規 0；匿名 19 過 9 跳過（本機與私人網址相同）。一次完整 e2e 約 US$0.24。
  - web 建置 gzip：入口 118.83 KB、命盤頁 64.93、CSS 222.30；排盤頁沿用 P7 的 59.08。**實際傳輸**（api 送預壓縮檔，W0-4 實量）：首屏 CSS br 103,870 B、入口 JS br 100,106 B。
  - impeccable：critique 30/40、audit 16/20（P0／P1 0）、detect 反模式 0（4 條 advisory 皆判不採，見 DESIGN.md）。
  - SSE 最長靜默（W0-4 實量）：對話 2.6 秒、總覽 4.3 秒；api 每 15 秒送 heartbeat。
  - 引擎、知識圖譜：P8 沒動，沿用 P6（全量差分不一致 0；`kg:check` 全部相等，圖譜 `4ac31193…`）。
- **部署**：本機 `pnpm deploy:local:up`（只有 postgres／migrate／api，api 兼送前端）。正式機在 CUBI 跑 `~/services/ziwei-doushu-tw/deploy/cubi/deploy.sh`（先 push 再跑，它會 `git pull --ff-only`）；homelab 那邊的改動交給 homelab 的 Claude session（使用者開著 Remote Control 時，用 ListAgents 找它），不自己改 `/opt/homelab`。
- **花費**：P8 真閘道上限 US$3，累計約 US$2.15（第 0 波 1、第 1 波 0.6、第 2 波 0.3、第 3 波約 0.25；皆為估計、未對 LiteLLM 帳）。正式機 LiteLLM 金鑰 `ziwei`：只允許 `claude-sonnet-5-5`、US$10／30 天。
- **舊的待決不變**：是否修辛年以外九個年干的【经典出处】星序（4,256 份兩行對調）；LiteLLM 工具結果後整段送出（見「阻塞中」）。
- **e2e 的管理員**是 `e2eadmin2`，密碼檔 `data/derived/e2e/admin-password.txt`（不進版控；`E2E_ADMIN_PASSWORD_FILE` 要給**絕對路徑**）。本機部署庫目前 7 個帳號（含舊 e2e 帳號），正式庫只有 `ziwei`。
- **下一步**：等使用者審 P8（公開網址＋私人網址）。審完的意見拆成新的工作包；ROADMAP 沒有排定的下一個 Phase。
- **動手前只要讀**：`AGENTS.md` 全文；本節；前端工作加讀 `apps/web/DESIGN.md`。

### 待辦（附重評觸發）

| 項目 | 現況 | 觸發條件 |
|---|---|---|
| 窄螢幕小字 | 390 寬的宮格底部與中宮小字用 `--font-size-3xs`（約 8px） | 使用者在手機上反映看不清，或 PRODUCT.md 的字級下限被引用 |
| 倪師提示的框線色 | 用警告色（亮色 `#836700`），與「科」的藤黃接近 | 倪師層改成預設開啟，或使用者反映分不清 |
| 暗色輔星 | 已降一階墨，仍比落陷主星醒目；再降要改用次要字色 | 使用者審畫面時指出 |
| WebGL 的 ReadPixels 警告 | e2e 窄放行「GPU stall due to ReadPixels」（headless＋本機 NVIDIA 才看過） | 在有真 GPU 的瀏覽器 console 看到同一則，就查 fx 是否有回讀 |
| 帳號選單 aria-haspopup | 延遲載入前的佔位鈕是 `menu`，載入後 Astryx 的 DropdownMenu 給 `dialog`（選單本身是 role=menu） | 下次動 `src/shell/AccountEntry.tsx`，或報讀器實測時聽到「對話框」 |
| 設計系統的小不一致 | P7 DESIGN.md 改寫時記下 6 處（「總覽等待墨點寫死 1.6s」P8 W1-7 已改吃 token，剩 5 處）：頁首「關於」目前頁是細底線（主導覽是 3px 墨線）；時間軸選中段圓角 10／8px（超出筆畫收邊 0–3px）；目前大限的點是正圓；`--ziwei-on-shell*` 仍有消費端；胭脂同時是「忌」與錯誤色（文件已寫明錯誤色不進盤） | 下次動頁首、時間軸或總覽的樣式時順手收；或使用者審畫面時指出 |
| 保存後總覽被中止重跑 | 2026-11-28 CUBI 實測：保存後約 4 秒前端斷線（api log「前端斷線，中止總覽生成」），接著總覽從頭重跑。W1-1 用假 api＋headless Chromium 重現：單純保存不會中止；保存後**跨 60rem 或關掉手機 sheet** 才會（狀態在欄裡、欄卸載就 abort）。W1-1 已修並有測試守。「從頭重跑」那一半與 CUBI 當時的動作未重現 | 第 1 波部署到 CUBI 後保存一張盤：api log 仍出現這則中止，就重開調查 |
| 保存後焦點的時序 | W1-7 巡看：保存成功的瞬間 `activeElement` 是 body，約 100ms 後才到輸入框（三種路徑都重現，最終正確） | 報讀器使用者反映保存後焦點跑掉，或改動 `takeComposerFocus` 時一起收 |
| 橫向手機的解讀欄很擠 | 844×390 時 sheet 全高、頂（標題與分頁）與輸入框固定，中間可捲區約 131px；訪客的保存說明就占掉大半 | 使用者在橫向手機上反映看不到內容，或改動 sheet 骨架時一併評估「矮視窗收起頂層」 |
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
- 部署：`deploy/Dockerfile`（api 與 web 兩個 target，非 root）、`deploy/compose.yml`、Caddy 同時送靜態檔與代理、SSE 不緩衝；靜態檔建置時預壓縮（P7 當時的做法；W0-4 起改成 api 兼送，`deploy/api/precompress.mjs`）。
- P5-1b ⛔：AI 文字整段出現的根因在 LiteLLM（只有最後一則是 `tool_result` 的請求會收齊才送）。重評觸發：使用者調整 LiteLLM 後跑 `AGENT_SMOKE=1 pnpm vitest run packages/agent/test/gateway.smoke.test.ts -t 文字串流時間`，工具之後那一項變紅就代表修好，屆時把斷言改成逐段。

### P6 前端大翻修（2026-11-24）

- 視覺世界「水墨宣紙」：方向契約 `apps/web/.impeccable/surfaces/src-screens-chartviewscreen-tsx.md`、選定草圖 `apps/web/.impeccable/mocks/decision/r2-pick.html`、成品的設計系統 `apps/web/DESIGN.md`（W9 依成品覆寫）。
- 使用者在 P6 定的：命盤 4×4 與宮內資訊種類不可改；390 寬雜曜移到宮位詳情（P4-2 既有、審過）；聲明只在 `/about`；A2UI 只當線上格式、渲染器自己寫；特效是自寫 WebGL2；手機鐘點欄位用原生選時器；楷體 CSS 用建置時預壓縮處理；DESIGN.md 覆寫。
- 收尾審查（`impeccable-finish-reviewer`）採用的修正已做完；主線駁回：手機盤格隱藏雜曜（既有決定）、手機排盤鈕不在首屏（長表單）、改寫資料集引文的引號（CC BY 原文不可改字）。
- **未驗**：只測 Chromium；真機與手機的 fx 流暢度；倪師層開啟時的小結卡真畫面；反問的真畫面（只有 vitest）；減少動態時墨點靜止只寫了 CSS；live region 沒用真報讀器驗；帳號頁暗色與手機只看過未登入；模型出小結卡是機率（各輪都出了，但樣本小、同一張盤）。

### P7 第二輪前端改版（2026-11-25，使用者 2026-11-28 審過）

使用者審完 P6 提的 8 點（LOGO 與導覽、桌機盤太小、用詞與操作、流年可調、固定結構的總覽與推薦提問、水墨多用、看不出 AG-UI、底紙像宣紙）拆成 18 包，由 Opus 主線派工、子 agent 在 worktree 實作、主線逐包重跑驗收與探針後 commit。每包的範圍、探針與判斷理由在各自的 commit message（`git log --grep "P7-"`）。真閘道花費合計約 US$4.12（P1 1.61、P2 0.80、W7a 0.23、W7b 0.19、W8 0.26、schema 驗證 0.07、e2e 約 1.0；部分 e2e 是估計）。

**主線代使用者做的決定（使用者授權「期間有問題照主線建議、最後統一審」）**：
- LOGO 選 A「北辰」（B、C 在 16px 糊掉）；頁首用配置 1，帳號入口借配置 2 的已登入選單；導覽順序改「排盤・命盤・我的命盤」（A0 審計：沒排盤前點命盤只有空狀態）。草圖 `apps/web/.impeccable/mocks/p7-nav/index.html`。
- 宣紙紋強度選「中」（強在 ink-4 對比只剩 3.04:1）。
- 總覽：每段一次獨立呼叫、平行 6（一次產六段只省 35% 但要等 15–24 秒）；**今年運勢段不做白話、只列盤面事實**（P2 核對到事實講錯的句子；重評觸發：schema 改成每句帶依據單元、讀本依年份取）；白話過期只在「換了大限」「倪師層開 → 關」「引文不在讀本」時，不是每跨一年。
- 提示詞收緊：健康段不點名臟腑或器官、不勸檢查就醫；伴侶一律「對方／另一半」；AI 指盤改成「必做：先指盤再寫」。
- 減少動態效果時安星不自動播（DESIGN.md 已改）；設定組畫面名稱改「台灣慣用／古籍原樣」（domain 的 name）。
- 審查與 A0 不採用的：重複鐘點不加「不確定就選第一次」（沒有依據的預設）；關於頁作者署名不改字（授權標註）。

**之後仍適用的規則**（細節已進 AGENTS.md 或程式註解）：
- 總覽送給模型的 schema 用編號欄位物件擋數量上限（json_schema 不支援 maxItems），收到再轉回陣列；`OVERVIEW_PROMPT_VERSION` 改提示詞要遞增。
- AI 的 `STATE_DELTA` 同一毫秒到達，前端排隊每步停 1.2 秒；新一輪送給後端的 state 要包含排隊中的指盤（有測試）。
- 自動生成總覽每分頁每張盤一次（模組層級旗標；桌機欄與手機抽屜互換會重掛）。
- 兩條 CSS 陷阱由 `apps/web/test/css-contract.test.ts` 擋；紙紋貼圖由 `fx:paper-tile` 產生、sha 守門。
- 共用開發庫套新 migration 會擋住舊程式的 api；臨時帳號密碼不經 PowerShell 管線（AGENTS.md）。

**未驗**：只測 Chromium（Safari／Firefox 的 View Transitions、`paint-order`、`scrollIntoView` 沒看過）；真機與手機觸控拖抽屜；真報讀器（安星每步約 0.6 秒，polite 播報可能互蓋）；總覽 stale／failed／重試／「更新今年」只用改寫回應看過；已登入畫面的 390 與暗色只有模擬截圖；2015 年後出生的盤後段流年超出曆法表的畫面只有測試；模型仍可能只指一處（提示詞是唯一手段）；W11c 修正後已登入畫面沒有真帳號再拍一次。

### P8 公開上線與解讀欄改版（2026-11-28，待使用者審）

Fable 寫派工單（`git log --grep "P8 派工單" --format=%B -1`）、Opus 主線派工：子 agent 在 worktree 實作，主線 `git apply --3way` 重套、重跑基準與探針後 commit。四波共 20 包，每包的範圍、探針與數字在各自的 commit message（`git log --grep "W0-\|W1-\|W2-\|W3-"`）。

- **第 0 波**：清掉 auto-ontology 實驗與倪師原話（`filter-repo` 連歷史，155 筆 commit 不變）、MIT 授權、公開推送；api 兼送預壓縮靜態檔、SSE heartbeat；CUBI 經 Tunnel＋Access 上線，追加 Access 過期提示與管理頁。
- **第 1 波**：解讀欄狀態上提到 `TalkProvider`（修掉跨 60rem 或關 sheet 時總覽被 abort）；三層版面（頂／唯一捲動的 `.talk-panel`／固定輸入框）、看解讀／問 AI 兩分頁、八格段落格、保存列、原文收合、字級三階（token 重新指派）、看得見的分隔條。
- **第 2 波**：手機 sheet 套同一骨架（sheet 捲動區是唯一捲動容器、點宮升半高並捲到詳情、`visualViewport` 鍵盤避讓）；斷點收斂到 `layout-query.ts`；觸控目標 44px；字級控制移到標題列「Aa」（使用者要求）。
- **第 3 波**：impeccable（critique、audit、clarify）與 emil-design-eng 三路唯讀審查，合併 34 條、每條寫採不採（`d95eded` 的 PROGRESS 版本）；修三包（解讀欄互動與動畫、盤面與時間軸對比、全站用字）；DESIGN.md 與 sidecar 照成品重產，不採的理由寫進 DESIGN.md。

**主線代使用者做的決定（使用者可推翻）**：
- 斷點：兩欄＝寬 > 60rem，或寬 > 48rem 且橫向且高 ≥ 600；768 直向維持 sheet（兩欄時盤只剩約 350px）。
- 分隔條上限＝min(max(640, 50vw), 保留盤 400、保留完整時間軸 704)：1280→528、1440→688、1920→960（派工單原寫 max(640, 50vw)）。
- 輸入框跟著字級（W1-5 原定固定標準字級，W3-1 查出那條規則本來就無效，改成正式跟隨）。
- 字級選單用原生 `popover`、不用 Astryx DropdownMenu（約 24 KB gzip）。
- 亮色祿 #42785A、科 #8C671A（小字對比 3.4 → 4.5，只降明度）。
- 用字：`/account` 叫「我的命盤」、預設命盤名「未命名命盤」；登入過期分「閘門過期（重新整理）」與「本站 401（重新登入）」兩句。
- 小結卡引文不收合、reduced-motion 維持全域歸零、落墨的 `filter: blur` 保留（理由在 DESIGN.md）。

**之後仍適用的規則**（已進 AGENTS.md、DESIGN.md 或守門測試）：css-contract ①–④ 與狀態點絕對定位；`layout-breakpoint.test.ts`；`selector-contract` 的禁用詞與登入過期兩句單一住處；`theme-contrast` 四化小字以文字 4.5 計；子 agent e2e 用 vite preview；臨時帳號用完要刪；Astryx 停用輸入框疊兩層 opacity。

**未驗**：沒有真機（螢幕鍵盤、手拖 sheet、iOS、`:active` 手感）；只測 Chromium（`popover`、`@starting-style` 在 Safari／Firefox 沒看過）；保存後焦點、TalkNotice 警示版、問 AI 墨點的真實資料流只有 vitest 或注入 DOM；登入後帳號頁新標題沒在真瀏覽器看過；暗色盤在 W3-2b 後沒截圖（色值沒動）；「保存後總覽被中止」要使用者在 CUBI 保存一張盤後看 api log（見待辦）。

## 阻塞中

需要使用者操作的事：

1. **LiteLLM 在工具結果之後的回應會整段才送出**（P5-1b 實測），所以使用者看到的 AI 回答不會逐字出現。這要看你的 LiteLLM 設定或版本，例如只對工具結果請求生效的 callback、guardrail 或轉換路徑。repo 這邊有一個可以重跑的 smoke 測試，修好的話它會變紅。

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
- 原始碼公開在 GitHub（程式碼 MIT，2026-11-28 定案）；推送規則見 AGENTS「部署」。
- 前端純 React（不用 Next），後端 NestJS，資料庫 PostgreSQL 17。實驗在本機 Docker，正式部署到 homelab。
- 內容簡化的方式：圖譜當依據，Claude 即時寫短解讀。
- 檢索用條件鍵查表，不建向量庫。
- auto-ontology 對照實驗做過（兩種入庫形狀各跑一次，先官方預設模型再換 Claude），結論是不採用（見 ARCHITECTURE 決策表）；實驗程式已在 P8 W0-1 移除，不要重新提案。
- 引擎：上游等價加台灣設定組，不做多流派規則。安星與曆法自己實作，不依賴 iztro 與 lunar-javascript。
- 登入：使用者名稱加密碼，不收 email；新帳號 AI 額度為零，管理員核可才開。
- 保存命盤、對話、用量；對話保留到使用者自己刪除。對話紀錄以後端為準。
- 健康內容全部保留，加免責聲明。
- 知識來源：v4 資料集、古籍原文、倪師原話 1,848 條、17 集康奈爾筆記。
- AI 可以指盤、切換時間層、反問使用者；不做校正時辰。指盤是後端工具加共享狀態。
- LiteLLM 的接法照使用者另一個專案 stock-analysis-app 的 `backend/app/clients/llm/`：用途對應模型、額度帳本、SDK 不重試。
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
