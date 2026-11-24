# 現況

> **新 session 從這裡開始。**
> 要做什麼 → PRD.md｜怎麼做 → ARCHITECTURE.md｜接下來 → ROADMAP.md

**最後更新：2026-11-24**

## §0 接手速覽

- **交接狀態**：P0–P5 完成，使用者 2026-11-24 審過。**P6（前端大翻修）進行中**：使用者審完認為現行畫面（方向「預報圖」）太醜、文字太多、像後台，整個換掉視覺世界與 layout，只保留命盤 4×4 十二宮的格式。**階段 0–2 已完成並提交**（規則改寫、風格選定為水墨宣紙、四個探針、測試與樣式解耦）；W1c、W2、W3a ✅；W6 ✅ 在分支 `p6-w6`（等 W7 一起合）；W3b、W4、W5 各在獨立 worktree 🔄（`testids.ts` 各自只在檔尾 `// P6-Wx` 段新增，合併由主線做；看畫面用 `ZIWEI_API_TARGET=http://127.0.0.1:8080/api` 代理到本機部署）；派工單在「P6 工作包」一節，由 Opus 主線派工。接手只要讀那一節。
- **審查時機**（使用者 2026-11-23）：P2 到 P5 全部做完、在本機部署起來之後才審查一次，PHASE 之間不停。上 homelab 正式服要等穩定，由使用者決定時間。需要使用者決定的事先採保守預設，累積在下面的「待審」清單。新引擎不依賴 iztro 與 lunar-javascript，在上游口徑下與上游逐盤相同（本命盤、時間層、格局、農曆輸入、真太陽時）；台灣口徑（民國年、宮名慣用語、台灣日光節約、縣市經緯度、`chartFromBirth` 入口）以邊界案例測試守住。
- **這一輪定案的兩件事**（使用者 2026-11-22 決定，細節在 ARCHITECTURE.md 的技術決策表）：
  1. 引擎連 iztro 的安星與曆法一起重寫，不依賴 iztro 與 lunar-javascript。
  2. AI 指盤做成後端工具加共享狀態，不用 AG-UI 的前端工具。
- **驗證基準**：
  - v4 資料集：77 個年份檔 SHA256 全數通過；674,976 張盤、解壓 56,577,041,818 bytes，與 `MANIFEST.json` 完全相等。
  - 全量去重：442,420,554 行 → 996,321 行不重複；扣掉 961,187 行樣板句變體後剩 **35,134 行、1,907,349 字**。不重複行數在 1950–2009 年每年新增約 1.5 萬行，2010 年起每年不到 100 行。
  - 上游引擎（Node 26.13.1）：26 支回歸測試逐支執行，26 通過、0 失敗。
  - 引擎整體驗收（2026-11-23，主線）：不帶 `--suite` 全量差分 2,895,762 筆、231 個分片不一致 0、未覆蓋無（55 秒）；`pnpm test` 313/313；`self-test` 9/9。
  - 引擎差分基準（上游 `39c0abd3`、iztro 2.6.1、lunar-javascript 1.7.7；以下為最初 14 個關卡，之後加了 `horoscope` 200,000 筆、`patterns` 674,976 筆、`lunar-input` 165,888 筆）：`natal` 674,976 筆（與資料集 MANIFEST 的張數相等），另有 8 個分層視角各 674,976 筆；`calendar` 880,968 筆；`true-solar` 200,000 筆；`natal-leap` 58,752 筆（其中 72 筆上游丟出例外）；`natal-wide` 29,378 筆；`as-of` 10,824 筆。快速模式（`--sample`）的 `natal` 是 7,007 筆。重建 `calendar` 與 `true-solar` 後 `golden-manifest.json` 逐位元組相同。
  - 差分工具自我檢查（`pnpm baseline self-test`）：6 通過、0 失敗。上游對上游 69,739 筆全部相同；拿掉一顆星時只有 `natal/1990` 第 3880 筆變紅，並指出是 `palaces[0].stars`；偷讀系統時鐘被假時鐘抓到（91 筆，`currentAge` 上游 38、候選 10）；只做完曆法的引擎過得了 `natal@lunar`、過不了其他關卡；少實作的項目會讓差分失敗並列為未覆蓋。
  - P6 開工基準（2026-11-24，HEAD `122747b`）：`pnpm test` 929 過 8 跳過、web 92/92、typecheck 0 錯；web 建置 gzip：入口 115.72 KB、命盤頁 41.74、排盤頁 81.65、帳號頁 9.39、CSS 107.44。P6-P2、P6-P3 之後是 956 過 9 跳過（多的 27 項：activity 7、小結卡 20）。
  - 上游引擎的速度：單執行緒每張盤約 20 毫秒，輸出約 8 KB。
  - AG-UI 探針（`@ag-ui/*` 1.0.5、NestJS 12.6、`claude-sonnet-5-5`）：Node 端 13 個情境 13 通過；16 個 run 共 415 個事件、17 種事件型別全數通過官方 JSON Schema，15 個完整的 run 通過順序檢查。在轉接器注入兩個錯誤（多一個欄位、漏送 `TOOL_CALL_END`）時，兩道檢查各自在正確的事件上變紅。Chrome 158 實跑串流、前端工具、反問續跑、取消四個情境皆通過，console 0 筆錯誤與警告。
  - 取消：前端中止後 4 毫秒內 SDK 丟出 `APIUserAbortError`，之後收到 0 個事件；該請求在 undici 層以 `AbortError` 結束。閘道連線是 HTTP/2，socket 關閉次數是 0。
  - 實驗資料庫：PostgreSQL 17.12、pgvector 0.8.7，`127.0.0.1:54329`。
  - LiteLLM（`@anthropic-ai/sdk` 1.12.0）：9 項通過、0 失敗。
  - Astryx 0.7.17（React 19.3、Vite 8.3、pnpm）：型別檢查與正式建置通過，一整輪互動的 console 是 0 筆錯誤與警告。
- **下一步**：① 照「P6 工作包」的派工單往下派：W1c、W2、W3a ✅ → W3b／W4／W5 → W3b／W4／W5（可平行）→ W8；W6 → W7 連著做；最後 W9。② e2e 的管理員是 `e2eadmin2`，密碼檔在 `data/derived/e2e/admin-password.txt`（使用者 2026-11-24 授權自建，上線前會全部清掉）。③ P0–P5 留下的待決事項不變：是否修辛年以外九個年干的【经典出处】星序（4,256 份兩行對調）；LiteLLM 工具結果後整段送出要使用者在閘道端查；上 homelab 正式服由使用者決定。
- **待審（2026-11-24 使用者已審）**：① 亮度改顯示 v4 表（畫面與 AI 讀盤共用 contracts 的 `DISPLAYED_BRIGHTNESS_TABLE`；代價是只有十四主星標亮度）；②–⑭ 照預設：168 矩陣整段算 NC、507 份草稿維持 pending（關閉倪師層時 mixed 單元整句移除）、不匯入維基文庫、歸納門檻不動、「預報圖」設計方向保留、選句上限在過濾前算、倪師層預設 off、頁尾倪師聲明照常顯示、出處卡最多 8 則、圖譜不可用時停用 AI、出處字串已收斂、重整不恢復出處卡、`/auth/session` 與 `/me` 並存。
- **動手前只要讀**：`AGENTS.md` 全文；做引擎加讀 ARCHITECTURE.md 的「引擎」一節與 `packages/engine/baseline/cli.ts` 的檔頭；做 AG-UI 加讀「AI 互動」一節。

## P1 結案摘要

✅ P1-1 到 P1-14 全部完成並驗證（使用者 2026-11-23 審查通過）。每一包的範圍、探針與決策理由在各自的 commit message。之後改引擎仍適用的規則：
- 上游 clone 唯讀。不可加 iztro 與 lunar-javascript 相依，不可手改 `golden-manifest.json`。除了 `candidates/engine.ts`，`baseline/` 只有在「先加關卡」時才可改。
- 驗收只認不帶 `--suite` 的全量差分：不一致 0、未覆蓋無。不可用 `--allow-missing` 或縮小 `--shard` 讓它過。主線收到回報後自己重跑，才 commit。
- 新行為沒有關卡就先加關卡（`suites.ts`＋`upstream.ts`＋重建基準＋self-test），再實作。

## P2 工作包

規則同 P1：一包一列、主線自己重跑驗收才 commit、子 agent 的完整輸出寫進 scratchpad 的報告檔。另外：
- 離線管線住 `pipelines/ontology`，執行期程式不可 import 它（ARCHITECTURE「分層」第 4 條）。
- 讀 v4 一律照 AGENTS.md「上游與資料」：libzstd、`windowLogMax` 明確設 27、嚴格 UTF-8、逐年對 `MANIFEST.json` 斷言 `charts` 與 `rawBytes`。解壓內容不落地。
- 實驗庫是 `docker-compose.lab.yml`（`127.0.0.1:54329`，密碼在 `.env`）。連線字串與密碼不寫進程式碼、不寫進 log。
- 每個知識單元在匯入時就帶 `license` 與 `source`。

| 編號 | 狀態 | 範圍 | 可改的檔案 | 驗收（預期結果） |
|---|---|---|---|---|
| P2-1 | ✅ 完成並驗證 | 簡轉繁的唯一決定點 `@ziwei/zh`：opencc-js 1.4.2 的字表＋台灣異體字表，不做詞彙層；術語保護表 55 筆（fix＝不保護會轉錯、pin＝釘住 OpenCC 已對的），每筆都有正反例。domain 對照：350 筆上游名轉換後等於繁體名，例外 1 筆（單字地支「丑」）；P1 人工轉的格局名與條件標籤 0 筆要修 | `packages/zh/**`、`packages/engine/test/zh-names.test.ts` | 主線：`pnpm test` 489/489；typecheck 0；全量差分 2,895,762 筆不一致 0；探針（拿掉「斗」、拿掉「凶」）各自只紅在該字，死條目檢查會紅 |
| P2-2 | ✅ 完成並驗證 | `pipelines/ontology`（`pnpm --filter @ziwei/ontology-pipeline v4 load｜verify｜status`）。原樣 `v4_raw.charts`（一盤一列，13 主題欄，lz4）；正規化 `v4_norm.lines`（只以 `\n` 切、不 trim，996,322 行）＋`readings`（盤×主題→行 id `int[]`＋原文 SHA-256）＋`charts`；兩個 schema 都有 `sources`（授權、來源）與 `COMMENT`。一年一個 transaction，可續跑。`t` 是 UTF-16 單元數。`lines.id` 跨全量重載不穩定，穩定參照用 `sha256` | `pipelines/ontology/**`、根目錄 `vitest.config.ts` | 主線：全量 `verify` 25 項全過（177 秒）：674,976 盤、8,774,688 讀本、普查口徑 996,321／442,420,554、全量重組雜湊相等；`--years 2026` 20 過 5 SKIP。探針改一個字只紅那一讀本。入庫 453 秒（10 workers），占用 47.3 GiB。`pnpm test` 524/524 |
| P2-3a | ✅ 完成並驗證 | 主線派的分析包，設計已寫進 ARCHITECTURE「知識圖譜」：單元＝行，再拆成樣板＋槽位；條件鍵＝事實名稱的 DNF，執行期用整數 id。實測：996,321 行 → 6,101 個樣板，非渲染行 35,135；渲染類的槽位全由引擎事實決定（同坐行全量 4,977,786 筆相同）；1/8 抽樣歸納、留出驗證，加權 90.4% 規則零誤差，端到端 98.5% 讀本集合相等；查詢原型單主題 p99 0.076 ms | 只寫 scratchpad | 主線抽查：v4 寫「七杀（落陷）」的盤（命宮在卯，與武曲同宮），引擎是「廟」，亮度表確實不同 |
| P2-3b | ✅ 完成並驗證 | 事實層 `@ziwei/knowledge` 的 `facts`：命盤加 asOf 轉成整數事實 id，字典 92,146 個事實（P2-3d1 後為 92,158），數量與雜湊由測試釘住。v4 亮度表由 `pipelines/ontology/src/derive/v4-brightness.ts` 從入庫資料反推（`--check` 守著），主星 168 格每格單值；粗分與引擎差 34 格、7 級差 66 格，輔星在 v4 從不帶亮度。「闲」放在 domain 的 `BRIGHTNESSES_DATASET_ONLY`，不併進引擎用的七級。13 個主題對應宮位的列舉 `TOPICS` 也放 domain。另外全量確認了三個 v4 口徑：煞星累计＝不含天空的六煞、N≥4 才出現；殺星最集中＝七煞加化忌星；應期行寫成「命宫宫」 | `packages/knowledge/**`、`packages/domain/src/{misc,palaces}.ts`、`packages/engine/src/index.ts`、`pipelines/ontology/src/derive/**` | 主線：`verify-render.ts` 全量 327 秒，只用整數事實渲染，同坐行 5,972,638 與三方四正行 35,098,752 都逐字相等（空宮借星首次全量驗證）；`v4-brightness --check` 逐位元組相同；抽取 13 主題 p99 0.187 ms；引擎差分 2,895,762 不一致 0；`pnpm test` 602/602。探針（改亮度一格紅 248,310 行，全在該格；拿掉借宮後空宮相關變紅）。**未驗**：格局事實 `g.*` 沒對 v4 驗；宮內星序寫在驗證腳本，不在 knowledge |
| P2-3c | ✅ 完成並驗證 | 實驗庫 schema `kg`，用 `pnpm --filter @ziwei/ontology-pipeline units:build｜units:verify` 建表與驗證，共 996,322 個單元，一行一個；樣板 6,101 個（另有空行 1 個）。非同坐的 35,135 行分成渲染 29,472、內容 5,152、結構 510、空行 1。每個單元都帶授權、來源、`nc`，以及簡體與繁體兩份文字。168 矩陣的歸屬由 `nc.ts` 的 `NC_BLOCKS` 一處決定，因歸屬而標 NC 的有 355 行。結構單元的依附關係由全量讀本共現算出 | `pipelines/ontology/src/units/**` | 主線：`units:verify` 21/21（44 秒）；全量逆向還原 996,322 相等；nc pure 5,275、mixed 1,318；殘留簡體 0；pipelines 測試 94/94。探針（拿掉「非倪师断法」的排除、刪一筆 license）各自只紅在 #25796。**未驗**：結構單元的反方向（依附對象出現時，結構單元一定也出現） |
| P2-3d | ✅ 完成並驗證 | 全量歸納。d1 內容規則（`kg.rules`）；d2a 否定事實、結構規則、`units:build` 只重建自己的表；d2b 渲染書與渲染器（`packages/knowledge/src/render/`，程式內不寫中文）；d2c 補完：選句模型改通用版（每成員各自上限、精確宇集、依附規則），事實字典 93,394（新增 shamax/huabranch/cur/luma/makong 等衍生事實），渲染書 v2（產生器可帶 `select`、`selectInList`）。執行順序：`render:induce` → `select:induce` → 兩個 verify | `pipelines/ontology/src/{induce,units}/**`、`packages/zh`、`packages/knowledge/src/{facts,render}/**` | 主線（d2c 後重跑）：`render:verify` 118,587,453 行未覆蓋 0、不一致／誤判／漏判 0，384 家族全綠（172 秒）；`select:verify` 144/144 全量相等（內容單元 117/117）；`induce:verify` PASS 9,970 對、摘要 `b56913db…`；`units:verify` 27/27、`4ce1230a…`；`pnpm test` 866 過 7 跳過、web 85。agent 探針：卷二條次序對調只紅該組 4 成員；辅弼两行條件對調只紅 1308／1309。**未驗**：繁體渲染；43 條自然條件全量精確但留出有誤差（疑似湊出）；入庙旺命、落陷坐命是長串否定合取 |
| P2-3e | ✅ 完成並驗證 | `kg:compile` 把 kg 與讀本版面編成 `data/derived/knowledge/knowledge-graph.bin`（決定性，內含事實字典摘要，不符就拒絕載入）；`@ziwei/knowledge` 的 `graph/`：`loadGraph(bytes)`＋單主題查詢，整份讀本從零推出（內容規則、結構依附、渲染、選句、〔词义〕），倪師層一個值 `niLayer`。`kg:check --years` 抽樣端到端 | `packages/knowledge/src/graph/**`、`pipelines/ontology/src/compile/**` | 主線：編譯兩次 sha256 同為 `a11a3e2d…`，6,074,439 位元組、載入 74 ms；1990 年 113,880 讀本集合相等、誤判漏判 0；10,000 盤×13 主題 p99 0.473 ms（關閉 0.484，max 1.37）；繁體分段≠整行 0／1,540,643；關閉倪師層 NC 殘留 0、非子集 0、新增孤立結構行 0；`pnpm test` 883 過 7 跳過、web 85。探針：改壞 u2393/career 只紅它（漏判 360）。**未驗**：次序只有 1.4% 讀本完全相同（→ P2-3e2）；去倪師版本換上路徑只有單元測試（草稿全 pending） |
| P2-3e2 | ✅ 完成並驗證 | 讀本版面照 v4 組版：版面節點加佔位條件（三方四正依落宮掛區塊、四化行依化星與角色宮），重複行照資料集輸出（`Reading.items` 可重複，呼叫端同鍵取第一個）；圖譜格式 `ziwei-kg/2`。〔词义〕預測與 `scopeOf` 只留在 `packages/knowledge/src/graph/layout.ts`，pipelines 改 import | `packages/knowledge/src/graph/**`、`pipelines/ontology/src/{compile,units}/**` | 主線：`kg:compile` sha256 `4ac31193…`（6,310,016 位元組，約 6.5 分鐘）；1990／2010 集合 113,880 全等、誤判漏判 0；整份行序列相同 113,820／113,822（原 1,570）；結構行範圍對照 v4 原文 1,736,513 處遺失 0；孤立結構行開啟與關閉都是 0；p99 0.462 ms（關閉 0.482）；`units:verify` 27/27 兩摘要不變。探針：輪換 career 成員 12770 的佔位，只紅三方四正段（少 1,836 份）。**未驗**：辛年 love 的天魁天钺星序（60 份）；含空行的整份相同少 133 份（11 個相鄰對有兩種空行數） |
| P2-3f | ✅ 完成並驗證 | 全量驗證不另寫 `verify-kg.ts`：`kg:check` 已是從零推出讀本對照 v4，按年份平行跑 77 個程序（`seq 1950 2026 \| xargs -P 8 -I{} pnpm kg:check --years {} --bench 0 --out y{}.json`） | 無程式改動 | 主線（2026-11-24，圖譜 `4ac31193…`，8 程序 1,361 秒）：674,976 盤、**8,774,688 讀本集合全部相等**；內容、結構、〔词义〕、渲染的誤判與漏判都是 0，渲染逐字不一致 0；繁體分段≠整行 0／118,587,453；結構行範圍對照 v4 原文 134,363,932 處遺失 0；整份行序列相同 8,770,432（99.95%）；倪師層關閉 NC 殘留 0、非子集 0、孤立結構行 0、倪師標記殘留 0；查詢問題 0。探針沿用 P2-3e（改壞規則）與 P2-3e2（輪換佔位），各自只紅在該處。**未驗**：沒做「拿掉一個事實」的探針（kg:check 沒有這個旗標）；次序差的 4,256 份與範圍內文不同 8,512 處沒逐筆分類 |
| P2-4 | ✅ 完成並驗證 | `pipelines/ontology/src/sources/main.ts import｜draft｜load-drafts｜verify`。在 `kg` 新增 4 張表：`ext_sources`、`source_units`（7,009 列）、`classics_checks`、`nc_free_variants`。匯入倪師原話 1,848 條（等於上游），康奈爾筆記 17 集共 5,086 個單元，全部標 NC。上游的古籍 75 段全部拿去和維基文庫比對，6 字片段的覆蓋率最高只有 0.16，所以 **0 段是公有領域的原文**，全部標成上游改寫（MIT）。去倪師草稿 507 個（單元 420 個、樣板 87 個），`review_status` 一律是 pending；草稿存在 `data/derived/sources/`，重建時不必重付費 | `pipelines/ontology/src/sources/**` | 主線：`verify` 21/21；`pnpm test` 636/636。探針（把一筆倪師原話改成 none、讓草稿補上「倪师」）各自變紅。草稿花費 US$4.24（標頭與 usage 兩種算法一致）。**未驗**：同坐樣板的草稿每個樣板只渲染 2,000 行，沒有逐行驗 96 萬行 |
| P2-5 | ✅ 完成並驗證 | NVIDIA auto-ontology（固定在 `c447003f`，Apache-2.0）的對照實驗：v4_raw 與 v4_norm 各跑一次 NIM 預設與 Claude（Claude 經 LiteLLM 的 OpenAI 相容端點，這是使用者同意的例外；嵌入與 rerank 四次都用 NIM），共四次，每次都完整跑完。工具的儲存放在獨立容器，連線用的 role 只有 SELECT，做完都已刪除。腳本在 `pipelines/ontology/experiments/auto-ontology/`，工具原始碼、venv 與產出不進版控 | `pipelines/ontology/experiments/**` | 主線檢查過 role 與容器都已刪除、金鑰只從環境讀、轉送器只記錄錯誤的 type 與 code。結論已回寫 ARCHITECTURE 的決策表：產出是欄位語意層，對產品路徑沒有幫助。Claude 實際花費約 US$0.55；NIM 的金額與剩餘額度從 API 查不到。0 次 429。每種組合只跑一次 |

相依：P2-3b 與 P2-3c 可以平行（`packages/knowledge` 骨架與 pipelines 的相依由主線先建好，兩包都不改 `pnpm-lock.yaml`）→ P2-3d → P2-3e → P2-3f。P2-3c → P2-4。P2-2 → P2-5。

重評觸發條件：實驗庫 vhdx 所在磁碟（本機是 E 槽）剩餘低於 40 GiB 時，`load` 會自己停；屆時改成只存正規化形狀，原樣改為逐年串流驗證。

## P3 工作包

規則同 P2。另外：
- 改 API 一律實打正常路徑與錯誤路徑，檢查 status、response、驗證、副作用與 log。
- 產品用的資料庫和實驗庫分開：repo 根目錄的 `docker-compose.yml` 起一個 PostgreSQL 17，埠是 `127.0.0.1:54330`，密碼放 `.env` 的 `APP_PG_PASSWORD`。
- 個資（出生資料、對話）的刪除要能用 SQL 斷言查不到。

| 編號 | 狀態 | 範圍 | 可改的檔案 | 驗收（預期結果） |
|---|---|---|---|---|
| P3-1 | ✅ 完成並驗證 | `apps/api`（NestJS 12.4.2，12.6.0 才發布 4 天所以沒用；`pnpm api`、`pnpm db:migrate`）。資料庫用 `pg` 直連，migration 是自寫的原生 SQL，錯誤保留 SQLSTATE。密碼用 argon2id；session 存 PostgreSQL，資料庫只存 token 的 SHA-256；登入失敗的回應一致。額度單位是美元，帳本只能新增，由 trigger 擋下修改與刪除；`aiEligibility()` 有 6 種狀態，未核可、沒有帳本、資料庫錯誤三者分得開。命盤只存出生輸入。刪除帳號靠外鍵 cascade，帳本全刪。存取別人的資源回 404 | `apps/api/**`、`docker-compose.yml` | 主線：`apps/api` 43/43（全部實打 HTTP）；自己實打註冊、重複 409、驗證 400 有欄位、未登入 401、登入失敗回應一致、未核可帳號的額度是 `not-approved`、刪除帳號後 SQL 0 列、log 沒有密碼。探針（拿掉帳本外鍵、sessions 改成 NO ACTION、log 印出密碼）各自紅在該表或該項。**未覆蓋**：log 輪替、多程序共用的速率限制、CSRF 只靠 SameSite=Lax、zod 預設的英文錯誤訊息、5 個發布不滿兩週的間接相依 |
| P3-2 | ✅ 完成並驗證 | `@ziwei/agent`：閘道客戶端（官方 SDK、`maxRetries` 0；錯誤分類只看狀態、type 與 code）；花費三路：非串流取標頭，串流用 usage 乘單價，缺單價記成未知；agent 迴圈只有後端工具與 `ask_user`，工具由介面注入；Claude 串流轉成 AG-UI 事件，從 P0 探針移植。LLM 呼叫次數用完、或停止原因不在預期內時，改送 `RUN_ERROR`（探針原本會默默成功）。中途斷掉的呼叫也記一筆未知花費。workspace 的 rxjs 用 overrides 釘在 7.8.1，全 repo 只有一份 | `packages/agent/**`、根目錄 `package.json` 的 overrides | 主線：agent 42 項過（smoke 4 項預設跳過；agent 實跑過，花費 < US$0.05）；typecheck 0；夾具裡沒有閘道網址與金鑰。探針（多一個欄位、漏送 `TOOL_CALL_END`）由 schema 與 `verifyEvents` 各自擋下，後者要到 `RUN_FINISHED` 才報。**未驗**：SSE 端點與斷線偵測（P3-3）；403 與 400 只用夾具測過 |
| P3-3 | ✅ 完成並驗證 | `POST /agent/run`（SSE），程式在 `apps/api/src/agent/`，migration `0002`。開串流前依序擋：401 → 400 → 503 `ai_unavailable`（閘道設定缺漏）→ 額度（403 找管理員／503 稍後再試）→ 409（同一對話正在跑）→ 404（別人的盤）；被擋時一個 LLM 請求都不送。對話以後端為準；共享狀態逐欄驗證，竄改就送快照校正；工具有指盤工具與 `read_chart`；`ask_user` 以 interrupt 結束，沒被回答就原樣再送；斷線後不送事件、不寫半截訊息；`RUN_FINISHED` 等紀錄寫入資料庫後才送。額度用完時擋下一輪，不中途打斷。系統提示帶健康聲明。出處卡等 P2-3e | `apps/api/**` | 主線：`apps/api` 66 過、2 個 smoke 跳過（agent 用真閘道實跑過 2/2，US$0.0202；取消在 undici 層以 AbortError 結束）；主線自己實打：未登入 401、格式錯 400、未核可 403 `ai_not_approved`。探針：拿掉額度檢查，紅在「未核可送出了 LLM 請求」；拿掉健康聲明，兩處紅。**未覆蓋**：同一對話的鎖只在單一程序內有效；請求上限 256kb；`HEALTH_DISCLAIMER` 要搬到前端也能用的共用套件 |
| P3-4 | ✅ 完成並驗證 | 拆兩包。**a** ✅：`@ziwei/contracts` 是唯一的決定點，裝 BirthInput 契約、命盤 DTO、回應的 zod schema 與 `HEALTH_DISCLAIMER`，只依賴 domain；契約與引擎型別不一致時，型別斷言直接報錯。端點有兩個：`POST /charts/compute`，匿名可用，預設台灣口徑，每個 IP 每分鐘 60 次；`GET /charts/:id/computed?asOf=`。排不出盤時也回 200，用 `kind` 分成 chart、needs-overlap-choice、needs-input-fix 三種；沒有帶 asOf 時，時間層回 `needs-as-of`。亮度同時給 `brightnessUpstream`（預設顯示）與 `brightnessV4`。**b** ✅：api 啟動載入 `KNOWLEDGE_GRAPH_PATH` 一次，四種失敗（沒設、讀不到、壞檔、字典不符）都不讓 api 掛，AI 與出處卡回 503 `knowledge_unavailable`，原因看 `GET /health`；全站設定 `APP_NI_LAYER`（預設 off）；後端工具 `lookup_readings`、`show_source`（strict，單元鍵是「類別:id」，因內容單元與產生器有 256 個撞號）；`GET /charts/:id/sources`；授權對照的決定點是 contracts 的 `sources.ts`；前端出處卡 | `packages/contracts/**`、`apps/api/**` | a 主線：apps/api 與 contracts 87 項過；實打民國 79 年 1 月 1 日子時，排出公曆 1990-01-01 的盤，水二局。DTO 與引擎在 1,000 張盤上逐欄一致。探針：改錯三種 DTO 來源、外洩兩種例外訊息，各自變紅 ；b：apps/api＋contracts 98→113、web 85→89；實打自己的盤 200、別人 404、未登入 401、倪師層關閉被移除的單元 400；真閘道 smoke 3/3（模型呼叫 lookup_readings→show_source，引用 5 單元，US$0.0387 由 usage 算）；本機部署容器讀到圖譜、`/api/health` ready。探針：拿掉擁有者檢查、倪師層寫死 on、前端 import knowledge 各自紅。**未驗**：瀏覽器沒走排盤表單（命盤用 API 存）；api 測試用自寫的小圖譜，真檔要看 `/health` |

相依：P3-1 → P3-3、P3-4；P3-2 → P3-3；P3-4 需要 P2-3e（圖譜查詢）。

## P4 工作包

規則同 P3。另外：
- 改畫面一律實際開瀏覽器走過主要流程，看 console 與 network（零個未預期的 error／warning），並附截圖。
- 前端只依賴 `@ziwei/domain` 與 `@ziwei/contracts`。

| 編號 | 狀態 | 範圍 | 可改的檔案 | 驗收（預期結果） |
|---|---|---|---|---|
| P4-1 | ✅ 完成並驗證 | 設計方向「預報圖」（命盤是地形，AI 解讀是預報註記），寫在 `apps/web/DESIGN.md`；Impeccable 的產品脈絡輸入檔是 `apps/web/PRODUCT.md`（工具輸入，不是專案文件）。Astryx 主題 `yubao` 有亮色與暗色，中文字型 Noto Sans TC（OFL 1.1，自架）。`@ziwei/web` 有 `/`、`/chart`、`/account` 與 404；還沒接上的內容一律用 `<Pending>` 標「尚未接上」。頁尾有健康聲明（取自 contracts）、v4 CC BY 來源、倪師非商用聲明、三個 MIT 上游 | `apps/web/**` | 主線：build 成功、typecheck 0；看了命盤頁的截圖。Playwright 跑 11 個情境（三個畫面 × 亮色／暗色／390px），console、請求錯誤、橫向溢出都是 0。主線刪掉頁尾「古籍原文屬公有領域」，因為 P2-4 證實上游的古籍全部是改寫。**未覆蓋**：主 JS gzip 328 KB，超過 300 KB 預算；停用元件的對比偏低；Firefox、Safari、鍵盤與報讀器沒測；Impeccable 沒有做使用者訪談，方向是抽籤選的 |
| P4-2 | ✅ 完成並驗證 | 排盤表單（公曆／民國含民前、國曆／農曆含閏月、台灣縣市加鐘點或直接選時辰、進階裡選設定組），處理三種結果：命盤、重疊二選一、指出要修的欄位。十二宮命盤元件吃 contracts 的 DTO，宮名取自 domain 的 `PALACE_NAMES`，亮度顯示哪一套由 contracts 的單一常數決定（2026-11-24 改為 v4）。390px 仍是 4×4，雜曜移到盤下的宮位詳情。鍵盤可以操作。「今天」由瀏覽器日期轉成 asOf 送給後端。**缺口**：「沒有閏月的年份不能勾閏月」做不到，因為契約沒有年份的閏月資料，目前送出後才由後端回 `invalid-lunar-date`，由 P4-2b 補 | `apps/web/**` | 主線：web 24 項過、typecheck 0、build 成功；看了命盤截圖（民國 79 年 1 月 1 日 08:00 臺北 → 辰時、真太陽時 08:03）。Playwright 對真的 API 跑 10 個情境（含 429、500、斷線後重試），共 21 張截圖。探針：宮名寫死時，紅在「宮名等於 PALACE_NAMES」。根目錄 `pnpm test` 改成也跑 web 的測試。**未覆蓋**：主 JS gzip 379 KB（預算 300 KB）；Firefox、Safari、報讀器沒測 |
| P4-2b | ✅ 完成並驗證 | 新增 `GET /calendar/lunar-years/:year?profile=&era=`，匿名，與排盤共用速率限制。回傳兩種：`lunar-year` 給 leapMonth（沒有閏月是 null）與各月天數；`not-accepted` 給受理區間。資料只讀引擎，民國年由後端換算。前端在沒有閏月的年份停用勾選框並寫出原因，閏月年只有選到該月才能勾；日數超過該月天數時在欄位上提示；查詢失敗時寫「無法預先確認」 | `apps/api/**`、`packages/contracts/**`、`apps/web/**` | 主線：實打 2023 年回閏二月、2024 年回 null、上游口徑查 2051 年回 not-accepted；apps/api 96 過、web 33 過、typecheck 0。Playwright 對真的 API 跑 22 項，console 0。探針：閏月固定回 null 時，API 測試紅 2 項。測試工具給 API 的啟動時限從 20 秒放寬到 60 秒，因為機器忙時 tsx 冷啟動會超過 20 秒 |
| P4-3 | ✅ 完成並驗證 | 四種動畫由一組狀態驅動（`apps/web/src/chart/board-state.ts`，形狀照後端 `ui-state.ts`）：安星順序（命身宮 → 主星 → 輔星 → 煞星 → 雜曜，分步取自 DTO 分組與 domain 分類，可跳過、可重播）；時間層四化路徑；三方四正（DTO 的 `sanfang`，後端由 engine 的 `sanFang` 填入）；切換時間層時命宮外框跟著滑動。只動 transform 與 opacity，reduced-motion 下歸零。宮干飛化缺資料，標「尚未接上」 | `apps/web/**`、`packages/contracts`、`apps/api/src/charts/chart-dto.ts` | 主線：`pnpm test` 853 過、web 64 過、typecheck 0。偵測器 `apps/web/test/layering.test.ts` 禁止前端依賴 engine、knowledge、agent、pipelines；探針會紅。主線第一次驗收時發現前端 import 了 engine，退回修正。錄影 6 段 console 0，無長任務，最大 frame 間隔 17ms。sanfang 在 1,000 張盤上逐宮一致。主 JS gzip 392 KB。**未覆蓋**：390px 與暗色主題的動畫沒錄；四化線會壓到星名；安星順序約 14 秒，可能偏長 |
| P4-4 | ✅ 完成並驗證 | 對話用 `@ag-ui/client`（動態 import），程式在 `apps/web/src/agent/`；帳號頁有註冊、登入、命盤清單與刪除帳號。後端的 `STATE_*` 會驅動命盤的 board-state；使用者自己點的宮位，下一輪帶給後端。反問可以續跑；中止時 `code: "abort"` 只標「已取消」，不當錯誤顯示。重新整理後對話從後端載回，為此後端對話 API 補了 `threadId` 與 `pendingInterrupts`。童限不補到後端：前端送「本命」給後端，畫面寫明 AI 看到的是本命。出處卡等 P3-4b | `apps/web/**`、`apps/api/src/conversations/**` | 主線：`pnpm test` 854 過、web 85 過；看了 AI 回答的截圖（命盤上聚焦命宮；AI 說明斷語資料庫還沒接上）。真 API 加真閘道的 E2E 18 項過（帳本記 US$0.092，另有 3 筆中途取消的呼叫花費未知）；用替身閘道跑反問 E2E 11 項過。4 個探針各自紅在對的測試。**未覆蓋**：暗色與 390px 沒截圖；改名、刪單筆、清空沒走 E2E；輸入框有兩層焦點框；安星的「跳過」按鈕被截斷；帳號類回應用手寫的守衛驗證，還沒放進 contracts 的 schema |
| P4-5 | ✅ 完成並驗證 | 修掉了雙層焦點框（規則放進 Astryx 的 reset layer）、「跳過」被截斷、停用元件的對比與 info 色（改主題）、四化線壓到星名（重疊量到 0）、命宮外框的尺寸過渡。命盤改成只占一個 Tab 停點（命盤頁 29 → 18 個）；送出失敗時焦點跳到第一個錯誤欄位；換頁時焦點移到 `main`。路由分包：入口 403 → 115 KB；各頁首次載入：排盤 412、命盤 363、帳號 288 KB。排盤頁仍超出預算，原因是 Astryx 共用的部分加上 react-dom 約 265 KB，前端拆不開，寫在 DESIGN.md。安星順序 14 秒沒改，等使用者看過再說 | `apps/web/**` | 主線：web 85 項過、typecheck 0、build 成功。axe 在三個畫面 × 亮色／暗色 × 1440／390 下 serious／critical 都是 0；axe 量不到的 183 個節點另外自掃，也是 0。只用鍵盤從排盤走到 AI 回答，console 0。探針（tabIndex、stopOutside）各紅在對的測試。**未覆蓋**：axe 腳本放在 scratchpad，還不在 repo 裡，P5-2 會收進 E2E；亮色下停用的時間層分頁對比是 3.21:1；只測了 Chromium |

## P5 工作包

規則同 P4。部署只做到本機：使用者 2026-11-23 決定先在本機驗收，穩定後才上 homelab，時間由使用者決定。不推遠端、不連遠端主機。

| 編號 | 狀態 | 範圍 | 可改的檔案 | 驗收（預期結果） |
|---|---|---|---|---|
| P5-1 | ✅ 完成並驗證 | 檔案：`deploy/Dockerfile`（多階段，target 為 api 與 web，都以非 root 執行）、`deploy/compose.yml`、`deploy/caddy/Caddyfile`；白名單式的 `.dockerignore`。api 先用 esbuild 打包，映像裡沒有 dev 相依；打包偵測器會擋下沒登記的檔案與死條目。Caddy 同時負責靜態檔與代理，SSE 不緩衝。apps/api 只加了 `APP_TRUST_PROXY`：放在代理後面卻不設的話，速率限制會變成全站共用一個額度。指令：`pnpm deploy:local:up｜down｜admin`。`KNOWLEDGE_GRAPH_PATH` 只預留，api 還沒讀 | `deploy/**`、`.dockerignore`、`apps/api/src/{config,server}.ts` | agent 實測（主線在 P5-2 重建時再驗一次）：compose 全部 healthy；down 再 up 資料還在；映像裡沒有 `.env`、`pipelines`、`.git`；api 440 MB、web 103 MB，api 啟動約 3.5 秒；容器內完整流程花 US$0.094。主線確認 apps/api 97 項過。**發現的問題**：AI 文字是整段一次出現，同一輪 63 個文字事件在 1 ms 內全部到達；直連 api 也一樣，代理沒有緩衝。已另開 P5-1b 追查 |
| P5-1b | ⛔ 暫緩 | 根因在閘道（LiteLLM），repo 裡沒有緩衝。只有「最後一則訊息是 `tool_result`」的請求，閘道會收齊整段才送出；我們的 AI 一定先呼叫 `read_chart`，所以回答總是整段出現。上游的回應標頭約 0.2 秒就到，閘道卻要約 3 秒（約等於整段生成完）。直打閘道 15 次、涵蓋 10 種情境都重現。**重評觸發條件**：使用者調整 LiteLLM 設定或升級版本後，跑 `AGENT_SMOKE=1 pnpm vitest run packages/agent/test/gateway.smoke.test.ts -t 文字串流時間`；工具之後那一項變紅，就代表閘道修好了，屆時把斷言改成逐段 | `apps/api/test/**`、`packages/agent/test/**`（只加測試） | 主線：agent 與 apps/api 的測試全過。新的「串流不聚團」測試用替身閘道每 100 ms 給一段，兩個探針（controller 收齊才寫、迴圈先收進陣列）都紅在間隔的斷言 |
| P5-2 | ✅ 完成並驗證 | Playwright e2e 在 `apps/web/e2e/`（`*.e2e.ts`，vitest 撿不到），`pnpm e2e` 對本機部署跑：匿名排盤兩種輸入、未核可被擋、核可後問 AI 與出處卡、取消、三種刪除後直查資料庫、倪師層 on/off、各頁 CC BY 標註、axe、console／network。匿名 `/me` 401 改成新的公開端點 `GET /auth/session`（沒登入回 `{user: null}`） | `apps/web/{e2e,playwright.config.ts}`、`apps/api/src/auth/`、根與 web 的 `package.json` | 主線：重建部署 healthy、`/api/health` knowledge ready；e2e 8/8（1.3 分）；`pnpm test` 913 過 8 跳過、web 91；typecheck 0。agent：axe 15 畫面 serious/critical 0；刪帳號後 6 張表 0 列；c 那輪 US$0.057432（usage 計，入帳）。探針：拿掉 CC BY 紅 g、拿掉 sessions 外鍵紅 e、無名按鈕紅 h。**未驗**：停用帳號時 `/auth/session` 回 null 那行沒有測試守住（停用時 session 已刪）；取消那輪的花費查不到 |
| P5-3 | ✅ 完成並驗證 | 三個顯示缺陷：來源顯示名稱（`SOURCE_DISPLAY_NAMES`，以圖譜 source.dataset 為鍵，對不到顯示「來源未登記」，頁尾共用）；單元鍵格式一個決定點（`stripUnitKeys`／`countUnitKeys`），提示詞要求出處只走 show_source，前端移除殘留鍵，api log 記 `unitKeysInAnswer`；授權標示 `licenseLabel(license, nc)`，pure／mixed 不再與 CC BY 矛盾。全在 contracts 的 `sources.ts` | `packages/contracts/src/sources.ts`、`apps/web/src/{agent,legal}`、`apps/api/src/agent/**` | 主線：typecheck 0；`pnpm test` 926 過 8 跳過、web 92；重建部署後 e2e 8/8（1.6 分），e2e 斷言出處卡無簡體、畫面無單元鍵、倪師單元授權標示不矛盾。agent 探針：拿掉一筆來源登記、拿掉前端過濾、pure 回 CC BY 各自紅。**未驗**：ni-layer 的 e2e 要 AI 自己挑到倪師單元，沒挑到會紅；串流中鍵被拆兩段時可能短暫閃現前半 |

## P6 工作包（前端大翻修）

**現況（2026-11-24）**：階段 0–2 完成並提交（規則、風格、四個探針、測試與樣式解耦）。下面的 W1c 到 W9 是派工單，由 Opus 主線派給子 agent。

### 已定案（使用者 2026-11-24）

- 視覺世界：**水墨宣紙**。方向契約在 `apps/web/.impeccable/surfaces/src-screens-chartviewscreen-tsx.md`；使用者選定的首屏草圖是 `apps/web/.impeccable/mocks/decision/r2-pick.html`（用瀏覽器開，實作要對照它的配置、色票、字體與密度）。`apps/web/DESIGN.md` 寫的是被淘汰的「預報圖」，只能當現況說明，W9 重寫。
- 畫面主角是命盤；AI 解讀是可收合側欄（桌機）／bottom sheet（手機）；桌機與手機並重。
- 命盤 4×4 的地支位置與宮內資訊的種類**不可改**；渲染技術可換。宮格文字永遠是 DOM。
- 聲明與警語全部只在 `/about`（規則在 `AGENTS.md`「健康內容」「授權」）。
- A2UI 落在「主題小結卡」：先出卡、再解讀；渲染器自己寫；線上格式是 A2UI v1.0。
- 特效是自己寫的 WebGL2 小 shader；語義（四化線、三方四正、註記編號）畫在 SVG。
- 風格地雷：科技 SaaS 後台感（卡片堆疊、大圓角、漸層按鈕）、仿古文創（做舊紙、滿版毛筆字、印章亂蓋）、AI 自述的文字。整頁**沒有卡片框**。

### 派工共同規則

1. **開工前只讀**：自己那張派工單；根 `AGENTS.md` 的「LLM」「AG-UI」「前端（Astryx）」「健康內容」（依包取用）；方向契約；`r2-pick.html`；動 UI 的包另讀 Impeccable 的 `C:/Users/Andy/.claude/plugins/cache/impeccable/impeccable/4.10.0/skills/impeccable/reference/craft-floor.md`。Astryx 元件的 props 一律先 `pnpm exec astryx component <名稱> --dense`（在 `apps/web` 下）。
2. **一律不可**：CSS 寫死色碼（顏色取主題變數）；測試用 class 選擇器（`test/selector-contract.test.ts` 會擋）；改 `src/testids.ts` 既有的值（可以新增）；加 `shaders`、`@a2ui/react` 相依；把方向契約的文字寫進 `apps/web/src/**` 或任何會送到瀏覽器的檔案；在操作畫面放聲明；跑完整 `pnpm e2e`（整個 P6 只跑兩次：W1c 的舊 UI 基準與 W9 的最終驗收；會花錢，且註冊限流每小時 10 次。中間各包改了文案，e2e 要到 W9 才更新，提早跑只會紅）。
3. **e2e 檔只有 W1c、W3a、W9 可以改。** 其他包改了可見文案或 role 名稱，在回報裡列「舊 → 新」對照，W9 統一更新 e2e。各包自己頁面的 vitest 自己修。
4. **動 UI 的包的驗收**：`pnpm --filter @ziwei/web test`、`typecheck`、`build` 與下面的基準比差額；瀏覽器在 1440×900 與 390×844、亮色與暗色各走一次該包的流程，console 與 network 零未預期錯誤；截圖由子 agent 看並回報看到什麼。看畫面的方式：`pnpm api` 加 `pnpm --filter @ziwei/web dev`（vite 把 `/api` 代理到 `127.0.0.1:3100`），或 `pnpm deploy:local:up` 重建後開 `http://127.0.0.1:8080`。
5. **文案**：一個畫面只留完成任務必要的標籤。副標、說明段落、AI 自述句（「AI 正在讀盤…」之類）、使用者看得到的「尚未接上」佔位都刪；錯誤與額度提示保留但改短，仍要說清楚使用者該做什麼。
6. **子 agent 模型**：預設即可；W5（視覺品質）與 W8（shader 演算法）建議傳 `model: "opus"`。
7. **主線收包**：重跑驗收指令、親自看一兩張截圖、commit（格式照舊、不加署名），把該列改成 ✅ 並刪掉那張派工單（判斷理由寫進 commit message）。
8. **順序**：W1c 與 W2 可同時 → W3a → W3b／W4／W5 三包檔案不重疊可平行 → W8。後端 W6 隨時可做，W6 → W7 要連著做（中間畫面沒有出處，不部署）；W7 還要等 W4、W5。最後 W9。

**目前基準（W3a 之後）**：`pnpm --filter @ziwei/web test` 153/153；`pnpm typecheck` 0 錯；web 建置 gzip：入口 115.17 KB、命盤頁 41.89、排盤頁 81.69、帳號頁 9.44、About 1.55、CSS 215.92（W2 之前 107.44）。CSS 實際傳輸（主線 2026-11-24 實測，Caddy 是 `encode zstd gzip`）：zstd 136.2 KB，沒有楷體時 109.3，**楷體在 zstd 下只多約 27 KB**；gzip 多約 103 KB。拿掉 woff 只省 3 KB（大頭是 unicode-range 清單），兩個字重同分片交錯排列可讓 gzip 再省約 36 KB。使用者決定先接受；**重評觸發**：W9 對部署帶 `Accept-Encoding` 量到的首屏 CSS 傳輸超過 150 KB。

| 編號 | 狀態 | 範圍 | 可改的檔案 | 驗收（預期結果） |
|---|---|---|---|---|
| P6-0 | ✅ 完成並驗證 | 規則改寫（`AGENTS.md` 健康內容與授權、`PRD.md` 成功標準）、追蹤、基準數字 | `AGENTS.md`、`docs/**`、`apps/web/PRODUCT.md` | 基準（HEAD `122747b`）：`pnpm test` 929 過 8 跳過、web 92/92；`pnpm typecheck` 0 錯；web 建置的 gzip：入口 115.72 KB、命盤頁 41.74、排盤頁 81.65、帳號頁 9.39、CSS 107.44。e2e 基準留給 P6-W1（要部署、會花錢） |
| P6-S1 | ✅ 完成並驗證 | 風格骰選兩輪。第一輪（三峽藍染、石刻星圖拓本）使用者要求重骰；第二輪骰子指定漆器螺鈿，使用者選了**水墨宣紙**：冷白紙為地、墨分五色對應星曜亮度、唯一強調色花青只給 AI 指盤、連線是乾筆、整頁沒有卡片框。楷體（霞鶩文楷，OFL）給星名、宮名、標題與引文；黑體（Noto Sans TC）給介面與 AI 自己的話。招牌動作「落墨」。方向契約在 `apps/web/.impeccable/surfaces/src-screens-chartviewscreen-tsx.md`，選定的首屏草圖是 `apps/web/.impeccable/mocks/decision/r2-pick.html`（實作要對照它） | `apps/web/.impeccable/**` | brief 六個區塊與 seed 參照齊全。**未定**：暗色（墨底）色票，留給 P6-W2 |
| P6-P1 | ✅ 完成並驗證 | 官方 A2UI 渲染器的探針（子 agent，丟棄式專案，`@a2ui/react`／`@a2ui/web_core` 0.15.0，2026-11-02 發布；0.16.x 未滿兩週沒用）。**結論：不用官方渲染器，自己寫**（使用者預先定的退路） | 不進版控 | lazy chunk 88.3 KB gzip（門檻 60）、一定帶進 lit 約 24 KB；`@a2ui/react` 沒有 v1.0 進入點；只註冊自訂 catalog 可行；axe 0 違規。探針：錯的 catalogId 丟例外且不渲染；**不在 catalog 的元件名完全靜默**。v1.0 線上格式：`{version:"1.0", createSurface:{surfaceId,catalogId}}`、`{version:"1.0", updateComponents:{surfaceId, components:[{id,component,...props,children:[id]}]}}`。**未驗**：動態更新（第二次 updateComponents、updateDataModel、deleteSurface）、0.16.x |
| P6-P2 | ✅ 完成並驗證 | `ToolResult` 加選填 `activity`（`ToolActivity`）；`loop.ts` 在 `STATE_DELTA` 之後、該工具的 `TOOL_CALL_RESULT` 之前送 `ACTIVITY_SNAPSHOT`，messageId 是 `act_<toolUseId>`；工具回報失敗時不送；送出的清單由 `AgentRunResult.activities` 回給呼叫端保存（只含所屬訊息已進紀錄的） | `packages/agent/src/{tools,loop,index}.ts`、`packages/agent/test/**` | 主線：agent 49 過 5 跳過、全 repo 936 過 8 跳過（基準 929，多的 7 項都是 activity）、typecheck 0；官方 client 重播時 `onActivitySnapshotEvent` 觸發、訊息清單多一則 `role: activity`。探針三個各只紅一項：事件多一個欄位（schema 擋）、不等訊息附加就回報（取消案例紅）、失敗的工具也送。**未驗**：`ACTIVITY_DELTA` 沒用到所以沒測；還沒有真的工具回傳 activity（P6-W6） |
| P6-P3 | ✅ 完成並驗證 | 小結卡工具 `show_summary` 的參數契約與實測。參數是固定版型（不是區塊聯集）：`topic`、`palaces`（1–4）、`quotes`（1–4 個單元鍵）、`followUps`（0–3 個問句，各 30 字內）；決定點在 `packages/contracts/src/summary-card.ts`。星曜籤與大限條沒有消費端，不做。工具在 `apps/api/src/agent/card-tool.ts`，**還沒註冊進 AI 端點**（P6-W6 接上） | `packages/contracts/src/summary-card.ts`、`apps/api/src/agent/card-tool.ts`、`apps/api/test/card-tool*.ts` | 主線：單元測試 20/20（未知單元鍵、別的主題的單元、倪師層關閉時的倪師單元、多餘的自由文字欄位都回 `is_error`；工具定義與 zod 欄位一致）。真閘道兩輪各 5 題（`CARD_SMOKE=1`）：第一輪「先寫解讀、最後出卡」→ 出卡 4/5，但出了卡就不寫解讀（23–47 字），引文每次塞滿 8 則、退回 1 次；第二輪「先出卡、再解讀」且引文上限 4 → **出卡 5/5、退回 0、每輪 3 次 LLM 呼叫、解讀 545–687 字、9–11 秒、每輪 US$0.059–0.067**。兩輪合計 US$0.64。**未驗**：每種設定只跑 5 題、同一張盤 |
| P6-P4 | ✅ 完成並驗證 | `shaders` 4.0.7 的探針（子 agent，丟棄式專案）。**結論：不用這個套件**；使用者 2026-11-24 決定改成自己寫 WebGL2 小 shader（紙的纖維、花青暈開、乾筆） | 不進版控 | fx lazy chunk gzip：單一效果 299–301 KB、五個效果 315 KB（固定底座約 300 KB）；只有 WebGPU；沒有 WebGPU 時靜默不畫、不丟例外；預設向 shaders.com 送遙測。能力閘門（無 GPU、減少動態、省流量、沒有 adapter）四種情況 fx 請求數都是 0。**未驗**：真機、手機、Firefox 與 Safari |
| P6-W1 | ✅ 完成並驗證 | 選擇器契約 `apps/web/src/testids.ts`（元件、vitest、e2e 共用；role＋名稱優先，其次 `data-testid`，狀態沿用語意 `data-*`）與守門測試；`index.css` 拆成 `src/styles/` 九個檔（`responsive.css` 是原檔尾的斷點規則，暫時要最後載入） | `apps/web/src/{testids.ts,styles/**}`、`apps/web/{test,e2e}/**` | 主線：web 98/98（92 加 6 項守門）、typecheck 0；建置後 CSS 位元組數相同（634,681）、3,909 條規則的集合相同、只有區塊先後不同。探針：元件端改一個 testid → 7 項紅；測試加回 class 選擇器 → 守門紅在那一行。**未驗**：沒有逐頁截圖比對；e2e 的新選擇器沒在瀏覽器跑過（→ W1c） |
| P6-W1c | ✅ 完成並驗證 | e2e 基準（舊 UI）與手機專案 `mobile`（390×844、觸控，只跑 `anonymous.e2e.ts`）。管理員 `e2eadmin2`（`e2eadmin` 已存在、密碼不明），密碼檔 `data/derived/e2e/admin-password.txt`（不進版控）；跑 e2e 要設 `E2E_ADMIN_USER=e2eadmin2` 與 `E2E_ADMIN_PASSWORD_FILE` | `apps/web/playwright.config.ts` | agent：桌機 8/8（1.7 分），W1 的選擇器全部對上、e2e 檔沒改；註冊 2 次；`/health` knowledge ready。主線重跑手機專案 2/3：**a1 在舊 UI 本來就紅**——`forms.ts` 對「出生時間」click 後 `keyboard.type`，390 觸控下輸入不進去，排盤送不出；畫面與斷言都沒改，留給 W3b（重做表單）與 W9。**未驗**：花費沒查帳本；a1 之後的步驟沒在 390 驗到；手機只跑匿名 |
| P6-W2 | ✅ 完成並驗證 | 主題 `shuimo` 取代 `yubao`（圓角 2px、motion standard＋tempo 1.4）；楷體 `@fontsource/lxgw-wenkai-tc` 5.3.1（400／700）。色值的決定點是 `shuimoTheme.ts` 的 `ziweiColors`（亮／暗成對），變數 `--ziwei-paper`、`-ink-1…5`、`-huaqing`／`-wash`、`-sihua-*`、`-on-fill`、`-font-kai`；舊四個變數暫時對應到新值。為了過對比，亮色淡墨、清墨、次要字、科（藤黃）比草圖深（代價：亮色淡、清兩階靠近）。暗色是墨底 `#131412`、灰白五階、花青提亮 `#6FA3D6` | `apps/web/src/themes/**`、`main.tsx`、`package.json`、`test/theme-contrast.test.ts` | 主線：web 142/142（98＋對比 44）、typecheck 0、`yubao` 0 筆；gzip 入口 115.89、命盤頁 41.92、排盤頁 81.66、帳號頁 9.41，**CSS 107.44 → 216.03**（楷體兩個字重各 115 個 unicode-range 宣告；字型檔按需載入）。探針：焦墨改成紙色 → 紅 4 項（對紙、對 surface、對 popover、五階單調）。看了排盤頁亮色截圖。**未驗**：沒起 API，盤面四化與墨五階的實際觀感沒看；Astryx 衍生 token 沒逐一驗對比；390 寬沒截 |
| P6-W3a | ✅ 完成並驗證 | 細導覽（品牌楷體、命盤、排盤、我的命盤；右端關於與亮暗切換；`nav` 主要導覽＋站務），沒有頁尾；`/about`（`AboutScreen.tsx`，文字全取 `legal.ts`）；刪 `SiteFooter` 與命盤頁健康聲明；`responsive.css` 只剩 reduced-motion。守門：`about.test.tsx`、`disclaimer-placement.test.ts`（豁免 1 筆：`agent/ChatPanel.tsx` 的 `NI_CONTENT_NOTICE`，W7 重做出處時重評）。e2e 已改：`expectFooterAttribution` → `expectAboutAttribution`、新增 `expectNoDisclaimerOnScreen`。給 W9 的舊 → 新：導覽「命盤與解讀」→「命盤」、「帳號與命盤」→「我的命盤」、新增「關於」；`contentinfo` 消失；h1 與 `document.title` 未改 | `apps/web/src/{App,router,testids}`、`shell/**`、`screens/AboutScreen.tsx`、`styles/**`、`e2e/**` | 主線：web 153/153（142＋about 6＋placement 4＋主題 1）、typecheck 0；gzip 入口 115.17、命盤頁 41.89、排盤頁 81.69、帳號頁 9.44、CSS 215.92、About 1.55。responsive 搬移前後規則集合只差兩條分組選擇器被拆開。探針（刪倪師聲明、命盤頁加回聲明）各紅在對的測試。看了 `/about` 亮色截圖。主線另修 W2 缺陷：`--ziwei-font-kai` 寫成亮暗陣列，產生了 6 引數的 `light-dark()` 而失效；改單一字串，`theme-contrast` 加「每個 light-dark() 恰好兩引數」守門（修前紅在該值）。**未驗**：`account-ai`、`ni-layer` 的 e2e 改動沒跑（要管理員與真閘道，留 W9）；只跑了匿名 g（桌機與手機過） |
| P6-W3b | 🔄 進行中 | 排盤頁與帳號頁（見派工單） | `apps/web/src/screens/{ChartInput,Account}Screen.tsx` 等 | 兩頁在 1440 與 390 走完流程 |
| P6-W4 | 🔄 進行中 | 命盤頁 layout 與時間軸（見派工單） | `apps/web/src/screens/ChartViewScreen.tsx` 等 | 收合、bottom sheet、時間軸鍵盤操作 |
| P6-W5 | 🔄 進行中 | 盤面重繪、SVG 註記層、墨分五色、AI 註記（見派工單） | `apps/web/src/chart/**`、`styles/board.css` | 命盤測試綠；AI 註記與使用者聚焦分得出來 |
| P6-W6 | ✅ 完成並驗證（**在分支 `p6-w6`，未合進 main**） | `show_summary` 回 A2UI v1.0 activity 並註冊進 AI 端點（`toA2uiOperations` 與 catalog 常數在 contracts 的 `summary-card.ts`）；移除 `show_source`、`sourceCardCheck`、`SourceCardState`；`ToolContext` 加 `toolUseId`；migration `0003_conversation_activities`（與對話同一交易寫入、複合外鍵 cascade），對話 GET 多回 `activities`；`GET /charts/:id/sources` 逐單元 `status: ok｜unavailable`；`@a2ui/web_core@0.15.0` 只是 apps/api 的 devDependency | `packages/{contracts,agent}`、`apps/api/**` | 主線（在 worktree 重跑）：packages＋apps/api 802 過 10 跳過（基準 794），另 1 項 `facts.test` 只在 worktree 紅（checkout 換行差異；主工作樹 23/23）；非 web typecheck 0，web 8 錯全是 W7 要收的消費端。agent：真閘道 CARD_SMOKE 出卡 5/5、退回 0、卡後解讀 492–579 字；agent.smoke 3/3；合計約 US$0.40；刪對話與帳號後 activity 0 列；探針三個（單元不在讀本、跨日 asOf、元件名 Nope）各紅在對的位置。官方 `MessageProcessor` 對不在 catalog 的元件名**靜默收下**，守門靠 contracts schema。**未驗**：產品庫沒跑 `db:migrate`（合併後要跑）；跨日用改資料庫模擬 |
| P6-W7 | ⬜ 未開始 | 前端小結卡渲染與解讀串流重做（見派工單） | `apps/web/src/{a2ui,agent}/**` 等 | 重播 activity 得到卡片；重整還原 |
| P6-W8 | ⬜ 未開始 | fx 層：三支 WebGL2 shader 與能力閘門（見派工單） | `apps/web/src/fx/**` 等 | fx chunk ≤ 15 KB gzip；閘門不成立時請求數 0 |
| P6-W9 | ⬜ 未開始 | 總驗收、e2e 更新、DESIGN.md 重寫、本機部署（見派工單） | `apps/web/{e2e/**,DESIGN.md}`、`docs/**` | e2e 全綠；`/health` ready |

### 派工單

做完一張就刪一張。每張的「可改」之外一律不可改。

#### P6-W3b　排盤頁與帳號頁

- **排盤頁**：只留表單，單欄置中、沒有卡片框。刪：副標、右側「這些資料怎麼用」（內容已在 `/about`）、欄位下的長說明、「時間層以這台裝置的今天日期計算」。留：真的影響填寫的一句（例：閏月不能勾的原因）、重複鐘點的選擇、錯誤提示（改短）。進階設定的收合保留。
- **帳號頁**：登入與註冊表單精簡；命盤清單改 Astryx `List`；額度一行；刪除區保留三個動作與確認對話框（文案改短，仍要寫明不可復原）。
- **可改**：`src/screens/{ChartInputScreen,AccountScreen,SavedChartLoader}.tsx`、`src/input/**`、`src/account/**`、`src/styles/{input,account}.css`、`src/testids.ts`、`test/{lunar-year,logic}.test.ts`（只修文案斷言）。
- **不可改**：e2e、`App.tsx`、`src/chart/**`、`src/agent/**`。
- **驗收**：兩頁在 1440 與 390、亮暗都走完：排一張盤（國曆與農曆閏月各一）、三種錯誤提示、註冊、登入、刪一張盤。回報文案與 role 名稱的「舊 → 新」表。

#### P6-W4　命盤頁 layout 與時間軸

- **桌機**：Astryx `Layout`（主區加 `end` 欄）與 `Resizable`；不用 `Drawer`（它浮在內容上，會蓋住盤）。解讀欄沒有面板框，最多一條淡墨分隔；可收合，收合後盤置中並留一個展開鈕。盤的邊長取「可用寬」與「視窗高扣掉導覽、時間軸、間距」的小者，約視窗高八成；盤的四周不放說明。
- **手機（窄於 60rem）**：盤滿寬在上；解讀是 `BottomSheet`，`hasScrim={false}`、有 snap points（露出輸入框一行／半高／全高），盤仍可操作；輸入框聚焦時展到全高。
- **時間軸**（新 `src/chart/TimeAxis.tsx`，放盤下）：左邊本命／大限／流年三態，右邊十二段大限（歲數加宮名，標出目前大限），流年時可前後換年。取代標題列的切換與 `layer-bar`。資料與可選範圍沿用 `src/chart/time-layers.ts`，不新算；童限維持現有行為；不能選的要有原因。保留 radio 語意與「本命」等名稱（e2e 用得到）；手機可橫向捲動；鍵盤可操作。
- **刪或縮**：h1 改成只給報讀器；安星順序只留「跳過」「重播安星順序」兩個動作（accessible name 不變）；工具列說明句與長圖例刪掉，四化圖例縮成四個色點加字；兩個 `<Pending>` 刪掉，並刪 `src/components/Pending.tsx` 與 `styles/pending.css`；`talk-head` 的副標刪掉。三方四正、四化路徑兩個開關保留、名稱不變。宮位詳情（`PalaceDetail`）搬到解讀欄頂部——窄盤隱藏雜曜時它是唯一的完整清單，不可刪。
- **可改**：`src/screens/ChartViewScreen.tsx`、`src/chart/{TimeAxis.tsx,PalaceDetail.tsx,time-layers.ts}`、`src/components/Pending.tsx`、`src/styles/{chart-page,pending}.css`、`src/testids.ts`、新增 `test/time-axis.test.tsx`。
- **不可改**：`src/chart/{ChartBoard,BoardOverlay,BoardCenter}.tsx`、`src/agent/**`（`TalkSection` 原樣掛進新容器，內部是 W7 的）、`styles/{board,talk}.css`、e2e。
- **驗收**：1440（展開與收合）與 390（sheet 三個高度）截圖；Tab 順序合理、盤仍是一個停駐點；時間軸測試（三態、目前大限、停用原因）。探針：拿掉大限資料，對應的段要停用並說明原因。

#### P6-W5　盤面重繪與 SVG 註記層

- **宮格**：界格淡墨、外框濃墨、沒有填色；宮名與星名用楷體。每格的固定位置不變（宮名左上、星曜居中分三層、歲數左下、干支右下）。`data-*`、testid、aria-label 的內容照契約不動，DOM 結構可改。390 寬仍是 4×4，雜曜隱藏的 container query 行為保留。
- **墨分五色**：主星的墨色依亮度。對應表放 `src/chart/brightness.ts`（唯一決定點，型別要讓「漏一級」變成編譯錯誤）：`brightnessV4` 的 tone 與 level 對到 `--ziwei-ink-1`…；輔煞星固定用濃墨、雜曜淡墨、借星淡墨加標示。四化標記是設色的小墨點加字；生年實心、時間層外框加前綴字的規則不變。顏色不是唯一訊號。
- **註記層**（`BoardOverlay.tsx` 由量測 div 改成一個蓋住整盤的 `<svg>`，座標沿用現有的 `measure()`、ResizeObserver 與雜曜隱藏時的退回邏輯）：三方四正是乾筆連線（stroke 加 `feTurbulence` 位移濾鏡，對宮用點線）；四化路徑是設色筆觸加落點圓；時間層命宮外框保留滑動過渡。線一律畫在文字底下。
- **AI 註記**：`BoardState` 加 `annotations: readonly PalaceId[]`（順序就是編號，從 1 起；純前端欄位，不進 wire）。畫法是花青暈染（SVG 的靜態版，W8 的 shader 之後疊在同一位置）加編號墨點。新落的註記帶 `data-fresh`，使用者聚焦或滑過那一宮後才轉乾。使用者自己的聚焦是濃墨細框，**不可用花青**。這包只負責畫與測試，資料由 W7 接上。清掉 `.palace[data-annotated]` 死碼。
- **動效**：只有落下、暈開、乾掉三種；安星順序保留（改成落墨式淡入）；`prefers-reduced-motion` 時直接出現。
- **可改**：`src/chart/**`（`TimeAxis.tsx`、`PalaceDetail.tsx`、`time-layers.ts` 除外）、`src/styles/board.css`、`src/testids.ts`、`test/{chart-board,board-state}.test.ts(x)`。
- **驗收**：既有命盤測試全綠；新測試：註記編號、AI 註記與使用者聚焦在 DOM 上可分辨、對應表每一級都有值、三方四正 4 條線。探針：拿掉 sanfang 狀態，線消失。1440 與 390、亮暗截圖對照 `r2-pick.html`。

#### P6-W6　後端接上小結卡

- **catalog 與轉換**（`packages/contracts/src/summary-card.ts`）：加 catalog id、元件名常數（卡、宮位籤、引文、追問四種）與純函式 `toA2uiOperations(input, {toolUseId, asOf})`，回傳 A2UI v1.0 訊息：`{version:"1.0", createSurface:{surfaceId, catalogId}}` 與 `{version:"1.0", updateComponents:{surfaceId, components:[{id, component, ...props, children:[id]}]}}`，根元件 id 是 `root`。引文元件只帶單元鍵、主題與 asOf。
- **工具**（`apps/api/src/agent/card-tool.ts`）：回傳 `activity: {activityType:"a2ui-surface", content:{a2ui_operations}}`；註冊進 AI 端點；移除 `show_source`、`sourceCardCheck`、`UiState.sourceCard` 與 contracts 裡只剩它在用的東西（先查消費端）。
- **系統提示**：改成「查完斷語先呼叫一次 show_summary，再用自己的話解讀」（措辭照 `apps/api/test/card-tool.smoke.test.ts` 的 `probeSystemPrompt`，然後把那段替換邏輯刪掉、改用正式提示）；檔頭註解的「畫面上也要有同一句」改成 `/about`。
- **落庫**：新 migration——每筆 activity 一列（對話 id、tool_use id、型別、內容），外鍵 cascade；與對話紀錄同一個 transaction 寫入 `AgentRunResult.activities`；重整用的對話 API 一併回傳。刪對話與刪帳號後要查不到（照 P3-1 的 SQL 斷言方式測）。
- **出處端點**：`GET /charts/:id/sources` 改成逐單元回報（每個鍵各自是可用或不可用），不再缺一個就整包 400；格式錯誤仍是 400。
- **證明是合法的 v1.0**：測試裡用 `@a2ui/web_core@0.15.0`（devDependency，不可進 `apps/web` 的 bundle）把 `toA2uiOperations` 的輸出餵進 `MessageProcessor`（用法見 `AGENTS.md`「AG-UI」與 P6-P1 那一列）。它相依 zod 3，repo 是 zod 4；裝不起來就退回用 A2UI 官方 repo 的 v1.0 JSON Schema 驗，並回報。
- **可改**：`packages/contracts/**`、`packages/agent/**`（只在需要時）、`apps/api/**`。**不可改** `apps/web/**`。
- **驗收**：`pnpm exec vitest run packages apps/api` 全綠；`CARD_SMOKE=1 pnpm exec vitest run apps/api/test/card-tool.smoke.test.ts`（約 US$0.3）出卡 ≥ 4/5 且出卡後有解讀文字；`apps/api/test/agent.smoke.test.ts` 的出處情境改成小結卡並通過；實打未登入 401、別人的對話 404。探針：單元不在這張盤的讀本被拒；跨日重整還原同一個 asOf；送出不在 catalog 的元件名，測試變紅。
- **注意**：這包做完到 W7 做完之前，畫面沒有出處（舊面板失效、新卡還沒接）。兩包連著做，中間不部署。

#### P6-W7　前端小結卡與解讀串流

- **渲染器**（新 `src/a2ui/`）：吃 `a2ui_operations` 產出 React；只認 contracts 的 catalog id 與四種元件，props 用 contracts 的 schema 驗；不認得的 `activityType`、catalog、元件名一律不畫。
- **接線**：`run-turn.ts` 接 `onActivitySnapshotEvent`；`chat-state.ts` 的 reducer 處理 `ACTIVITY_SNAPSHOT`（依 messageId 取代）；`transcript.ts` 用對話 API 回傳的 activity 還原，放在對應工具呼叫的位置。刪掉 `SourceCards` 面板與 `sourceCard` 狀態。
- **卡的長相**（沒有卡片框）：主題名大字楷體；宮位籤一列一個——編號墨點、宮名、該宮主星與四化（取自命盤 DTO，不是模型給的）；引文用楷體、左側一道花青筆觸，下面一行小字是來源名與授權短標（一律走 contracts 的 `sourceDisplay`／`licenseLabel`），倪師單元多一個短標；單一則取不到時只有那一則顯示取不到；追問是底線式的按鈕。
- **互動**：點宮位籤 → 聚焦那一宮；最新一張卡的宮位 → `BoardState.annotations`（盤上出現同樣的編號）；點追問 → 當成使用者的下一句送出，回答進行中或有反問待答時停用。
- **其餘對話**：AI 的話用黑體、單一字級、行長 35–40 字；思考摘要維持收合；工具過程縮成一行淡墨小字；「已取消」、反問、錯誤與額度提示保留但改短；空狀態改成兩三個起手問題加輸入框（placeholder「問這張盤」）。
- **起點**：先把分支 `p6-w6` 合進 main（W4、W5 合進之後），W7 做完兩包一起驗收、一起合；合併後跑 `pnpm db:migrate`。W6 留下的 web 消費端（typecheck 8 錯）：`ChatPanel.tsx`、`agent/ui-state.ts`、`agent/use-agent-chat.ts`（`sourceCard` 狀態與 `closeSourceCard`）、`api/account.ts`、`test/source-cards.test.tsx`；另有 `SourceCards`／`fetchSourceCards`（unavailable 只帶 key）、`toWire`／sanitize 的 `sourceCard`、`tool-labels.ts` 的 `show_source`、testids 的 `sourceCard`／`sourceCardsFoot`、e2e 的 `ni-layer` 與 `account-ai`（e2e 留 W9）。後端快照不再有 `sourceCard`，web 的 parse 目前會要求它。`disclaimer-placement` 的 `ChatPanel.tsx` 豁免要重評。
- **可改**：`src/a2ui/**`、`src/agent/**`、`src/api/account.ts`、`src/styles/talk.css`、`src/testids.ts`、`test/agent-chat.test.ts`、`test/source-cards.test.tsx`（改寫成小結卡的測試）。
- **驗收**：vitest——重播事件得到卡片、點宮位籤改盤面狀態、有反問待答時追問停用。探針：陌生的元件名不畫；一個單元取不到只壞那一則。瀏覽器實測真的問一題（約 US$0.06）：出卡、盤上有編號、點宮位籤、重整後還原。不跑 e2e（留給 W9）。

#### P6-W8　fx 層

- **三支自己寫的 WebGL2 shader**（新 `src/fx/`，整個是一個延遲載入的 chunk）：① 紙的纖維顆粒——畫一次成貼圖就停；② 花青暈開——AI 註記落下時從宮中心不規則擴散約一秒後定住，新落的墨在乾掉之前對游標或觸控有極輕的濕潤反應；③ 乾筆——三方四正與四化線畫出時的飛白。每一支都要有「畫完就停」的閒置狀態，不可常駐 `requestAnimationFrame`。
- **能力閘門**：WebGL2 取得到、沒有開「減少動態效果」、沒有開省流量。不成立時**不下載** fx chunk，畫面就是 W5 的靜態 SVG。分頁隱藏或畫布捲出視窗時停畫；context lost 時靜默退回靜態；DPR 上限 2；canvas 是 `aria-hidden`、`pointer-events:none`。
- **幾何**：取 W5 `measure()` 的同一份（在 `BoardOverlay.tsx` 開一個出口，只動那一處）。
- **可改**：`src/fx/**`、`src/App.tsx`（掛載一處）、`src/chart/BoardOverlay.tsx`（幾何出口一處）、`src/styles/base.css`、新增 `test/fx-gate.test.ts`。
- **驗收**：fx chunk gzip 實測值（目標 15 KB 以內）；三頁首載 JS 不高於基準；閘門測試（模擬沒有 WebGL2、減少動態、省流量，動態 import 都不發生）；用 Playwright 確認畫布有畫出東西、減少動態時 fx 的請求數是 0；1440 與 390 各錄一段落墨的過程給主線看。**未覆蓋要寫明**：真機的流暢度只能請使用者看。

#### P6-W9　總驗收

- e2e 依各包回報的「舊 → 新」表全面更新；axe 的畫面名單加上 `/about`、小結卡、bottom sheet 展開；桌機與 390 兩個專案。
- Impeccable 收尾（在 `apps/web` 下）：`impeccable first-viewport`、`impeccable detect --json --changed`；派 `impeccable:impeccable-finish-reviewer`（給它方向契約、兩種寬度的截圖、`r2-pick.html` 當對照、craft-floor 的路徑）；照它的處置字修一輪；派 `impeccable:impeccable-documenter` 重寫 `apps/web/DESIGN.md`（既有的檔案要先問使用者是覆寫、合併還是更新）。
- 清掉 `src/testids.ts` 裡沒人用的值；確認 `responsive.css` 只剩 reduced-motion；`rg "<Pending"` 0 筆。
- `pnpm deploy:local:up`，`GET /health` 的 knowledge 是 ready；完整 e2e 一次（P6 的最後一次）；三頁首載 JS 與 fx、字型的數字寫進本檔。
- 本檔瘦身：P2–P5 與 P6 的表收成結案摘要（現在已超過 30 KB 的上限），判斷理由留在各自的 commit。

**已知未覆蓋（P6）**：手機 a1 在舊 UI 就紅（出生時間觸控輸入）；W1 的 CSS 拆分沒有逐頁截圖比對；模型會不會出卡是機率（兩輪各 5 題、同一張盤）；真機與手機上的 shader 流暢度；只測 Chromium。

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
  - 主格局的繁體格名與約 130 條條件標籤由子 agent 人工從簡體轉，差分只比簡體，繁體字沒有機械驗證。已由 P2-1 的對照測試結清（0 筆要修）。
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
  - 頁面重新載入後從後端重播對話（`MESSAGES_SNAPSHOT`）。
  - 取消之後，前端畫面留著半截回答，後端沒有保存它。P3 要決定是否另存一份只供顯示的紀錄。
  - 官方 client 每一輪都送出完整的訊息紀錄（含 reasoning 訊息），後端只取尾端。對話一長請求就變大，P3 要改成只送新訊息或設上限。
  - 額度用盡與限流（429）、模型拒答、每位使用者的用量歸屬標頭、長對話的 prompt caching。
  - 瀏覽器的 network 面板沒有逐筆看（跨來源的請求成功，只能證明 CORS 可用）。
- **普查數字來自一次性的 Python 腳本**（`data/derived/census/census.py`，不在版控內）。P2 的 TS 管線必須重現 §0 的那組數字。
- **入庫大小只有估計**：原樣一張表約 20–35 GB；正規化後的「盤↔句子」關聯有 4.4 億列。兩者都還沒實測。
- **Astryx 探針沒有覆蓋到的**：手機寬度、鍵盤操作與螢幕閱讀器、`Chat` 系列元件、繁體中文字型、與 Impeccable 設計方向的配合、基礎 JS 偏大的成因。P4 處理。
- **NVIDIA 的金鑰已填入 `.env` 但還沒有被任何程式讀取**，P2 接 auto-ontology 時才驗證。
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

本機實驗資料庫的容器 `ziwei-lab-lab-postgres-1` 目前在跑，裡面還沒有資料。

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
