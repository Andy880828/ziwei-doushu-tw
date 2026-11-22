# 紫微斗數台灣版

給台灣使用者的紫微斗數排盤與 AI 解讀網站。探針階段已結束，目前只有排盤引擎的驗收工具，尚無產品程式。

- 現在做到哪：[`docs/PROGRESS.md`](./docs/PROGRESS.md)
- 要做什麼：[`docs/PRD.md`](./docs/PRD.md)
- 怎麼做：[`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md)
- 接下來：[`docs/ROADMAP.md`](./docs/ROADMAP.md)

## 來源與授權標註

本專案參照並改寫自 [Renhuai123/ziwei-doushu](https://github.com/Renhuai123/ziwei-doushu) 的排盤引擎（MIT License）。
該引擎所依據的安星與曆法規則來自 [iztro](https://github.com/SylarLong/iztro)（MIT License）與 [lunar-javascript](https://github.com/6tail/lunar-javascript)（MIT License）；本專案以自己的實作重寫，不以它們為相依套件，曆法資料表（農曆月表與交節時刻）由 lunar-javascript 1.7.7 匯出。三份授權全文見 [`packages/engine/LICENSES/`](./packages/engine/LICENSES/)。

本專案使用了 **紫微斗數開源解讀數據集 v4.0**（674,976 張命盤 × 13 維）
來源：https://github.com/Renhuai123/ziwei-doushu
作者：王多魚AI

其中引用的倪海廈《天紀》原話著作權歸原權利人，僅供非商業的學習研究使用（CC BY-NC-SA 4.0）。古籍原文屬公有領域。

本專案內容為傳統命理的文本演繹，僅供學習與文化交流，不構成醫療、婚姻、投資等任何建議。
