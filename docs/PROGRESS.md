# 現況

> **新 session 從這裡開始。**
> 要做什麼 → PRD.md｜怎麼做 → ARCHITECTURE.md｜接下來 → ROADMAP.md

**最後更新：2026-11-23**

## §0 接手速覽

- **交接狀態**：P0 探針全部做完。**P1（領域模型與引擎）全部完成，待使用者審查**：P1-1 到 P1-14 都已驗收並 commit。新引擎不依賴 iztro 與 lunar-javascript，在上游口徑下與上游逐盤相同（本命盤、時間層、格局、農曆輸入、真太陽時）；台灣口徑（民國年、宮名慣用語、台灣日光節約、縣市經緯度、`chartFromBirth` 入口）以邊界案例測試守住。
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
  - 上游引擎的速度：單執行緒每張盤約 20 毫秒，輸出約 8 KB。
  - AG-UI 探針（`@ag-ui/*` 1.0.5、NestJS 12.6、`claude-sonnet-5-5`）：Node 端 13 個情境 13 通過；16 個 run 共 415 個事件、17 種事件型別全數通過官方 JSON Schema，15 個完整的 run 通過順序檢查。在轉接器注入兩個錯誤（多一個欄位、漏送 `TOOL_CALL_END`）時，兩道檢查各自在正確的事件上變紅。Chrome 158 實跑串流、前端工具、反問續跑、取消四個情境皆通過，console 0 筆錯誤與警告。
  - 取消：前端中止後 4 毫秒內 SDK 丟出 `APIUserAbortError`，之後收到 0 個事件；該請求在 undici 層以 `AbortError` 結束。閘道連線是 HTTP/2，socket 關閉次數是 0。
  - 實驗資料庫：PostgreSQL 17.12、pgvector 0.8.7，`127.0.0.1:54329`。
  - LiteLLM（`@anthropic-ai/sdk` 1.12.0）：9 項通過、0 失敗。
  - Astryx 0.7.17（React 19.3、Vite 8.3、pnpm）：型別檢查與正式建置通過，一整輪互動的 console 是 0 筆錯誤與警告。
- **下一步**：使用者審查 P1（重點見下方「已知問題」裡標「待審」的四項）。審查通過後開 P2（資料入庫與 ontology），先在本檔加 P2 工作包。
- **動手前只要讀**：`AGENTS.md` 全文；做引擎加讀 ARCHITECTURE.md 的「引擎」一節與 `packages/engine/baseline/cli.ts` 的檔頭；做 AG-UI 加讀「AI 互動」一節。

## P1 工作包

每一列是一個可以獨立驗收的工作包，大小以一個新 context 做得完為準。驗收指令裡的 `<候選>` 是 `baseline/candidates/engine.ts`（P1-2 建立，之後每包往裡面加；路徑寫法見 AGENTS.md「引擎」）。

**每一包都適用的規則**

- 上游 clone（`E:\github_and_my_repo\ziwei-doushu`）唯讀。規則的出處是它的 `lib/ziwei/` 與 `node_modules/iztro/`、`node_modules/lunar-javascript/` 的原始碼（都是 MIT）。
- 不可把 iztro 或 lunar-javascript 加進本 repo 的相依；不可改 `golden-manifest.json`；除了 `candidates/engine.ts`，不可改 `baseline/` 底下的檔案（標明「先加關卡」的包除外）。
- 引擎是純函式：不讀時鐘、不讀本機時區、不做 IO。
- 回報：改了哪些檔、驗收指令輸出的最後一行（「差分結果：…」）、沒做到的部分。驗收不過不算完成，也不可用 `--allow-missing` 或縮小 `--shard` 讓它過。
- 主線收到回報後自己重跑驗收指令，再 commit。

| 編號 | 狀態 | 範圍 | 可改的檔案 | 驗收（預期結果） |
|---|---|---|---|---|
| P1-1 | ✅ 完成並驗證 | `packages/domain`：天干、地支、宮位、星曜（識別碼、分類、繁體名、上游名）、亮度、四化、五行局、時間層、性別。把 vitest 裝進 workspace。值以 `baseline/upstream-inventory.json` 為準。**未對照清單**：時間層與性別在清單裡沒有，是自訂值，P1-11 定輸出形狀時要重審時間層 | `packages/domain/**`、根目錄的測試設定 | typecheck 0 錯誤；`pnpm test` 14/14（70 星＝14＋28＋6＋22、12 宮、7 級亮度雙向對照）；刪掉天府的探針讓 2 個測試變紅並指出「天府」 |
| P1-2 | ✅ 完成並驗證 | 曆法層：資料表產生器（開發期工具，讀上游的 lunar-javascript 匯出 1899–2101 年的農曆月表與節氣時刻）、公曆轉農曆、閏月、干支、兩種四柱。建立 `<候選>`。放進上游與兩個套件的 MIT 授權全文，README 的來源標註補上 iztro 與 lunar-javascript。建議派工時指定 `model: "opus"` | `packages/engine/src/calendar/**`、`packages/engine/tools/**`、`packages/engine/LICENSES/**`、`<候選>`、`README.md` | `pnpm baseline diff --candidate <候選> --suite calendar,natal@lunar` → 主線全量重跑：1,555,944 筆、不一致 0、未覆蓋無；把閏月口徑換成 prev-month 的探針，有 22,176 筆變紅。`gen:calendar --check` 對 lunar-javascript 比 74,104 天 × 12 時辰，加上每個交節時刻的前一秒與當秒，0 筆不一致；產生器重跑逐位元組相同。**未驗**：另外三種閏月口徑要到 P1-8 的 `natal-leap` 才驗 |
| P1-3 | ✅ 完成並驗證 | 骨架：命宮、身宮、十二宮宮名與宮干、五行局、命主身主、陰陽男女。含預設閏月口徑（月中分界）對月份的影響 | `packages/engine/src/chart/**`、`<候選>` | `--suite natal@frame` → 主線全量 674,976 筆不一致 0；探針宮干差一位只紅在 `palaces[i].stem` |
| P1-4 | ✅ 完成並驗證 | 主星：紫微定位、十四主星、空宮與借對宮 | 同上 | `--suite natal@majors` → 主線全量 674,976 筆不一致 0；探針天府軸差一位紅在 `palaces[i].majors` 等 |
| P1-5 | ✅ 完成並驗證 | 十四顆輔星煞星（左右昌曲魁鉞祿馬、羊陀火鈴空劫），含上游對魁鉞的修正與吉煞分類 | 同上 | `--suite natal@aux` → 主線全量 674,976 筆不一致 0；探針把辛年魁鉞改回 iztro，紅 721 筆全在辛年寅午宮（`--sample`） |
| P1-6 | ✅ 完成並驗證 | 其餘 42 顆雜曜（非主星共 56 顆，扣掉 P1-5 的 14 顆），含上游對截空、副截、大耗、旬空、副旬的修正與補上的劫煞、龍德 | 同上 | `--suite natal@misc` → 主線全量 674,976 筆不一致 0；探針拿掉截空陰干對調、大耗移位各自紅在對應星（`--sample`） |
| P1-7 | ✅ 完成並驗證 | 亮度表、生年四化、大限（年齡區間與順逆） | 同上 | `--suite natal@brightness,natal@sihua,natal@decadal` → 主線全量 674,976 筆不一致 0；三個探針（天機丑宮亮度、辛年四化順序、大限順逆）各自紅在對應欄位（`--sample`）。亮度只做全書派一套（上游預設） |
| P1-8 | ✅ 完成並驗證 | 組裝成整張盤（含各宮內星曜的順序、輸入的回顯）、三種非預設閏月口徑、虛歲與目前大限（「現在」是參數）。排盤用的年干支、月、日、時辰支只在 `src/chart/basis.ts` 決定。非預設口徑上游走 `byLunar`：日超過該月天數就夾到月底（之前各包只錯在日用了 `raw.day`）。宮內星序：主星、輔煞、雜曜 early、被搬動的魁鉞、雜曜 late | 同上 | `--suite natal,natal-wide,natal-leap,as-of` → 773,930 筆不一致 0；探針（星序調換只紅完整 `natal`；byLunar 日改回 `raw.day` 紅 `natal-leap`；虛歲偷讀時鐘紅 `as-of`）。未驗：閏十二月（資料表範圍內不存在，只有斷言守著） |
| P1-9 | ✅ 完成並驗證 | 真太陽時：均時差、經度與時區修正、四種晚子時規則、換日。不依賴 P1-2 以後的包 | `packages/engine/src/time/**`、`<候選>` | `--suite true-solar` → 主線全量 200,000 筆不一致 0；三個探針（經度符號、子時邊界、next-day 不進位）各自紅在對應欄位。**未驗**：鐘點不合法丟錯與不存在日期只有單元測試，關卡沒覆蓋 |
| P1-10 | ✅ 完成並驗證 | 整體驗收（主線自己做，不派工） | — | `pnpm baseline diff --candidate <候選>`（不帶 `--suite`、不帶 `--sample`）→ 主線 2026-11-23：1,854,898 筆輸入、121 個分片，不一致 0，未覆蓋無。加上時間層、格局、農曆輸入後重跑：2,895,762 筆、231 個分片，不一致 0，未覆蓋無（55 秒） |
| P1-11 | ✅ 完成並驗證 | 拆兩段：a 加 `horoscope` 關卡並重建基準（200,000 筆；manifest +220／−0；self-test 7/7；探針 liunian-ji 只紅 horoscope/0）；b 實作：`--suite horoscope` 200,000 筆不一致 0，探針（童限偏移、閏月下半月）全量各自紅在對應欄位。domain 的 `TIME_LAYERS` 沒有童限，等 P3 有消費端時再決定要不要加。**先加關卡**：大限、流年、流月的時間層（命宮移位、各層四化）。輸出形狀由主線先定，再加進 `baseline/suites.ts` 與 `upstream.ts`、重建基準，然後實作 | `baseline/suites.ts`、`baseline/upstream.ts`、`packages/engine/src/horoscope/**`、`<候選>` | 新關卡不一致 0；`pnpm baseline self-test` 全過 |
| P1-12 | ✅ 完成並驗證 | a ✅ 加 `patterns` 關卡（natal 全母體 674,976 筆、77 片；manifest +2959／−0；self-test 9/9；探針 pattern-never 只紅 `patterns@main`）。每個可判定格局至少命中 566 次；命中 0 的只有上游標 unreachable 的 6 條。b ✅ 定貴 27／定富 6／定貧賤 8 條（探針君子在野門檻只紅 `@dingpin` 12,250 筆＝該格命中數）；c ✅ 定雜局 8 格（探針只紅 `@dingza`）；主線併進 `<候選>` 後 `--suite patterns@dinggui,dingfu,dingpin,dingza,lunar-input` 840,864 筆不一致 0。d ✅ 主格局 41 個偵測器（48 種格名）與嚴格版合併（比 `quanshu` 參照不比格名；domain 測試保證兩者結果相同）；探針天同天梁格加分改判只紅 `@main` 24,850 筆於 `bonus`。`--suite patterns` 674,976 筆五視角不一致 0。domain 的繁體格名與約 130 條條件標籤是人工由簡轉繁，差分只比簡體，**繁體字沒有機械驗證**，上線前要人工校或接上簡轉繁術語保護表。格局名稱與條件標籤的上游簡體字串只放 `<候選>` | `packages/engine/src/patterns/**`、`packages/domain/**`（格局列舉）、`<候選>` | 各包 `--suite` 對應視角不一致 0；d 完成後 `--suite patterns` 不一致 0 |
| P1-13 | ✅ 完成並驗證 | a 加 `lunar-input` 關卡（1895–2105 × 月 × 閏 × 日 0–31 全格點加 3,840 筆異常值，165,888 筆、23 片；探針 leap-missing:2023 只紅 1,008 筆）。b 實作：只查月表，受理年份為具名常數 1900–2050（上游口徑）；查不到時引擎回 null、候選才換成上游的 0。`--suite lunar-input` 165,888 筆不一致 0；探針閏月天數取非閏月紅 57,864 筆於 `dayCount` | `packages/engine/src/calendar/**`、`<候選>` | `--suite lunar-input` 不一致 0 |
| P1-14 | ✅ 完成並驗證 | 台灣設定組：台灣日光節約時間、台灣城市經緯度、民國年、宮名慣用語。上游沒有對應的行為，不走差分，走邊界案例測試，依據來源寫在測試裡。切兩包：**b** ✅ 台灣日光節約 40 筆轉換（`gen:taiwan-dst --check` 由 ICU tz 2026e 重算，測試逐筆對照 IANA tzdb 2026f 的 `asia` 檔，兩者一致）、22 個縣市經緯度、`resolveTaiwanBirthClock`（結果分 resolved／needs-overlap-choice／needs-input-fix）；探針手改 1946 轉換日，`--check` 與 3 個測試變紅；**a** ✅ 設定組 `upstream`／`taiwan`（`src/config/profiles.ts`，只放 `chartFromBirth` 真的會讀且兩組不同的四個欄位：宮名慣用語、origin-month 閏日溢位、農曆受理年份、是否接受民國年；預設閏月口徑與晚子時規則查無台灣慣例不同的來源，沒放）；民國年（民前 n 年＝1912−n）；入口 `chartFromBirth`。探針候選改讀台灣口徑：`natal-leap/origin-month` 紅 72 筆、`lunar-input` 只紅 2051 年以後 | `packages/engine/src/config/**`、`packages/domain/**` | `pnpm test` 313/313；上游口徑下不帶 `--suite` 全量差分 2,895,762 筆不一致 0 |

相依：P1-1 → P1-2 → P1-3 → P1-4 → P1-5、P1-6 → P1-7 → P1-8 → P1-10。P1-9 只需要 P1-1。P1-11 到 P1-14 在 P1-8 之後。

重評觸發條件：任一包的子 agent 讀改超過約 15 個檔，或用量超過約 20 萬 token，就把下一個同類的包再切小（P1-6 最可能，可依「年干系／年支系／月系／日系／時系」拆，拆之前要在 `suites.ts` 加對應的視角並重建 `natal`，約 25 分鐘）。

## 阻塞中

需要使用者操作的事：

1. **決定這個 repo 自己的授權條款**。上游、iztro、lunar-javascript 都是 MIT，改寫後必須保留它們的版權聲明；新程式碼用什麼授權還沒決定。不擋目前的工作，公開前要定。

## 已知問題

- **v4 資料集由上游未公開的引擎版本產生**（`MANIFEST.json` 的 `engineCommit` 指向他們的私有 repo，日期 2026-10-15），而差分基準出自開源 repo 的 `39c0abd3`。用新引擎重算命盤去對資料集的斷語時，可能有少數盤對不上。影響範圍要等 P2 才量得出來。
- **差分沒有覆蓋到的**：
  - 還沒有關卡的行為：十二神、中國日光節約時間與鐘點換算、城市表。十二神與中國日光節約時間還沒排進工作包。
  - `patterns` 只用預設閏月口徑、1950–2026 年出生的盤；說明文字（`description`、`why`、`detail`）沒有比。上游 `patterns.ts` 的 `description` 內嵌 6 句倪師引文（第 863、881、898、933、986、1000 行），屬禁止商用，匯入知識單元時要標；`Ding*Hit.note` 是《全書》注文（公有領域）。`detectDingZa` 上游畫面沒有呼叫，帶 age 與不帶 age 兩種寫法都比。
  - **待審**：台灣口徑的宮名只把僕役改交友、官祿改事業（依據：科技紫微網〈紫微斗數宮位解說〉、大紀元 2009 年文章，寫在 `PALACE_NAMINGS` 註解）。
  - **待審**：主格局的繁體格名與約 130 條條件標籤由子 agent 人工從簡體轉，差分只比簡體，繁體字沒有機械驗證；P2 的簡轉繁術語保護表做好後要接上重驗。
  - **待審**：台灣縣市座標取自中文維基百科各縣市政府條目的資訊框（CC BY-SA，每筆帶 URL；data.gov.tw 是瀏覽器端渲染，讀不到）。只到縣市、沒有鄉鎮；澎湖只精確到秒。公開前若要改用政府開放資料，換 `packages/domain/src/taiwan-cities.ts` 的值與來源即可。台灣日光節約 1937-10-01 至 1945-09-21 的 +540 是日本標準時，不是日光節約，同樣要扣回 UTC+8。
  - `lunar-input` 的值由上游 `lunar-solar.ts` 算出，上游同樣沒有呼叫端，只證明「與上游函式一致」。上游只受理 1900–2050 年，比產品的 2100 窄；台灣設定組要不要放寬，P1-14 決定。
  - `natal-wide`（1900–1949、2027–2100 年出生）是每 37 筆取 1 筆的抽樣；`natal-leap` 只涵蓋 1950–2026 年的閏月；`true-solar` 是固定種子的 20 萬筆抽樣。它們不能證明抽樣以外的輸入沒問題。
  - 浮點數只比到小數 9 位。
  - `horoscope` 關卡的值由上游 `sihua.ts`／`yunxian-context.ts` 的函式算出，但**上游沒有呼叫端**（畫面只用目前大限與公曆年的流年干），哪個函式吃哪些參數是本關卡自己的接法（`upstream.ts` 的 `horoscopeView`）。它證明「與上游函式一致」，不證明「與上游畫面一致」。閏十二月在 1950–2100 不存在，跨年取次年干的分支沒有被驗到。
  - `natal-leap` 的 72 筆上游例外是**上游的錯誤**：origin-month 口徑下，閏月三十出生、而所閏的那個月只有 29 天（1952-07-21、1955-05-21、2017-08-21；3 天 × 12 時辰 × 2 性別）。lunar-lite 先用非閏月建日期，因此丟錯。新引擎在 `chartBasis` 這一處重現（`UpstreamOriginMonthDayError`）。**待審**：台灣口徑改成正常排盤，日取閏月本身的三十日（不夾到所閏之月的 29 日）——三十日是真實的出生日，夾到 29 會改變紫微的位置。
  - 基準綁在特定版本的上游與兩個套件上；這些版本的錯誤會被當成正確答案照抄。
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
