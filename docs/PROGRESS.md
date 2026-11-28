# 現況

> **新 session 從這裡開始。**
> 要做什麼 → PRD.md｜怎麼做 → ARCHITECTURE.md｜接下來 → ROADMAP.md｜前端長相 → `apps/web/DESIGN.md`

**最後更新：2026-11-28（P8 第 2 波結案；第 3 波開工）**

## §0 接手速覽

- **交接狀態**：P0–P7 完成；使用者 2026-11-28 審過 P7。**P8 第 0 波 ✅（W0-1～W0-5）**：repo 公開在 GitHub（`origin`，main 已推到最新）；`https://ziwei.chlinandy.com` 經 Cloudflare Tunnel＋Access 上線（CUBI `~/services/ziwei-doushu-tw`，homelab 照「接入應用」契約接入，倪師層 on），管理員 `ziwei`，管理頁 `/admin`。第 0 波追加了 Access 過期提示與管理頁。**第 1 波進行中：第 1 波 ✅（W1-1～W1-7，2026-11-28，已 push 並部署到 CUBI），第 2 波 ✅（W2-1、W2-2，已 push 並部署到 CUBI），W3-1 ✅（審查清單在 P8 節），W3-2 ✅，W3-3 進行中（DESIGN.md 重產、完整 e2e、推送與 CUBI 部署）**（可平行，但都會動 `TalkSection.tsx`／`talk.css`，檔案重疊就依序做）。完整規格 `git log --grep "P8 派工單" --format=%B -1` 的對應段。解讀欄狀態都在 `apps/web/src/agent/TalkProvider.tsx`（`useTalk()`／`useChat()`），新的狀態放進那裡、不要放回欄內元件。
- **目前驗證基準（P8 第 0 波結案）**：
  - `pnpm exec vitest run packages apps/api` 881 過 9 跳過（整合測試要開發庫：`docker compose -f docker-compose.yml up -d --wait`，127.0.0.1:54330）；`pnpm exec vitest run pipelines` 13 檔 160；`pnpm --filter @ziwei/web test` 366（W2-2 後）；`pnpm typecheck` 0。
  - e2e（`pnpm e2e`，`E2E_ADMIN_USER=e2eadmin2`、`E2E_ADMIN_PASSWORD_FILE=data/derived/e2e/admin-password.txt`，對本機部署 `http://127.0.0.1:8080`）：W0-4 15/15（分兩次跑齊），axe 21 畫面違規 0；匿名 `pnpm --filter @ziwei/web exec playwright test anonymous` 11 過 1 跳過（W1-2 新增 `a7`，手機專案跳過）；W1-2 後 `account-ai` 4/4、`ni-layer` 1/1。一次完整 e2e 約 US$0.24。
  - web 建置 gzip：入口 118.73 KB、管理頁 3.57（延遲載入）；命盤頁 60.01（W1-2 後）、CSS 220.64；排盤頁沿用 P7 的 59.08。**實際傳輸**（api 送預壓縮檔）：首屏 CSS br 103,870 B、入口 JS br 100,106 B（W0-4 實量，與 P7 逐位元組相同）。
  - SSE 最長靜默（W0-4 實量）：對話 2.6 秒、總覽 4.3 秒；api 每 15 秒送 heartbeat。
  - 引擎、知識圖譜：P8 沒動，沿用 P6（全量差分不一致 0；`kg:check` 全部相等，圖譜 `4ac31193…`）。
- **部署**：本機 `pnpm deploy:local:up`（只有 postgres／migrate／api，api 兼送前端）。正式機在 CUBI 跑 `~/services/ziwei-doushu-tw/deploy/cubi/deploy.sh`（先 push 再跑，它會 `git pull --ff-only`）；homelab 那邊的改動交給 homelab 的 Claude session（使用者開著 Remote Control 時，用 ListAgents 找它），不自己改 `/opt/homelab`。每一波結束：PROGRESS 該列寫數字、push、CUBI 重新部署。
- **花費**：P8 真閘道上限 US$3。第 0 波約 US$1、第 1 波約 US$0.6、第 2 波約 US$0.3（完整 e2e 2 次；皆為估計、未對 LiteLLM 帳），累計約 US$1.9。正式機 LiteLLM 金鑰 `ziwei`：只允許 `claude-sonnet-5-5`、US$10／30 天。
- **舊的待決不變**：是否修辛年以外九個年干的【经典出处】星序（4,256 份兩行對調）；LiteLLM 工具結果後整段送出（見「阻塞中」）。
- **e2e 的管理員**是 `e2eadmin2`，密碼檔 `data/derived/e2e/admin-password.txt`（不進版控）。本機部署庫目前 7 個帳號（含舊 e2e 帳號），正式庫是全新的、只有 `ziwei`。
- **第 3 波怎麼開工**：W3-1 由主線自己載入 `impeccable:impeccable`（critique、audit、clarify）與 `emil-design-eng` 審命盤頁（桌機＋手機、亮＋暗）與這輪新增的互動（分頁、段落格、保存列、原文展開、字級選單、分隔條、sheet 升降、墨點）；清單寫進 P8 節，每條「位置｜問題｜建議｜採不採與理由」。待審清單另含：輸入框不隨字級放大（W1-5）、對話小結卡引文不收合（W1-4）、字級選單只在 Chromium 驗過。看畫面一律 headless Playwright（腳本放 scratchpad），本機部署 `pnpm deploy:local:up` 在 8080。
- **動手前只要讀**：`AGENTS.md` 全文；本節；「P8 派工單」索引與自己那一包的完整規格；前端包加讀 `apps/web/DESIGN.md`。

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

## P8 派工單（2026-11-28，待派工）

Fable 寫、Opus 主線派工（作法同 P7：子 agent 在 worktree 實作，主線 `git apply --3way` 重套、重跑基準與探針後 commit）。**每包的完整規格（要改哪些檔、探針、判斷理由、參考做法）在派工單那筆 commit 的訊息裡**：`git log --grep "P8 派工單" --format=%B -1`。主線派每一包之前先讀那一包的完整規格；本節只是索引。CUBI 的連線方式與 homelab 慣例不寫進 repo（repo 是公開的），在使用者的專案記憶與 CUBI 的 `/opt/homelab`。

**使用者已定案**：授權 MIT｜對外照 CUBI 既有做法（Cloudflare Tunnel → homelab Caddy 的對外埠），`ziwei.chlinandy.com` 必須掛 Access、政策同 stock（只放使用者本人），先建 Access 再加路由｜主線可直接 SSH 到 CUBI｜右欄：兩個大分頁「看解讀｜問 AI」＋兩排段落格（七段＋宮位）、一次一段、輸入框固定在底、單一捲動條｜存盤：右欄頂端保存列，不自動存｜原文：每段一行「依據 N 則原文（來源・授權）」點了才展開｜auto-ontology 實驗與倪師原話連 git 歷史一起清掉才推。

**Fable 先定、使用者審查時可推翻**：點盤上的宮會把右欄切到「看解讀＞宮位」（AI 指盤與段標題聚焦不切）｜字級只影響解讀欄，三階 1／1.2／1.44 倍｜分隔條上限 `max(640px, 50vw)` 並記住寬度｜對話裡小結卡的引文不收合｜正式機用既有 PostgreSQL 裡的新資料庫、資料全新｜正式機的 LLM 金鑰預算 US$10／30 天｜正式機倪師層開啟（使用者 2026-11-28 改定：不商用；關閉只要清空 `APP_NI_LAYER`）｜每一波結束重新部署一次。

**總則**：基準是 P7 結案數字（§0），每包改前重跑、改後比差額｜測試選擇器只用 role＋名稱或 `testids.ts`，既有 testid 的值不改｜看畫面用 headless Playwright（腳本放 scratchpad）｜新偵測器先注入探針｜**真閘道花費上限本輪 US$3**，超過就停下來問｜祕密只寫進 CUBI 上權限 600 的 `.env`，不回顯。

**要停下來等使用者的時點**：W0-3 推送前（看改寫歷史的結果）｜W0-5 改 homelab 設定與建資料庫前（看 diff）｜W0-5 使用者在 Cloudflare 後台建 Access、加 Tunnel 路由｜W0-5 使用者自己打管理員密碼｜每一波結束（使用者 2026-11-28 改為「整個 P8 全部做完再審」：波間不停，每波仍 push＋CUBI 重新部署）。

| 包 | 狀態 | 範圍 | 驗收 |
|---|---|---|---|
| W0-1 清理 | ✅ | 刪 `pipelines/ontology/experiments/`（含未追蹤殘留）、`.env.example` 與本機 `.env` 的 NVIDIA 區塊、`bench-facts.ts`、`verify-render.ts`；`sources-nc-free`／`units-nc`／`sources-parse` 測試與 `common.ts` 註解的倪師原話換成自編句（`units-template` 沒有原話，未動）；AGENTS 的 OpenAI 相容例外刪掉 | 850 過 9 跳過（不變）；pipelines 13 檔 160 test（派工單寫 117 是誤記，改前實測就是 160）；typecheck 0；`git grep` 原句 0 命中；探針兩支（`units-nc` 拿掉標記、`sources-nc-free` 換掉「倪师说」）各紅 1 條、紅在該句，已還原。對照檔在 repo 外 `ziwei-p8-rewrite/replacements.txt`（W0-3 用） |
| W0-2 授權與文件 | ✅ | `LICENSE`（MIT）、README 授權節（哪些內容不在 MIT 範圍）、10 份 `package.json` 的 `license`、三處本機路徑、PRD 部署列、阻塞中「授權」結案；AGENTS「部署」的推送規則由使用者自己改寫 | `git ls-files` 有 `LICENSE`；文件的使用者目錄路徑 0 命中；typecheck 0 |
| W0-3 改寫歷史並推 | ✅ | 先 `git bundle` 與 mirror 備份到 repo 外；`git filter-repo` 移除 W0-1 的路徑並替換原句；**使用者確認後**才 `remote add` 與 push。2026-11-28 改寫完成，使用者確認（作者 email 不換）後推上 `origin`：`filter-repo` 2.47.0 在全新 clone 上跑（3 條路徑、內容 7 組原句、訊息 1 組），驗完才接回 | 155 → 155 筆（沒有變空的 commit），122 筆雜湊改變、追蹤檔沒有引用舊雜湊；HEAD tree 前後相同；全歷史 blob 與訊息的原句 0、被移除路徑 0、`nvapi-` 金鑰樣式 0；850／9、pipelines 160、web 296、typecheck 0 不變；2026-11-28 推上 `origin`，`ls-remote` 的 main 與本機同為推送當時的 HEAD |
| W0-4 單一服務化與部署設定 | ✅ | api 兼送預壓縮靜態檔與 `/api`、移除自帶 Caddy、`compose.cubi.yml` 與 CUBI 腳本（A）；非 superuser 跑 migration、SSE heartbeat（B，`http/sse.ts`）。規格 `git log --grep "W0-4 改版"`，過程見 A、B 兩筆 commit | 881 過 9 跳過、web 296、typecheck 0；br 傳輸 CSS 103,870／JS 100,106 B 與 P7 相同；完整 e2e 15/15（分兩次）、axe 違規 0、匿名 10/10；偽造 XFF 無效；SSE 最長靜默 2.6／4.3 秒；探針 4 支皆紅在對處 |
| W0-5 CUBI 上線 | ✅ | 2026-11-28 進度：homelab 照接入契約套用（app-ziwei 10.123.0.0/24、兩個 Caddy 區塊、硬規則 3、備份）；postgres17 限權角色與 LiteLLM 金鑰（sonnet、US$10／30d）由 homelab session 直接寫入 ziwei 的 .env；`deploy.sh` 通過；已驗：`.home` 首頁／health／匿名排盤、偽造 Host（區網 80／443、tailnet、app-ziwei 內）全擋、重啟自回、pg_dump 可讀、無 Access 302。追加兩項：Access 過期提示（`22061de`）、管理頁 `/admin`（`3abcbc0`）。完整規格同上方派工單 | 沒過 Access 的請求被導去登入；偽造 Host 繞不過；api 看到的是真實來源 IP、偽造 XFF 無效；經公開網址的串流沒有 524；重啟後自己回來；備份可讀；Access 過期時畫面有明確提示 |
| W1-1 狀態上提 | ✅ | `agent/TalkProvider.tsx`（總覽、對話紀錄載入、分頁）內含 `ChatScope`（對話、草稿、`ask`），掛在桌機／手機分支之上；`ChatPanel` 拆成 `ChatThread`＋`ChatComposerBar`；`ask-bridge` 刪除；`useAgentChat` 換 thread 改在 render 中重設、不靠 key。段落格與字級只留型別（沒有消費端，W1-2／W1-5 再放進狀態）。畫面、CSS、testid 不變 | web 314 → 317（新 `talk-provider.test.tsx` 3 支；`overview` 追問那條改成驗真的對話紀錄、完全相等）；typecheck 0；匿名 e2e 10/10；命盤頁 chunk 58.24 → 58.50 KB、入口 118.73 不變。探針（主線重打）：provider 移進 `TalkColumn`，新測試紅在 `:207`（紀錄不見）與 `:238`（總覽被 abort） |
| W1-2 版面 | ✅ | 欄改三層 flex：標題＋大分頁／`.talk-panel`（欄內唯一捲動容器，兩面板都掛著、非目前的 `hidden`）／`ChatComposerBar`；大分頁與段落格都自己寫 `role=tablist`（Astryx TabList 實測讓命盤頁 chunk 多 4.7 KB）；段落格狀態進 provider；點宮切宮位格；在看解讀送出切到「問 AI」並捲到底；「問 AI」墨點（進行中／未讀）；停用時 placeholder 寫原因。手機 sheet 的長對話捲動留給 W2-1 | web 317 → 324；typecheck 0；匿名 e2e 11 過 1 跳過（新 `a7`：八格在 1280／欄寬 340 不溢出、方向鍵、點宮、輸入框往上 0 個可捲動祖先、整頁高度不變）；`account-ai` 4/4、`ni-layer` 1/1；`css-contract` 新增 ③「欄內只有 `.talk-panel` 捲動」，空跑門檻 4 → 3（少了 `.chart-talk`、`.talk-log` 兩個，多 `.talk-panel` 一個）；命盤頁 58.50 → 60.01 KB、CSS 220.36 → 220.64。探針：加回 `.talk-log` 的捲動 → ③ 紅在 `talk.css: .talk-log`；拿掉 `.talk-panel` 的捲動 → `a7` 紅在面板那條。順帶修 `about.test` 偶發失敗（預載命盤頁 chunk） |
| W1-3 保存列 | ✅ | `SaveBar`（整合在 `TalkSection.tsx`）在欄頂、分頁列之下、捲動容器之外，`data-kind` 四態：loading／unavailable（重試）／guest（登入或註冊）／unsaved（名稱欄＋保存命盤，錯誤在名稱欄）；已保存不渲染。W1-2 的過渡物全收：`TalkGate`、問 AI 面板那句（改成「對話會出現在這裡。」）、總覽的 guest／unsaved note。總覽 `local-fallback`／`no-ai` 改成只對已保存的盤（否則未保存會被說成「載不下來」）。testid：`talkGuest` 保留改掛保存列訪客區、`overviewLogin` 移除、新增 `saveBar` | web 328 → 333（三態、保存失敗、保存成功焦點到輸入框與墨點、已保存無保存列）；typecheck 0；e2e 匿名 11 過 1 跳過、`account-ai` 4/4、`ni-layer` 1/1；命盤頁 60.21 → 60.12 KB、CSS 220.70。探針：已保存仍渲染保存列 → 兩條紅；總覽加回 guest note → overview 一條紅。1280×800 訪客首屏不捲動就看得到「登入或註冊」；已登入未保存版沒截圖（vitest 守），W1-7 補 |
| W1-4 原文收合 | ✅ | 總覽每段引文包 Astryx `Collapsible`（預設收合，收合時內容 `display:none`，Tab 與報讀器都碰不到）；收合列「依據 N 則原文」＋來源名稱・授權短標（`sourceDisplay`＋`licenseLabelText`，同來源同授權只列一次）。**維持掛上就取 `/sources`**：`unitKey` 只有「類別:id」、`quotes` 也沒有來源欄，來源只有 `/sources` 回得出來；取到前收合列只寫則數、不猜來源。小結卡引文不動（列入 W3-1 審查） | web 324 → 328（overview 新 4 條：預設收合與收合列來源授權、展開仍有標示、原生 button 可鍵盤操作、`/sources` 只發 1 次）；`disclaimer-placement`／`source-cards` 未改；typecheck 0；命盤頁 60.01 → 60.21 KB、CSS 220.64 → 220.69。探針：拿掉收合列授權短標 → 該條紅。真瀏覽器（窄欄換行、展開版面）沒看過，W1-7 的完整 e2e 截圖補看 |
| W1-5 字級 | ✅ | 字級偏好放 `TalkProvider`（`textSize`，localStorage `ziwei.talk-text-size`，讀寫 try/catch）；欄頂分頁列右側 `role=radiogroup`「解讀字級：標準／大／特大」。生效用 token 重新指派（可行，沒退回 `--talk-scale`）：`.talk-column` 存 `--fs0-*` 別名、內層 `.talk-scale`（`display: contents`）依 `data-text-size` 整組上移 1／2 階並重宣告 `--text-*-size`。**輸入框刻意固定標準字級**（大字時 placeholder 折行被切，列入 W3-1 審查）。順修 `.ov-prose` 用了不存在的 `--font-size-md` | web 333 → 340（偏好 5 條＋主線加 css-contract ④ 2 條：lg／xl 兩階要宣告 Astryx `astryx.css` 裡全部 12 個 `--font-size-*` 與 14 個 `--text-*-size`）；typecheck 0；匿名 e2e 12 過 2 跳過（新 `a8`：三字級 × 欄寬 320／480／640 無橫向溢出、八格完整、輸入框在視窗內、比例 1.2／1.44、欄外不變）；命盤頁 60.12 → 60.51 KB、CSS 220.70 → 221.15。探針：不寫 localStorage → 偏好那條紅；拿掉 lg 的 `--font-size-base` → a8 紅；（主線）拿掉 xl 的 `--text-supporting-size` → ④ 紅 `missing: [--text-supporting-size]` |
| W1-6 分隔條 | ✅ | 把手看不出來的原因：Astryx `LayoutPanel resizable` 只管寬度、不畫把手，整頁 separator 原本是 0 個；加 `ResizeHandle`（`isReversed`、名稱「調整解讀欄寬度」、title「拖曳調整寬度，按兩下回到預設」），視覺換成水墨握把 `.talk-grip`（漸層畫、無偽元素）。`Layout height="auto"` 下把手高度是 0，`.talk-resize` 補 `align-self: stretch`。按兩下改成回預設寬（Astryx 預設是收合）。上限 `talkMaxWidth` ＝ max(640, 50vw) 但保留盤 400（矮視窗 600 高的盤邊長）＋左欄 chrome 100，頁寬算到 1920 為止：1280→640、1440→720、1920→960。`autoSaveId` 記寬度與收合 | web 340 → 351（`resize-handle.test.tsx` 11 條）；typecheck 0；完整 e2e（真閘道）18 過 3 跳過，axe 21 畫面違規 0；新 `a9`：靜止看得到、拖到上限盤 ≥ 400、鍵盤、按兩下回預設、離開再回來寬度還在；命盤頁 60.51 → 63.23 KB（ResizeHandle 與手勢程式碼）、CSS 221.32。探針：拿掉 autoSaveId、上限寫死 640、keepBoard 改 9999 各紅在對應條。1280 拖到 640 時時間軸宮名很擠（盤 592 寬），W1-7 看 |
| W1-7 收尾 | ✅ | DESIGN.md 照成品更新（解讀欄版面、字級、元件、Do's）；畫面巡看補看前幾包未看過的真瀏覽器畫面，抓到「拖到上限時時間軸最後幾宮被裁」並修（`talkMaxWidth` 多保留完整時間軸 704px：1280→528、1440→688）；總覽寫作中墨點改吃 token；push、CUBI 重新部署 | web 351、typecheck 0；完整 e2e（真閘道，修正前）18 過 3 跳過、axe 21 畫面違規 0；修正後匿名 13 過 3 跳過；命盤頁 63.28 KB；巡看：保存列首屏可見、原文收合 320／480 不溢出且收合時 Tab 不到、暗色與特大字級正常；CUBI 部署 `ec39055`（health ready、入口 JS 雜湊與本機 build 相同），對私人網址跑匿名 e2e 13 過 3 跳過；花費第 1 波約 US$0.6（估） |
| W2-1 手機套用 | ✅ | sheet 的捲動區（Astryx BottomSheet 的 role=group，內容不溢出時不捲）當唯一捲動容器，頂（標題與大分頁）sticky top、輸入框 sticky bottom；收起那一格（**76px**，64 放不下 44px 觸控目標）未保存是「保存命盤，請 AI 解讀」、已保存是兩個分頁；點宮升半高＋切宮位格並把詳情捲到頂層下方（`useRevealPalaceDetail` 刪除）；螢幕鍵盤自己量 `visualViewport`（Astryx 的鍵盤處理只在 `height="tall"` 生效）；320 × 特大不溢出。768 寬仍是 sheet 版面，平板要不要兩欄由 W2-2 決定 | web 351 → 353；typecheck 0；完整 e2e（真閘道）20 過 5 跳過、axe 21 畫面違規 0；新 `a10`（390：peek、點宮半高且詳情在可視範圍、單一捲動容器、灌長內容輸入框仍在、鍵盤模擬）、`a11`（320 × 特大）；命盤頁 63.28 → 64.23 KB、CSS 221.51。探針：手機面板多一層捲動 → a10 紅；已保存仍顯示保存鈕 → vitest 紅；（主線）點宮改回捲到頂端 → a10「詳情在 sheet 上緣與輸入框之間」紅。**沒有真機驗證**（鍵盤只用 visualViewport 模擬） |
| W2-2 巡檢與修 | ✅ | 巡檢 133 張（9 寬 × 亮暗 × 三頁 × 三字級＋橫向 844×390）：橫向溢出 0。待修：①844×390 sheet 半高面板高 0（擋使用）②960×600 走 sheet 盤被裁 ③320×568 特大半高只剩一行 ④1024 時間軸擠 ⑤≤768 每頁約 20 個點擊區 < 44 ⑥768 sheet 兩側露出盤殘片 ⑦768 排盤／帳號頁右側留白。**斷點決定（主線）**：兩欄條件改成「寬 > 60rem，或寬 > 48rem 且橫向且高 ≥ 600」——768 直向若兩欄，盤只剩約 350px、宮內字擠成一團，比 sheet 糟；960×600 這類橫向平板與小筆電改走兩欄。直向平板與手機維持 sheet、改 sheet 的高度與寬度。修正分兩包：外殼／排盤／帳號（⑤⑦ ✅：≤ 48rem 或 `pointer: coarse` 時以 padding＋等量負 margin 撐到 `--touch-target` 2.75rem，桌機規則不匹配；性別選項放大略改視覺；768 留白維持——排盤／帳號／關於共用同一條左界，置中會讓切頁時標題跳；新 `a12` 量 390 排盤與帳號頁真實點擊區 ≥ 44，豁免只有 skip-link；探針拿掉下拉撐大 → a12 紅在那兩個元素；web 353、匿名 16 過 6 跳過、CSS 221.89）；命盤頁 ✅（斷點單一決定點 `src/chart/layout-query.ts`＋`layout-breakpoint.test.ts` 掃 CSS 與 TS；矮視窗（高 < 500）sheet 不停半高、直接全高；半高至少 380px；sheet 拉滿寬；時間軸放不下時宮名縮一階、段寬 3.25rem、照舊橫捲；命盤頁觸控目標 ≥ 44，本命／大限／流年在窄螢幕改橫排）。使用者 2026-11-28 另要求：字級控制移到標題列「Aa」小鈕＋小選單 ✅（原生 `popover` ＋ role=menu／menuitemradio；不用 Astryx DropdownMenu，它約 24 KB gzip；分頁列回到兩格等寬；命盤頁 64.49 KB） | web 353 → 366；typecheck 0；完整 e2e（真閘道）23 過 8 跳過、axe 21 畫面違規 0；CUBI 部署 `f41f1d2`（入口 JS 雜湊與本機相同），私人網址匿名 e2e 18 過 8 跳過；新 `a12`（外殼點擊區）、`a13`（11 種視窗矩陣：不溢出、版面種類、盤 ≥ 400、sheet 面板可視 ≥ 120、拉滿寬、宮名間隙）、`a14`（命盤頁點擊區）；命盤頁 64.58 KB、CSS 222.14。`a10` 一條位置斷言由「差 < 0.5px」放寬成 ≤ 1px（sticky 輸入框子像素對齊，非版面位移）。探針：CSS 斷點改回舊值 → 守門紅在該檔；矮視窗常數設 0 → a13 紅在 844×390；拿掉段落格撐大 → a14 紅。沒有真機 |
| W3-1 審 | ✅ | 三個唯讀子 agent 平行：A 設計評論（impeccable critique 評分準則）、B 偵測器＋audit＋用字（clarify）、C 互動與動畫（emil-design-eng）；主線合併成下方「W3-1 審查清單」，兩條 P1 主線重讀程式確認 | critique 30/40（Good，十項皆 3）；audit 16/20、P0／P1 0；detect 原始碼 5 條 advisory、反模式 0；axe 亮暗 × 1440／390 × 三字級違規 0（color-contrast 210／149 節點 incomplete，另逐字算）；`theme-contrast` 58 過；reduced-motion 8 項皆過；臨時帳號建 2 刪 2 |
| W3-2 修 | ✅ | 三包：a 解讀欄（第 1、3–10、13、14、22–24、26 條）`f1e3861`；b 盤面與時間軸（第 2、11、12、15、25 條）`397f8ca`；c 用字（第 18–20 條）`8856ba4` | web 366 → 376、typecheck 0、匿名 e2e 19 過 9 跳過；844×390 可讀區 155 → 255px；亮色祿 4.56／科 4.55；detect 反模式 0（剩 4 條 advisory 皆清單判不採）；探針各包皆紅在對處。新守門：css-contract 狀態點絕對定位、selector-contract 禁用詞與登入過期兩句單一住處 |
| W3-3 結案 | ⬜ | DESIGN.md 重產、本節收成結案摘要、ROADMAP 標 ✅、最終部署、完整 e2e | 公開網址交給使用者審 |

### W3-1 審查清單（2026-11-28；來源 A＝設計評論、B＝稽核、C＝動畫）

W3-2 照「採」的各條修；「不採」的理由寫在這裡，結案時抽進 DESIGN.md。

| # | 位置 | 問題 | 建議 | 採不採與理由 |
|---|---|---|---|---|
| 1 | `talk.css` `.talk-composer`（A，P1） | 「輸入框固定標準字級」是假旋鈕：外層 `font-size` 被內層吃 `--text-*-size` 的 Astryx 規則蓋掉，特大時輸入字 23px、送出鈕 19px | 刪那條規則與 DESIGN 的例外，讓輸入框正式跟著字級；a8 量輸入框字級比例 | **採**（待審 a 反轉）：調大字級的人最需要輸入框跟著大；折行被切的問題 W2-1 已用單行省略號解決 |
| 2 | `chart-page.css:310`（A，P1） | 分隔條拖到上限時時間軸剛好 704px＝44rem，`width < 44rem` 不觸發，宮名黏在一起 | `keepAxis` 多留一點餘裕或門檻改含等號，a13／a9 在上限寬量宮名間隙 | **採** |
| 3 | 橫向手機 844×390 sheet（A，P1） | 可捲區約 131px（待審 d） | 矮視窗（高 < 500）頂層不 sticky，隨內容捲走 | **採**：不新增元件，只改矮視窗的 sticky |
| 4 | `ChartViewScreen.tsx` 點宮（C，P2） | sheet 一幀跳半高，頁面 smooth scroll 330ms，被點的宮先被蓋住再捲上來 | 這條路徑改 `behavior: 'auto'` | **採**最小解；FLIP 等真機看過再說 |
| 5 | `talk.css:59`、`overview.css:38`（C，P2） | 分頁底線瞬間切換、字色漸變，同一個選中文法兩種節奏 | transition 補 `border-color var(--duration-fast) var(--ease-standard)` | **採** |
| 6 | 「問 AI」墨點、`.ov-tab` 狀態點（C，P2／P3） | 點出現／消失時字位移 8px／5px | 點改絕對定位，字永遠置中 | **採** |
| 7 | 保存成功後焦點（C，P2，讀程式推理） | 手機上 focus 輸入框會把 sheet 升全高並彈出鍵盤 | sheet 版面保存後不 focus 輸入框，焦點留在解讀欄 | **採**；一併處理待辦「保存後焦點的時序」 |
| 8 | 全站 13 條 `:hover`、0 條 `:active`（C，P2） | 沒有按壓回饋；觸控上 hover 會黏住 | 墨點鈕與追問加 `:active { transform: scale(0.97) }`；新增的 hover 包進 `@media (hover: hover)` | **採**（按壓先做；既有 hover 逐條包是 P3、順手收） |
| 9 | 「Aa」popover（C，P3） | 開關零過渡 | `@starting-style` 只淡入 opacity（`--duration-fast`），關閉瞬間 | **採**，不加 blur（只動 transform／opacity） |
| 10 | `overview.css` `.ov-pending-dot`（C，P3） | reduce 下靜止時沒設 opacity，與其他三個靜止點不一致 | 補 `opacity: 0.6` | **採** |
| 11 | `board.css` `.star-sihua`（B，P2） | 祿 3.84:1、科 3.87:1：11px 粗體字卻在 `theme-contrast` 以圖形 3:1 過關 | 亮色祿、科加深到 ≥ 4.5，測試改列文字類 | **採**：它是字，不是圖形；色相不動、只降明度，不可靠近花青 |
| 12 | `.time-tab`（B，P2） | 桌機 64×23.5px，低於 24px | `min-block-size` 撐到 24px | **採** |
| 13 | 手機字級選單 Esc（B，P2） | Esc 連 sheet 一起收、焦點掉到 body | Esc 只關選單並把焦點還給「Aa」 | **採** |
| 14 | 桌機解讀欄外框（B，P2） | 有 `aria-label` 沒有 role | 加 `role="complementary"` | **採** |
| 15 | 時間軸 radio（B，P2） | `aria-label` 不含可見字（WCAG 2.5.3） | 名稱以可見字開頭 | **採** |
| 16 | 「Aa」的名稱（B，P2） | 名稱「解讀字級」不含可見的「Aa」 | — | **不採**：「Aa」是符號式圖示，2.5.3 不要求；另有 title 說明 |
| 17 | `responsive.css:5` reduced-motion 全域歸零（B，P2） | audit 點名的反模式 | — | **不採**：所有狀態仍有靜態呈現（C 逐項實測過），改成逐條宣告只增加漏網機會 |
| 18 | 用字：`/account` 四個名字（B） | 導覽「我的命盤」、選單「我的帳號」、標題「帳號與命盤」、連結另一種 | 統一一個說法，從單一常數取 | **採** |
| 19 | 用字：失敗訊息五種說法、錯誤不說下一步、錯誤塞進 placeholder（B） | 載不下來／載入失敗／查不到／存不進去／寫不出來 | 同類失敗同一說法並附下一步；placeholder 只寫停用原因 | **採** |
| 20 | 用字：展開／收起／收合、保存／儲存、重試／再試一次、兩種登入過期（B） | 同一件事兩種說法 | 統一成「展開／收起」「保存」「重試」，登入過期用 `client.ts` 那句 | **採** |
| 21 | 用字：AI 解讀／看解讀／問 AI／命格總覽／白話／逐項看盤（B） | 同一欄多名 | — | **不採**：這些是不同層級（欄、分頁、段落、段內小節），不是同義詞 |
| 22 | 未核可帳號的「問 AI」面板（A，P2） | 黃色警示色塊是整頁唯一色塊，違反「沒有卡片框」 | 改成無框的說明字＋淡墨線 | **採** |
| 23 | 停用輸入框的說明字（A，P2） | 對比偏低 | 量到 < 4.5 就換次要字色 | **採**（先量） |
| 24 | 手機半高 sheet 底部（A，P2） | 三條懸空細線 | 查來源後移除多餘的線 | **採**（先查） |
| 25 | 寫死的 px 圓角 `talk.css:445`、`:706`、`chart-page.css:304`（B，P3） | 不是 token | 換 `--radius-*` | **採** |
| 26 | 分隔條 `aria-valuetext`（B，P3） | 只有數字 | 補「解讀欄寬 N px」 | **採** |
| 27 | 對話小結卡引文不收合（待審 b） | — | — | **不採**：它是該輪回答的依據，收起來讓「有出處才說」多一步；重評觸發：真對話裡單張卡引文超過一屏 |
| 28 | 分隔條上限（待審 c） | 實際是 min(max(640, 50vw), 保留盤 400, 保留時間軸 704)：1280→528、1440→688 | — | **維持現況**：派工單的 max(640, 50vw) 是上限的起點，保留盤與時間軸才是目的；DESIGN 寫成三項取 min |
| 29 | 字級選單只在 Chromium 驗過（待審） | — | — | **不採補測**：原生 `popover` 三家都支援，Firefox／WebKit 沒裝；重評觸發：使用者在 Safari 打不開 |
| 30 | 安星與頁面轉場用 `filter: blur`（B） | 不是 composite 屬性 | — | **不採**：P7 的落墨招牌、一次性、reduce 下關閉；重評觸發：真機看到掉幀。「只動 transform／opacity」適用本波新增的動畫 |
| 31 | `board.css:579–586` clamp 上限在字級表外（B，P3） | — | — | **不採**：P7 A0 的寬盤下限決定；W3-3 寫進 DESIGN |
| 32 | 特大字級下段落格占欄高約 1/4（A） | — | — | **不採**：使用者選的字級就是要大；重評觸發：使用者反映特大時看不到內容 |
| 33 | 「宮位」格與 AI 段落同一排（A） | 性質不同 | — | **不採**：派工單定案（使用者可推翻） |
| 34 | Collapsible 展開沒動畫、`.talk-tab` 粗體 0.7px 位移、tabpanel 沒有 tabindex、桌機 12 個控制項 < 44px（皆 ≥ 24）、手機頁首占高（A／B／C，P3） | — | — | **不採**：影響小或屬 AA 已過；Collapsible 動畫要先量 bundle |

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
