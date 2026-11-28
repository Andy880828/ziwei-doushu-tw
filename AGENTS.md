# 紫微斗數台灣版 — Agent 規則

> 跨專案的工程習慣與 AI 協作硬規則在 `~/.claude/AGENTS.md`
> （由 `~/.claude/CLAUDE.md` import，每個 session 自動載入）。
> **本檔只寫這個專案特有的約束**——提到具體資料、路徑、資料源、授權的那些。

## ⚠️ 開始工作前必讀

文件只有 4 份，各自回答一個問題。**新 session 從 `docs/PROGRESS.md` 開始。**

| 文件 | 回答什麼 | 什麼時候讀 |
|---|---|---|
| **`docs/PROGRESS.md`** | **現在做到哪、下一步、卡在哪** | **每次開工** |
| `docs/PRD.md` | 要做什麼、什麼算完成 | 需求有疑問時 |
| `docs/ARCHITECTURE.md` | 系統怎麼實作、為什麼這樣選 | 動到結構時 |
| `docs/ROADMAP.md` | 接下來往哪走 | 規劃新工作時 |

**不要新增其他專案管理文件。** 資訊若放得進上述任何一份，就不要開新檔。

## 上游與資料

- 上游 clone 在本 repo 的同層目錄 `../ziwei-doushu`，**唯讀**：它是參照，也是新舊引擎差分的基準答案。不在裡面改檔、不對它 push（它的 `origin` 是原作者的 repo）。
- `data/` 不進版控。原始壓縮檔在 `data/raw/v4/`，衍生物在 `data/derived/`。
- **v4 壓縮檔用了 `zstd --long=27`。** 2026-11-22 實測：npm `fzstd` 在輸出約 128 MB 處開始解出壞位元組，而且不報錯。讀這批資料一律要：
  1. 用 libzstd 系的解壓（Node 22.15 以上的 `zlib.createZstdDecompress`、Python `zstandard`），窗口上限明確設成 27。libzstd 的預設上限正好是 27，實測不設也解得開；明確設定是為了不依賴預設值；
  2. 以嚴格 UTF-8 解碼（遇到無效位元組就失敗）；
  3. 對 `MANIFEST.json` 斷言每個年份的 `charts` 與 `rawBytes` 完全相等。
- **56 GB 的解壓內容不落地成檔案。** 串流處理，或直接寫進 PostgreSQL。
- **`units:build` 只重建自己的表**（`pipelines/ontology/src/units/schema.ts` 的 `OWN_TABLES`），`kg.rules`、`kg.induce_stats` 與 P2-4 的四張表會保留。它先記下下游表引用的單元身分（類別與原文；草稿表另比倪師類別），重建後逐筆比對：相同就把外鍵加回；不同（例：`v4_norm` 重新入庫讓行 id 位移、分類或 NC 改判）就移除那張下游表、以非 0 結束，並印出要重跑的指令（`induce`，或 `sources/main.ts load-drafts`；草稿在 `data/derived/sources/`，不必重付費）。新增有外鍵指向單元表的下游表，要登記在 `units/downstream.ts`，否則 build 直接擋下。
- **圖譜檔不會自己跟著 `kg` 更新。** 動過 `induce`、`render:induce`、`select:induce`、`units:build`，或事實字典之後，要重跑 `kg:compile` 再跑 `kg:check --years 1990`。字典變了卻沒重編，api 載入時會被字典摘要擋下；只改規則沒重編則不會被擋，查到的是舊規則。**api 測試用自己寫的小圖譜，看不出真檔載不進來**：換過格式或重編之後，要確認 `GET /health` 的 knowledge 是 ready。`kg:compile` 每份讀本都要排盤，約 6.5 分鐘。
- 實驗庫的資料在 Docker 的 WSL vhdx，**不在 C 槽**：本機是 `E:\Docker\DockerDesktopWSL\disk\docker_data.vhdx`（容器內 `df` 看到的 1 TB 是動態上限，不是實際空間）。`pipelines/ontology` 的磁碟守門會自己找到它（可用 `LAB_PG_VHDX` 覆寫）。
- v3.0 資料集不使用：由舊引擎產生，含 2,520 筆不存在的日期。

## 授權（公開服務，日後可能轉商用）

- 每個知識單元必須帶 `license` 與 `source` 屬性，在匯入時就標，不事後補。來源與授權對照：
  - v4 資料集的斷語：CC BY 4.0，必須有來源標註。標註有兩層：「關於」頁放作者、連結與授權全文；每一則引文旁邊放來源名稱與授權短標（一律取 `packages/contracts/src/sources.ts` 的 `sourceDisplay`／`licenseLabel`，不另寫字串）。
  - 古籍原文：公有領域。
  - 倪海廈原話（上游 `docs/tianji-ziwei/`）與任何來源中內嵌的倪師引文：CC BY-NC-SA 4.0 或未授權，**禁止商用**。
- 倪師原話必須能整層關閉（一個設定值），關閉後服務仍可運作。
- 引擎由上游 MIT 程式碼改寫，repo 內要保留上游的 MIT 版權聲明。

## 引擎

- 純函式：無 IO、無 `Date.now()`、無隨機。時間與時區換算全部在後端的引擎裡完成，前端只呈現。
- **不依賴 `iztro` 與 `lunar-javascript`**（使用者 2026-11-22 決定：安星與曆法都自己實作）。上游的命盤其實是 iztro 2.6.1 算的，上游只包了一層修正；兩者都要重寫。這兩個套件只能出現在上游 clone 裡當基準，不可加進本 repo 的任何 `package.json`。
- 曆法用資料表（農曆各年的月份大小與閏月、節氣時刻），由產生器從基準實作匯出後進版控；執行期不做天文計算。
- **上游的 `generateChart` 不是純函式。** 2026-11-22 實測：它呼叫 iztro 的 `horoscope()` 時不帶日期，虛歲（`currentAge`）、`currentDaXianIndex`、各宮的 `isCurrentDaXian` 都跟著系統時鐘變。新引擎把「現在」當參數（`asOf`），本命盤本身不含任何與現在有關的欄位。
- 在「上游口徑」設定下，輸出必須與上游引擎逐盤相同。這是重寫的驗收基準，不可為了台灣化而破壞。
- **驗收只認 `pnpm baseline diff`**（`packages/engine/baseline/`）。它在錯的系統時鐘與錯的時區下執行候選引擎，偷讀時鐘或本機時區會直接變紅。關卡分層（`calendar`、`natal@lunar`、`natal@frame`、`natal@majors`…），做完一層驗一層；整體驗收是不帶 `--suite` 的全量差分為 0。CLI 的工作目錄是 `packages/engine`，`--candidate` 要寫 `baseline/candidates/engine.ts`；寫成 `packages/engine/...` 會找不到模組。
- **檔名不可用 Windows 保留裝置名稱**（`con`、`prn`、`aux`、`nul`、`com1`–`9`、`lpt1`–`9`，不論副檔名）：Node 寫得出來，git 卻加不進去（2026-11-22 實測 `aux.ts`）。`packages/engine/test/repo-filenames.test.ts` 會擋。
- `golden-manifest.json` 是基準，進版控，**不可手改**。只有上游或它的相依版本變了才重建（`pnpm baseline build`），重建的 commit 要說明哪些分片的摘要變了、為什麼。改了差分工具本身，先跑 `pnpm baseline self-test`。
- 要驗收的行為還沒有關卡（流年、格局、農曆輸入…）時，**先在 `baseline/suites.ts` 加項目並重建基準，再寫實作**。沒有關卡的移植不算完成。
- 星曜、宮名、亮度等列舉以 `baseline/upstream-inventory.json`（上游實際輸出過的值）為準，不憑記憶列。
- 台灣化只能是**具名設定**（台灣城市、台灣日光節約時間、民國年、宮名慣用語）。不可改動安星與四化規則。
- 星曜、宮位、亮度、四化、主題等列舉只有一個決定點（`packages/domain`），其餘一律從那裡取，不手寫字面值。

## 簡轉繁

- 資料與 UI 文字的轉換要有術語保護表，並用正反例測試守住。逐字轉換會出錯的字至少包含：干（天干，不是「幹」「乾」）、斗（斗數，不是「鬥」）、咸（咸池，不是「鹹」）、后、里、历、云、发、钟、台。
- 轉換規則只有一個決定點：`@ziwei/zh` 的 `toTraditional`（opencc-js 的字表＋台灣異體字表，加上 `protected-terms.ts`），資料管線與 UI 共用。v4 實測還有兩個量最大的易錯字：凶（逐字會變「兇」，約 960 萬次）、丑（地支，逐字會變「醜」）。
- **輸入必須是簡體。** 繁體文字送進去會被誤轉（「紫微斗數」→「紫微鬥數」）。古籍、倪師繁體原文不可經過它。
- 不做詞彙層轉換（OpenCC 的 twp）：實測 v4 裡它多改的 268 行全是改壞（對象→物件、類型→型別）。
- OpenCC 對不認得的字原樣通過，輸出不保證沒有殘留簡體字。

## LLM

- 一律經使用者自架的 LiteLLM：官方 `@anthropic-ai/sdk`，`baseURL` 指向閘道根網址。不用 OpenAI 相容介面，產品與管線都沒有例外。
- SDK 的 `maxRetries` 設 0：重試會讓同一次呼叫計費多次而額度帳本只記一筆。是否重試由 LiteLLM 與上層決定。
- 模型名稱是 LiteLLM 的別名，從設定取，不寫進程式碼字面值。金鑰不進版控。
- 請求追蹤用回應標頭 `x-litellm-call-id`（經 LiteLLM 時 SDK 的 request id 是空的，參照專案已實測）。
- **閘道的錯誤訊息不可原樣寫進 log 或回給前端。** 2026-11-22 實測：401 的訊息會帶出金鑰片段與金鑰雜湊。只取 HTTP 狀態、`error.type`、`error.code` 來分類。實測到的對應：金鑰無效是 401 `token_not_found_in_db`；模型不在這把 key 的允許清單是 403 `key_model_access_denied`；請求不合法是 400 `invalid_request_error`。
- **閘道對「最後一則是 `tool_result`」的請求，會收齊整段才送出**（2026-11-24 實測，其他請求都是逐段送）。看到 AI 文字整段湧出，先用 `packages/agent` 的「文字串流時間」smoke 確認是不是閘道造成的，不要在 repo 裡做假的分段來掩蓋。
- **不要在 shell 用 `. ./.env` 載入設定再跑 api 或 smoke。** `LLM_PRICE_TABLE` 是 JSON，shell 會改壞引號，而 `process.loadEnvFile` 不覆寫已存在的變數，結果 AI 端點回 503 `ai_unavailable`（2026-11-24 實測）。直接跑，讓程式自己讀 `.env`。
- **串流回應沒有 `x-litellm-response-cost` 標頭**（非串流才有）。串流的花費要用回應裡的 `usage` 自己算，不可把缺標頭當成 0 元。
- `claude-sonnet-5-5` 不接受強制的 `tool_choice`（`any`／指定工具都回 400）。要模型一定呼叫工具，用 `auto` 加提示詞，並在工具上設 `strict: true`。
- 多輪工具呼叫時，上一輪回應的 `content` 要整個原樣放回 `messages`（包含 thinking 區塊），不可只取文字。
- **「在畫面上放東西」的工具要排在解讀文字之前，不可要求模型「先寫完文字、最後才呼叫」。** 2026-11-24 實測（`claude-sonnet-5-5`、小結卡工具）：提示詞要求先寫解讀再出卡時，4 次裡 4 次都只出卡、解讀只剩 23–47 字；改成「先出卡、再用自己的話解讀」後 5 次都有 545–687 字。
- **陣列上限給多少，模型就塞多少。** 同一次實測：引文上限 8 則時每次都交 8 則（還交過 10 則被退回，多花一次呼叫）；上限要照畫面放得下的量訂，並在工具說明裡寫「挑最關鍵的」。strict 定義管不到陣列與字串長度，上限由 `@ziwei/contracts` 的 zod 在執行時把關。數量要硬上限時，送給模型的 schema 不用陣列，改用編號欄位物件（`p1`…`pN`，前 min 個必填、`additionalProperties: false`），收到再轉回陣列（P7-W7b 實測：陣列形式下 18 段有 1 段交了 4 個要點被退回；作法見 `apps/api/src/overview/prompt.ts`）。
- AI 的解讀必須以圖譜查到的單元為依據並帶出處；查不到就說查不到，不可自行補斷語。

## AG-UI

以下都是 2026-11-22 在 `@ag-ui/core`／`client`／`encoder` 1.0.5、NestJS 12.6、Chrome 158 下實測到的。規格以官方 repo 的 `spec/1.0/` 為準，不憑記憶寫事件欄位。

- **對話紀錄以後端為準。** 後端保存 Claude 原生格式的訊息（含 thinking 區塊）；前端送來的 `messages` 只取兩種：新的 user 訊息（以 id 去重）、前端工具的 tool 訊息。不採信前端送回的 assistant 內容。
- **AI 指盤一律做成後端工具，執行時改共享狀態並送 `STATE_DELTA`**（聚焦宮位、四化路徑、三方四正、時間層）；小結卡不是共享狀態，走 `ACTIVITY_SNAPSHOT`（見下）。不做成前端工具：規格規定前端工具的結果只能跨輪帶回，AI 一呼叫這一輪就得結束；使用者在兩輪之間重整頁面，後端就卡在等結果。前端工具只留給真的需要瀏覽器回傳資料的情況。
- **反問**是後端的 `ask_user` 工具：這一輪以 `RUN_FINISHED` 的 `outcome: {type: "interrupt", interrupts}` 結束，不對前端送這個工具的 `TOOL_CALL_*` 事件。續跑時答案在 `RunAgentInput.resume`，轉成那個 `tool_use` 的 `tool_result`。
- 沒被回答的中斷不可當成放棄，也不可以成功結束：原樣再送一次中斷，對話紀錄不動。官方 client 會先擋下沒帶 `resume` 的請求，但後端仍要自己守（繞過 client 直接打端點時實測過）。
- 前端送來的 `state` 是跨信任邊界的輸入：逐欄驗證，有改動就送 `STATE_SNAPSHOT` 讓前端對齊。state 裡放命盤的 id，不放命盤內容，也不放任何機密（它每一輪都會往返）。
- `RUN_ERROR` 的 `message` 用固定文案、`code` 放分類結果；不放閘道的原始訊息（見「LLM」一節）。輸入不合法是 HTTP 400、不開串流。
- 契約測試兩道都要，缺一不可：官方 JSON Schema 驗形狀（多一個欄位就不合格），`@ag-ui/client` 的 `verifyEvents` 驗順序（少送一個 `*_END` 只有它抓得到）。
- **取消在 client 端長得像錯誤**：`abortRun()` 之後 `onRunErrorEvent` 會被呼叫，`code` 是 `"abort"`。畫面不可把它當錯誤顯示。
- 後端以 `res.on("close")` 且 `!res.writableEnded` 判斷前端斷線，把 `AbortSignal` 傳給 SDK 的 `messages.stream()`。斷線後不送任何事件，半截的 assistant 訊息不寫進送給 Claude 的對話紀錄。
- 閘道連線是 HTTP/2：取消只重置那一條串流，socket 留在連線池。**別用「socket 有沒有關」判斷取消是否生效**（實測關閉次數是 0）；對的訊號是該請求在 undici 層以 `AbortError` 結束。
- `@ag-ui/client` 把 `rxjs` 釘死在 7.8.1。workspace 要用同一版（pnpm `overrides`），否則會裝出兩份 rxjs，型別互不相容。
- 用量換算：Claude 把快取讀寫列在 `input_tokens` 旁邊，AG-UI 的 `inputTokens` 要求含快取，要加回去。沒回報的欄位保持缺席，不補 0。
- **卡片類的結構化內容走 `ACTIVITY_SNAPSHOT`**（工具回傳 `activity`，迴圈負責送；`activityType: "a2ui-surface"`，內容是 A2UI v1.0 的操作）。activity 只給畫面：不進送給 Claude 的紀錄、前端也不送回來，所以後端要另外保存（`AgentRunResult.activities`），重整後才還原得出來。事件本身不可加欄位，資料一律放 `content` 裡。
- **A2UI 只當線上格式，渲染器自己寫**（使用者 2026-11-24 決定）。實測 `@a2ui/react` 0.15.0：延遲載入的 chunk 88 KB gzip（門檻 60），一定帶進 lit；它沒有 v1.0 的進入點，只能拿 v0.9 的渲染器吃 v1.0 訊息，官方沒有承諾；元件名稱不在 catalog 時完全靜默（不丟錯、不回報）。所以元件名稱與屬性要在後端送出前、前端渲染前各驗一次。A2UI 的 action 在本專案只有兩種：純前端改盤面狀態，或變成使用者的下一句話；不做送回 agent 的 action。

## 前端（Astryx）

以下都是 2026-11-22 在 Astryx 0.7.17、React 19.3、Vite 8.3、TypeScript 7.0 下實測到的。

- **只用 pnpm。** 同一組套件用 npm 安裝時漏裝了 `tslib`，`astryx theme build` 直接失敗；pnpm 沒有這個問題。
- **`vite` 開發伺服器只聽 `::1`**（2026-11-24 實測）：開 `http://localhost:<port>`，用 `127.0.0.1` 會連不上、看起來像沒啟動。代理目標可用 `ZIWEI_API_TARGET` 改指向本機部署（`http://127.0.0.1:8080/api`），3100 被占用時仍能用真 API 看畫面。背景起的 vite 收工時用埠號查程序確認真的關了。
- **Claude in Chrome 連不到本機的 vite**（2026-11-25 實測：`localhost` 與 `[::1]` 都是錯誤頁，同一時間 curl 回 200）。看畫面改用 `apps/web` 下的 headless Playwright 腳本；腳本放 scratchpad 或用完刪掉，不留在 `apps/web/`。
- 查元件 API 用 `pnpm exec astryx component <名稱> --dense`，查設定用 `pnpm exec astryx docs <主題>`。不要憑記憶寫 props。
- 元件從各自的進入點 import（`@astryxdesign/core/Button`），不從套件根目錄。
- 樣式走它的「Plain CSS」路徑：全域 CSS 引入 `reset.css` 與 `astryx.css` 即可，不需要 StyleX 的編譯外掛。自己畫的東西（命盤）用一般 CSS，顏色、間距、動畫時間一律取 Astryx 的 CSS 變數（`--color-*`、`--spacing-*`、`--duration-*`、`--ease-*`），不寫死數值。
- 主題放 `src/themes/<slug>/`：`defineTheme({extends: neutralTheme, ...})` → `astryx theme build` → `astryx theme add`。產生的 `astryx-themes.ts` 不手改。**升級 Astryx 後每個自訂主題都要重建。**`theme add` 要有同名的 `*Theme.doc.mjs` 描述檔；換掉主題時舊主題在 `astryx-themes.ts` 的紀錄會擋住它，要先刪掉那個產生檔再 add（P6-W2 實測，0.7.17）。
- `astryx init` 會在執行目錄寫入 `AGENTS.md`（一段有起訖標記的速查表）與 `GEMINI.md`。只在 `apps/web` 裡執行，不要在 repo 根目錄執行，否則會動到本檔；`GEMINI.md` 刪掉。
- pnpm 預設會擋下 `@astryxdesign/core` 的安裝腳本。不放行也能建置與執行。
- 主題指定的字型 Figtree 只有名稱、沒有載入，也不含中文。繁體中文字型要自己設定。
- **不用 npm 的 `shaders` 套件（shaders.com）。** 2026-11-24 實測 4.0.7：只用一個效果也有約 300 KB gzip 的固定底座（每多一個效果只加 1–5 KB），只支援 WebGPU，沒有 WebGPU 時靜默不畫，而且預設取樣向 shaders.com 回報遙測。畫面特效一律是 `apps/web/src/fx/` 裡自己寫的 WebGL2 小 shader（使用者決定），以延遲載入的 chunk 提供，並由能力閘門把關（WebGL2 可用、沒有開「減少動態效果」與省流量）；閘門不成立時不可下載那個 chunk，畫面要以靜態的 SVG／CSS 完整呈現。
- **測試不可用 CSS class 當選擇器**（含 `.astryx-*` 與 `[class*=…]`）。順序是 ARIA role 加名稱優先，其次 `data-testid`；識別字串只有一個決定點 `apps/web/src/testids.ts`（元件、vitest、e2e 共用），元素的狀態用語意 `data-*`。`apps/web/test/selector-contract.test.ts` 會擋。視覺翻修可以改 class 與 DOM 結構，不可改 testid 的值與那些 `data-*`。
- **四條 CSS 陷阱由 `apps/web/test/css-contract.test.ts` 擋**（P7-W11c、P8 W1-2、W1-5 實測）：① 有捲動的容器一定要是定位元素，否則裡面 `.visually-hidden` 的包含塊跑到外面，把整頁撐出幾千 px 空白；② 不可替 `.astryx-*` 寫 `::after`／`::before`：觸控裝置上 Astryx 用它畫 44px 熱區，疊上去的樣式會被置中位移帶走（只在觸控壞，桌機看不出來）；③ 解讀欄裡只有 `.talk-panel` 可以捲動，欄、對話紀錄、總覽、卡片再捲就是兩條捲動條或輸入框被捲走。④ 解讀欄字級靠重新指派 Astryx 的字級 token：只改 `--font-size-*` 不夠，`--text-*-size` 在主題根上已算成定值，每一階都要整組重宣告（清單取自 `astryx.css`，升級後新增的 token 也要補）。
- **子 agent 對自己的程式跑 e2e 用 `vite preview`（proxy 到本機部署），不用 vite dev**：dev 模式的 StrictMode 會讓排盤 effect 跑兩次，每支測試都多一個 `ERR_ABORTED POST /api/charts/compute`，會被誤判成回歸（P8 W1-2 實測）。
- **Astryx 的 `LayoutPanel resizable` 不畫把手**，要自己放 `ResizeHandle`；在 `Layout height="auto"` 下它的 `height: 100%` 找不到有高度的父層，把手與熱區高度是 0、拖不動，要補 `align-self: stretch`。它的按兩下預設是收合，本專案覆寫成回預設寬（P8 W1-6 實測，0.7.17）。
- **Astryx `BottomSheet` 的螢幕鍵盤處理只在 `height="tall"` 生效**；本專案用字串高度，鍵盤避讓是自己量 `visualViewport`（`useKeyboardInset`）。沒有真機驗證過（P8 W2-1）。
- **Astryx 停用的輸入框在根與輸入區各疊一層 `opacity`（0.5–0.6）**：裡面的說明字即使用次要字色，等效對比也只剩亮 1.96／暗 2.54（P8 W3-2a 實測，0.7.17）。axe 對這種疊層多半回 incomplete、不報違規；停用狀態要顯示的字要自己把兩層 opacity 設回 1 再量。
- **Playwright 的 `toBeVisible()` 不看捲動位置**：元素被捲出捲動容器的可視範圍仍算 visible。要驗「使用者看得到」就量 bounding box 落在容器可視範圍內（P8 W2-1 實測：點宮後宮位詳情在半高 sheet 外，`toBeVisible` 照樣過）。
- **命盤頁「兩欄 vs sheet」的斷點只有一個決定點** `apps/web/src/chart/layout-query.ts`（寬 > 60rem，或寬 > 48rem 且橫向且高 ≥ 37.5rem）。CSS 讀不到 TS 常數，樣式檔裡的版面 `@media` 要逐字寫同一串；`test/layout-breakpoint.test.ts` 會擋只改一邊（它守不到完全不含 60rem 的新斷點，新增版面斷點時自己對齊）。
- 手寫樣式依責任分檔，放 `apps/web/src/styles/`，`index.css` 只負責 import；改哪個畫面就動哪個檔，不要把規則加回 `index.css`。
- **語義在 SVG，裝飾在 shader。** 四化線、三方四正、AI 註記編號這些「看了才懂盤」的東西不可只存在於 canvas 裡。

## 帳號與個資

- 帳號是使用者名稱加密碼，不收 email，因此**沒有自助重設密碼**；重設由管理員執行。
- 新帳號的 AI 額度是 0，管理員核可後才開放。未核可帳號呼叫 AI 端點必須被拒絕。
- 出生資料與對話紀錄是個資：使用者要能刪除單筆、清空、刪除帳號（連帶刪除全部資料）。

## 部署

- 本機部署用 `deploy/compose.yml`（`pnpm deploy:local:up`）。遠端是 GitHub 上的公開 repo（origin）：推送只在每一波結束、主線重跑過基準之後；force push 與改寫已推送的歷史要先問使用者。repo 是公開的：內網位址、tailnet 位址、email、本機使用者目錄不寫進任何追蹤檔。
- **本專案不自帶反向代理**（使用者 2026-11-28 決定）：ziwei 部署成單一 HTTP 服務，api 同時送前端靜態檔與 `/api`。TLS、主機名路由、對外通道都歸 homelab 的 Caddy，接法照 homelab README 的「接入應用」契約（homelab 擁有的 `app-ziwei` 網路、固定容器名 `ziwei-api`）。不要在 `deploy/` 裡再加 Caddy、nginx 這類代理容器。
- **API 放在反向代理後面時，一定要設 `APP_TRUST_PROXY`。** 不設的話，所有人看起來都是代理的位址，速率限制會變成全站共用一個額度（P5-1 實測）。
- **臨時帳號的密碼不要經 PowerShell 管線餵給 cli**：P7-W9b 實測密碼被改壞、建出來的帳號登不進去，只能用 SQL 刪。用 Bash 的 heredoc 或讓腳本自己產生並直接呼叫 api。
- **開發庫（127.0.0.1:54330 的 `ziwei`）是共用的**：在一個 worktree 套了新 migration，其他程式碼較舊的 api（主工作樹或別的 worktree）會以「資料庫比程式新」拒絕啟動（P7-W7a 實測）。平行的子 agent 要試新 migration 就另建臨時資料庫，用完刪掉；整合測試本來就各用自己的 `ziwei_test_*`。
- **e2e**：`pnpm e2e` 對著本機部署跑（要先 `deploy:local:up`），要設 `E2E_ADMIN_PASSWORD_FILE`（密碼檔的**絕對路徑**，不放密碼本身；相對路徑會從 `apps/web` 解析、找不到檔，P8 W3-3 實測）。它會真的註冊帳號；註冊每個 IP 每小時限 10 次，一小時內重跑到第 6 次會被擋。排盤（含農曆年表）每個 IP 每分鐘限 60 次：手動打過限流探針後至少等一分鐘再跑 e2e，否則 a1、b 會停在「太頻繁」（P8 W0-4 實測）。它也會呼叫真閘道、會花錢。e2e 裡直接用 `fetch` 改狀態（刪帳號、刪盤）之前，要先等頁面自己的載入請求回來，否則那些請求會在刪除後才到、回 401。
- **子 agent 為了看畫面而註冊的臨時帳號，用完要自己刪**（照 e2e `e` 的刪帳號流程，或本機部署庫 `delete from users where username like '<前綴>%'`，外鍵都是 cascade／set null），並在回報寫刪了幾個。它們會吃掉同一小時的註冊額度（每 IP 10 次），讓接著跑的 e2e 被擋（P8 W2-2 實測留下 8 個）。
- **api 不可以回 3xx**（`redirect()`、`res.redirect`、`@Redirect` 都不行）：前端以 `redirect: 'manual'` 收到轉址，就判定為 Cloudflare Access 過期，顯示「請重新整理」（`apps/web/src/api/client.ts` 的 `gate-redirect`）。api 自己一轉址，這個判斷就會誤報（P8 W0-5）。
- 在 Windows 的 cmd 給使用者 ssh 指令時，遠端指令要用**雙引號**：cmd 不認單引號，整串會連引號一起送過去，被遠端當成一個檔名（P8 W0-5 實測 `create-admin.sh`）。
- SSE 經過代理不可以被緩衝：homelab Caddy 的 ziwei 區塊要設 `flush_interval -1`，而且不可 `import compress`（靜態檔由 api 送預壓縮檔）。量串流時要看文字事件的到達時間分佈，不能只看第一個事件到了沒有。

## 健康內容

- 使用者決定保留疾厄宮與健康相關斷語。「僅供參考、非醫療建議」的聲明有兩處，缺一不可：AI 的系統提示，以及「關於」頁（`/about`）。
- 使用者 2026-11-24 決定（自用、不商用）：聲明與警語不放在操作畫面上，全部集中在「關於」頁——健康聲明、資料集的 CC BY 標註、倪師非商用聲明、引擎的 MIT 版權聲明、一般免責。**日後若轉商用或公開給不特定人使用，這條要重評。**
- 命盤總覽的健康段不放聲明文字（使用者 2026-11-25 決定），改由系統提示管內容：不寫疾病診斷、不給用藥或就醫建議，只談體質傾向與該留意的方向。對話裡 AI 談健康時的規則照舊。
