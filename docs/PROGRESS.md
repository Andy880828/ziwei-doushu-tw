# 現況

> **新 session 從這裡開始。**
> 要做什麼 → PRD.md｜怎麼做 → ARCHITECTURE.md｜接下來 → ROADMAP.md｜前端長相 → `apps/web/DESIGN.md`

**最後更新：2026-11-28（P8 W0-1）**

## §0 接手速覽

- **交接狀態**：P0–P7 完成並在主線驗收；使用者 2026-11-28 審過 P7（畫面與主要功能認可）。**P8 進行中**：W0-1、W0-2 ✅，W0-3 ✅（已推上公開 repo）；W0-4 🔄（工作包 A 在主線驗收中，B 未做）。本機部署已換成 W0-4 的單一 api 服務（舊的 Caddy 容器已移除，映像與 volume 還在）。2026-11-28 使用者決定 ziwei 不自帶代理、homelab 收斂成平台：W0-4 改成「api 兼送靜態檔的單一服務」，W0-5 改成照 homelab 的「接入應用」契約；homelab 那邊的改造由使用者交給 CUBI 上的 agent，契約落地前不做 W0-5。本機部署（`deploy/compose.yml`）仍是 P7 最終版，`/api/health` knowledge ready。還沒有設定任何 git 遠端；第一次推送在 W0-3（改寫歷史之後），推之前要停下來讓使用者確認。
- **目前驗證基準（P7 結案）**：
  - `pnpm --filter @ziwei/web test` 296/296；`pnpm exec vitest run packages apps/api` 850 過 9 跳過；`pnpm typecheck` 0 錯（含 e2e 的 tsconfig）。
  - e2e（`pnpm e2e`，要 `E2E_ADMIN_USER=e2eadmin2`、`E2E_ADMIN_PASSWORD_FILE=data/derived/e2e/admin-password.txt`）：P7 最終一輪 15/15（桌機 10、手機 5），但是分三次跑齊：完整一次中 account-ai b 紅（帳號選單佔位鈕吞點擊，已修並由 b 守）、ni-layer f 有一筆無法重現的 401 `GET /api/charts`，各自重跑都過；修正後 account-ai 整份 4/4。axe 21 個畫面違規 0（W11a 那輪核對過數量）。只跑匿名（不花錢、不註冊）：`pnpm --filter @ziwei/web exec playwright test anonymous` 10/10。一次完整 e2e 真閘道約 US$0.24。
  - web 建置 gzip（P7 結案）：入口 118.53 KB、帳號選單 13.96（延遲載入）、命盤頁 58.13、排盤頁 59.08、帳號頁 8.89、fx 10.14（延遲載入）、CSS 220.31，紙紋貼圖 21 KB。**實際傳輸**（部署預壓縮後）：首屏 CSS br 101.5 KB／zstd 108.7，入口 JS br 97.7（P7 最終部署實量）。
  - 引擎（P7 沒動引擎，數字沿用 P6）：不帶 `--suite` 全量差分 2,895,762 筆不一致 0、未覆蓋無；`pnpm baseline self-test` 全過。
  - 知識圖譜（P7 沒動圖譜，沿用 P6）：`kg:check` 全量 674,976 盤、8,774,688 讀本集合全部相等（圖譜 `4ac31193…`）。
- **下一步**：① P8 第 0 波（W0-2 → W0-5，照順序）。② 舊的待決不變：是否修辛年以外九個年干的【经典出处】星序（4,256 份兩行對調）；LiteLLM 工具結果後整段送出（見「阻塞中」）。③ 本機部署庫的兩個舊 e2e 帳號（`e2emwuh8lxy4te`、`e2enimwuu13p043n`）不搬上正式機：正式庫是全新的。
- **e2e 的管理員**是 `e2eadmin2`，密碼檔 `data/derived/e2e/admin-password.txt`（不進版控；使用者 2026-11-24 授權自建，上線前會全部清掉）。原本的 `e2eadmin` 密碼不明。
- **動手前只要讀**：`AGENTS.md` 全文；做引擎加讀 ARCHITECTURE.md「引擎」與 `packages/engine/baseline/cli.ts` 檔頭；做 AI 互動加讀「AI 互動」；做前端加讀 `apps/web/DESIGN.md`。

### 待辦（附重評觸發）

| 項目 | 現況 | 觸發條件 |
|---|---|---|
| 窄螢幕小字 | 390 寬的宮格底部與中宮小字用 `--font-size-3xs`（約 8px） | 使用者在手機上反映看不清，或 PRODUCT.md 的字級下限被引用 |
| 倪師提示的框線色 | 用警告色（亮色 `#836700`），與「科」的藤黃接近 | 倪師層改成預設開啟，或使用者反映分不清 |
| 暗色輔星 | 已降一階墨，仍比落陷主星醒目；再降要改用次要字色 | 使用者審畫面時指出 |
| WebGL 的 ReadPixels 警告 | e2e 窄放行「GPU stall due to ReadPixels」（headless＋本機 NVIDIA 才看過） | 在有真 GPU 的瀏覽器 console 看到同一則，就查 fx 是否有回讀 |
| 帳號選單 aria-haspopup | 延遲載入前的佔位鈕是 `menu`，載入後 Astryx 的 DropdownMenu 給 `dialog`（選單本身是 role=menu） | 下次動 `src/shell/AccountEntry.tsx`，或報讀器實測時聽到「對話框」 |
| 設計系統的小不一致 | P7 DESIGN.md 改寫時記下 6 處：頁首「關於」目前頁是細底線（主導覽是 3px 墨線）；時間軸選中段圓角 10／8px（超出筆畫收邊 0–3px）；目前大限的點是正圓；總覽等待墨點寫死 1.6s；`--ziwei-on-shell*` 仍有消費端；胭脂同時是「忌」與錯誤色（文件已寫明錯誤色不進盤） | 下次動頁首、時間軸或總覽的樣式時順手收；或使用者審畫面時指出 |
| fx 真機流暢度 | 只證明閒置時 rAF 為 0 | 使用者在真機或手機上看過落墨 |

## P8 派工單（2026-11-28，待派工）

Fable 寫、Opus 主線派工（作法同 P7：子 agent 在 worktree 實作，主線 `git apply --3way` 重套、重跑基準與探針後 commit）。**每包的完整規格（要改哪些檔、探針、判斷理由、參考做法）在派工單那筆 commit 的訊息裡**：`git log --grep "P8 派工單" --format=%B -1`。主線派每一包之前先讀那一包的完整規格；本節只是索引。CUBI 的連線方式與 homelab 慣例不寫進 repo（repo 是公開的），在使用者的專案記憶與 CUBI 的 `/opt/homelab`。

**使用者已定案**：授權 MIT｜對外照 CUBI 既有做法（Cloudflare Tunnel → homelab Caddy 的對外埠），`ziwei.chlinandy.com` 必須掛 Access、政策同 stock（只放使用者本人），先建 Access 再加路由｜主線可直接 SSH 到 CUBI｜右欄：兩個大分頁「看解讀｜問 AI」＋兩排段落格（七段＋宮位）、一次一段、輸入框固定在底、單一捲動條｜存盤：右欄頂端保存列，不自動存｜原文：每段一行「依據 N 則原文（來源・授權）」點了才展開｜auto-ontology 實驗與倪師原話連 git 歷史一起清掉才推。

**Fable 先定、使用者審查時可推翻**：點盤上的宮會把右欄切到「看解讀＞宮位」（AI 指盤與段標題聚焦不切）｜字級只影響解讀欄，三階 1／1.2／1.44 倍｜分隔條上限 `max(640px, 50vw)` 並記住寬度｜對話裡小結卡的引文不收合｜正式機用既有 PostgreSQL 裡的新資料庫、資料全新｜正式機的 LLM 金鑰預算 US$10／30 天｜正式機倪師層照本機現值｜每一波結束重新部署一次。

**總則**：基準是 P7 結案數字（§0），每包改前重跑、改後比差額｜測試選擇器只用 role＋名稱或 `testids.ts`，既有 testid 的值不改｜看畫面用 headless Playwright（腳本放 scratchpad）｜新偵測器先注入探針｜**真閘道花費上限本輪 US$3**，超過就停下來問｜祕密只寫進 CUBI 上權限 600 的 `.env`，不回顯。

**要停下來等使用者的時點**：W0-3 推送前（看改寫歷史的結果）｜W0-5 改 homelab 設定與建資料庫前（看 diff）｜W0-5 使用者在 Cloudflare 後台建 Access、加 Tunnel 路由｜W0-5 使用者自己打管理員密碼｜每一波結束（使用者可說「全部做完再審」）。

| 包 | 狀態 | 範圍 | 驗收 |
|---|---|---|---|
| W0-1 清理 | ✅ | 刪 `pipelines/ontology/experiments/`（含未追蹤殘留）、`.env.example` 與本機 `.env` 的 NVIDIA 區塊、`bench-facts.ts`、`verify-render.ts`；`sources-nc-free`／`units-nc`／`sources-parse` 測試與 `common.ts` 註解的倪師原話換成自編句（`units-template` 沒有原話，未動）；AGENTS 的 OpenAI 相容例外刪掉 | 850 過 9 跳過（不變）；pipelines 13 檔 160 test（派工單寫 117 是誤記，改前實測就是 160）；typecheck 0；`git grep` 原句 0 命中；探針兩支（`units-nc` 拿掉標記、`sources-nc-free` 換掉「倪师说」）各紅 1 條、紅在該句，已還原。對照檔在 repo 外 `ziwei-p8-rewrite/replacements.txt`（W0-3 用） |
| W0-2 授權與文件 | ✅ | `LICENSE`（MIT）、README 授權節（哪些內容不在 MIT 範圍）、10 份 `package.json` 的 `license`、三處本機路徑、PRD 部署列、阻塞中「授權」結案；AGENTS「部署」的推送規則由使用者自己改寫 | `git ls-files` 有 `LICENSE`；文件的使用者目錄路徑 0 命中；typecheck 0 |
| W0-3 改寫歷史並推 | ✅ | 先 `git bundle` 與 mirror 備份到 repo 外；`git filter-repo` 移除 W0-1 的路徑並替換原句；**使用者確認後**才 `remote add` 與 push。2026-11-28 改寫完成，使用者確認（作者 email 不換）後推上 `origin`：`filter-repo` 2.47.0 在全新 clone 上跑（3 條路徑、內容 7 組原句、訊息 1 組），驗完才接回 | 155 → 155 筆（沒有變空的 commit），122 筆雜湊改變、追蹤檔沒有引用舊雜湊；HEAD tree 前後相同；全歷史 blob 與訊息的原句 0、被移除路徑 0、`nvapi-` 金鑰樣式 0；850／9、pipelines 160、web 296、typecheck 0 不變；2026-11-28 推上 `origin`，`ls-remote` 的 main 與本機同為推送當時的 HEAD |
| W0-4 單一服務化與部署設定 | 🔄 | **進度（2026-11-28）**：工作包 A（規格 1–5、7）已在主線驗收：876 過 9 跳過（+26 新測試）、web 296、typecheck 0；探針（vite 剝前綴改壞）紅 4 條；本機部署只剩 api，br 傳輸 CSS 103,870 B／JS 100,106 B 與 P7 相同，`/assets/*` immutable、index 與深層路由 no-cache、不存在的 asset 與 `/api/nope` 各回 404（純文字／JSON）、穿越 404 或 SPA fallback、直連時 62 次輪換偽造 XFF 第 61 次起 429；兩份 compose 疊起來解析得過、只起 migrate＋api；靜態檔請求的 log route 記成 `(static)`（原本混在 `(unmatched)`）。完整 e2e 第一輪 9 過 3 敗：a1、b 是主線的 XFF 限流探針把排盤額度打滿（畫面寫「太頻繁」），f 是測試刪帳號沒等帳號頁的 `GET /charts`（P7 那筆偶發 401 的根因，已修）；第二輪 14 過、f 因新加的等待 locator 太寬（同時對到刪除對話框）而敗，改成對連結後單獨重跑 f 通過，合計 15/15（分兩次跑齊）；axe 21 畫面違規 0。這兩輪加 f 重跑約 US$0.5（依每輪約 0.24 估，未對 LiteLLM 帳）。工作包 B（規格 6：非 superuser 跑 migration、SSE 靜默與 heartbeat）未做。**2026-11-28 改版（不自帶代理）**，完整規格在 `git log --grep "W0-4 改版" --format=%B -1`。api 兼送預壓縮靜態檔與 `/api`（剝前綴只有一個決定點、與 vite 開發代理同規則）；刪 `deploy/caddy/` 與 Dockerfile 的 web target；`compose.yml` 只剩 postgres／migrate／api，api 發布本機 8080；`compose.cubi.yml`（不起 postgres、api 不發布埠、加入 `app-ziwei` 與 `postgres_default`、`container_name: ziwei-api`、`APP_TRUST_PROXY` 設 homelab Caddy 所在子網）；`deploy/cubi/deploy.sh`、`create-admin.sh`；非 superuser 跑 migration；量 SSE 最長靜默，需要就加 15 秒 heartbeat | 匿名 e2e 10/10、完整 e2e 一輪；首屏實際傳輸 br 不比 P7 差（CSS 101.5、入口 JS 97.7 KB）；`/assets/*` immutable、其餘 no-cache、SPA 路由回 index.html、`/api` 打不到靜態檔；直連時偽造 XFF 無效；兩份 compose `config` 解析得過；`git grep -i caddy -- deploy` 只剩註解說明 |
| W0-5 CUBI 上線 | ⬜ | **依 homelab 的「接入應用」契約**（使用者另請 CUBI 上的 agent 先把 homelab 改成平台、scout 抽出；契約落地後才做本包）。ziwei 要向 homelab 提的 diff：`app-ziwei` 網路（caddy＋litellm）、私人 `ziwei.home` 與對外 `ziwei.chlinandy.com:8081` 兩個區塊（`reverse_proxy ziwei-api:3100`、`flush_interval -1`、不壓縮、`header_up X-Forwarded-For {client_ip}`）、硬規則 3 名單加 ziwei（必須 Access）、備份清單加 `ziwei` 資料庫。ziwei 自己做：postgres17 建庫與角色、LiteLLM 金鑰存進 ziwei 的 `.env`、clone 到 `~/services/ziwei-doushu-tw`、搬圖譜檔、`deploy.sh` | 沒過 Access 的請求被導去登入；偽造 Host 繞不過；api 看到的是真實來源 IP、偽造 XFF 無效；經公開網址的串流沒有 524；重啟後自己回來；備份可讀；Access 過期時畫面有明確提示 |
| W1-1 狀態上提 | ⬜ | 新 `TalkProvider` 掛在桌機／手機分支之上，持有總覽、對話、草稿、分頁、段落、字級；`ChatPanel` 拆成 `ChatThread` 與 `ChatComposerBar`；畫面不變。交給 `model: "opus"` | 既有測試全過且斷言不放寬；新測試：跨 60rem 對話與草稿還在、GET 不重發；探針：provider 放回分支內要紅 |
| W1-2 版面 | ⬜ | 三層 flex（頂：分頁與工具｜中：唯一捲動容器｜底：輸入框）；大分頁、兩排八格段落格（鍵盤可走、帶段落狀態）；送出問題自動切到「問 AI」；點宮切到宮位格 | 輸入框的祖先鏈上可捲動元素只有面板一個；長對話不撐高整頁；八格在 340px 欄寬與三種字級下都完整可見；`account-ai` e2e 全過 |
| W1-3 保存列 | ⬜ | `SaveBar` 在欄頂、捲動容器之外；訪客版是登入入口；刪掉總覽與對話區重複的說明 | 訪客／未保存／已保存三態測試；1280×800 首屏不捲動就看得到保存鈕 |
| W1-4 原文收合 | ⬜ | 每段引文預設收合，那一行寫則數、來源名稱與授權短標（取 `@ziwei/contracts`）；可行的話展開時才取原文 | 預設收合、收合行有來源與授權、展開後每則仍有標示、鍵盤可展開 |
| W1-5 字級 | ⬜ | `useTalkTextSize`（照 `color-mode.ts`）；欄頂三階控制；先做 token 重新指派的探針，不行就退回 `--talk-scale` | 重新整理後還在、localStorage 丟例外時照常；三字級 × 欄寬 320／480／640 無橫向溢出 |
| W1-6 分隔條 | ⬜ | 交界中段靜止時就看得到的把手、按兩下回預設、鍵盤可調、`autoSaveId` 記住寬度、上限放寬 | 把手是具名的 separator、鍵盤能調、到上限停住；1280／1440／1920 拖到上限盤不壞 |
| W1-7 收尾 | ⬜ | 全部基準、完整 e2e、axe、DESIGN.md 更新、push、CUBI 重新部署 | 數字寫回本列 |
| W2-1 手機套用 | ⬜ | sheet 內同一個三層骨架且只有一個捲動容器；收起那一格放保存鈕或兩個分頁；點宮升半高並切到宮位格；螢幕鍵盤不蓋住輸入框 | 320 寬 × 特大字級不溢出；手機 e2e 全過 |
| W2-2 巡檢與修 | ⬜ | 九種寬度 × 亮暗 × 三字級 × 三頁，加橫向手機，逐張看後派修正包 | 清單逐條關閉；全部組合沒有橫向捲動（寫成匿名 e2e）；axe 違規 0 |
| W3-1 審 | ⬜ | 主線載入 `impeccable`（critique、audit、用字）與 `emil-design-eng`（本輪新增的互動與動畫），合併成一張清單 | 清單每條有「採不採、為什麼」 |
| W3-2 修 | ⬜ | 依清單修；動畫只動 `transform`／`opacity`；用字全站一致 | 基準全過；audit 重跑 P0／P1 為 0 |
| W3-3 結案 | ⬜ | DESIGN.md 重產、本節收成結案摘要、ROADMAP 標 ✅、最終部署、完整 e2e | 公開網址交給使用者審 |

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
