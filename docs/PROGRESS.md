# 現況

> **新 session 從這裡開始。**
> 要做什麼 → PRD.md｜怎麼做 → ARCHITECTURE.md｜接下來 → ROADMAP.md

**最後更新：2026-11-22**

## §0 接手速覽

- **交接狀態**：規劃完成、設計已與使用者逐項確認，repo 內只有文件，尚無產品程式碼。v4 資料集已下載、校驗並做完全量去重普查。P0 剩下的探針都在等使用者準備環境（見「阻塞中」）。
- **驗證基準**：
  - v4 資料集：77 個年份檔 SHA256 全數通過；674,976 張盤、解壓 56,577,041,818 bytes，與 `MANIFEST.json` 完全相等。
  - 全量去重：442,420,554 行 → 996,321 行不重複。其中 961,187 行是同一個樣板句的變體（列出某宮同坐的星曜）；扣掉後剩 **35,134 行、1,907,349 字**。
  - 飽和點：不重複行數在 1950–2009 年每年新增約 1.5 萬行，2010 年起每年新增不到 100 行（1950–2009 正好一個六十甲子）。
  - 上游引擎（Node 22.12）：`typecheck` 通過；`npm test` 第 19 支失敗（`registerHooks is not a function`），第 20–26 支未執行。
- **下一步**：
  1. 使用者完成「阻塞中」的環境準備。
  2. Node 升級後，在上游 clone 把 26 支回歸測試跑到全綠，記下基準。
  3. 依序做 ROADMAP 的 P0 探針：LiteLLM、Astryx × Vite、AG-UI 最小迴圈、Docker PostgreSQL。
- **動手前只要讀**：`AGENTS.md` 全文（短）；做資料相關工作時加讀 ARCHITECTURE.md 的「知識圖譜」一節。

## 進度

| 項目 | 狀態 | 備註 |
|---|---|---|
| 設計定案 | ✅ 完成並驗證 | 決定列在「接手前必知」 |
| v4 下載與校驗 | ✅ 完成並驗證 | `data/raw/v4/`，155 MB |
| 全量去重普查 | ✅ 完成並驗證 | `data/derived/census/census.json`；數字見 §0 |
| 上游測試基準 | ⬜ 未開始 | 等 Node 升級 |
| LiteLLM 實測 | ⬜ 未開始 | 等專案專用的 key 與可連線的閘道網址 |
| Astryx × Vite 試接 | ⬜ 未開始 | 等 Node 升級 |
| AG-UI 最小迴圈 | ⬜ 未開始 | 等 Node 升級 |
| 本機 PostgreSQL 17 + pgvector | ⬜ 未開始 | 等 Docker Desktop 啟動 |
| auto-ontology 對照實驗 | ⬜ 未開始 | 等 NVIDIA key 與資料入庫 |

## 阻塞中

需要使用者操作的事，依急迫性排列：

1. **升級 Node 到 22.15 以上**（建議直接用目前的 LTS）。22.12 缺 `module.registerHooks`（上游測試需要）與內建 zstd。
2. **啟動 Docker Desktop**。`docker` 指令存在（29.9.3），但 daemon 沒有在跑。
3. **在 LiteLLM 開一把本專案專用的 virtual key**，並提供開發機連得到的閘道網址。參照專案的正式網址是 Docker 內網位址，開發機是否連得到尚未確認。
4. **申請 NVIDIA 的 `nvapi-` key**（build.nvidia.com），auto-ontology 第一輪要用官方預設模型。
5. **安裝開發用的 Claude Code 外掛**：
   - `/plugin marketplace add pbakaus/impeccable`，再從 `/plugin` 安裝 Impeccable
   - `/plugin marketplace add GoogleChrome/modern-web-guidance`，再 `/plugin install modern-web-guidance@googlechrome`
   - `npx skills@latest add emilkowalski/skills`（目前只裝了其中一部分）
6. **決定這個 repo 自己的授權條款**。上游程式碼是 MIT，改寫後必須保留其版權聲明；新程式碼用什麼授權還沒決定。

## 已知問題

- **v4 資料集由上游未公開的引擎版本產生**（`MANIFEST.json` 的 `engineCommit` 指向他們的私有 repo，日期 2026-10-15）。開源 repo 的引擎之後還有更新。用開源引擎重算命盤去對資料集的斷語時，可能有少數盤對不上。影響範圍要等 P2 才量得出來。
- **普查數字來自一次性的 Python 腳本**（保存在 `data/derived/census/census.py`，不在版控內）。P2 的 TS 管線必須重現 §0 的那組數字，兩個獨立實作互相驗證。
- **入庫大小只有估計**：原樣一張表約 20–35 GB（PostgreSQL 逐值壓縮吃不到跨列重複）；正規化後的「盤↔句子」關聯有 4.4 億列。兩者都還沒實測。
- **影片來源沒有直接看過**。驗證流程的設計依據是原始英文演講「All Code Is Slop (Except Mine)」的兩篇文字整理，不是使用者指定的那支中文精華影片。

## 接手前必知

已定案、不要重新提案的決定：

- 定位：公開、非商用起步、可能轉商用。授權分層是硬需求。
- 新 repo 在 `E:\github_and_my_repo\ziwei-doushu-tw`，目前只在本機，穩定後使用者才提供 GitHub repo。**不要自行建立遠端或 push。**
- 前端純 React（不用 Next），後端 NestJS，資料庫 PostgreSQL 17。實驗在本機 Docker，正式部署到 homelab。
- 內容簡化的方式：圖譜當依據，Claude 即時寫短解讀。
- 檢索用條件鍵查表，不建向量庫。
- auto-ontology 是使用者明確要做的實驗：兩種入庫形狀各跑一次，先官方預設模型再換 Claude。
- 引擎：上游等價加台灣設定組，不做多流派規則。
- 登入：使用者名稱加密碼，不收 email；新帳號 AI 額度為零，管理員核可才開。
- 保存命盤、對話、用量；對話保留到使用者自己刪除。
- 健康內容全部保留，加免責聲明。
- 知識來源：v4 資料集、古籍原文、倪師原話 1,848 條、17 集康奈爾筆記。
- AI 可以指盤、切換時間層、反問使用者；不做校正時辰。
- LiteLLM 的接法照 `C:\Users\Andy\Desktop\stockStudy\stock-analysis-app` 的 `backend/app/clients/llm/`：模型別名 `claude-opus-5-5`、`claude-haiku-5-5`，用途對應模型，額度帳本。那邊沒有用到 tool use。

使用者偏好：決策用問答工具逐題問，每題附推薦選項。

## 快速上手

```bash
# 校驗原始資料（預期 77 個 OK）
cd data/raw/v4 && sha256sum -c SHA256SUMS.txt
```

## 更新本檔的規則

完成一段有意義的工作後更新（docs-sync hook 會在每輪有程式變更時提醒）。
只記錄：做到哪、正在做什麼、卡在哪、下一步、下一個 session 必須知道的 context。
每次更新都要改「最後更新」日期與 §0。**不要寫成工作日誌。**
