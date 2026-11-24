---
version: 1
slug: "src-screens-chartviewscreen-tsx"
primary_target: "src/screens/ChartViewScreen.tsx"
related_targets: ["src/App.tsx","src/screens/ChartInputScreen.tsx","src/screens/AccountScreen.tsx"]
---

# 命盤頁（/chart）與全站外殼

範圍：命盤與解讀頁；排盤、帳號、關於三頁沿用同一個世界。訪客模式：Operate。

- 使用者：自己與身邊的人自用，不商用；桌機與手機並重。
- 任務：看懂自己的盤；問 AI，看它在盤上指給你看；每一句引文都知道出處。
- 主要動作：問這張盤（輸入框）。
- 限制：命盤 4×4 十二宮的地支位置與宮內資訊的種類不可改。宮格文字永遠是 DOM。聲明與警語只在「關於」頁。
- 地雷：科技 SaaS 後台感；仿古文創（做舊紙、滿版毛筆字、印章亂蓋）；AI 自述的文字。
- 已淘汰：預報圖（現行）、三峽藍染、石刻星圖拓本。

## Direction contract

THESIS：命盤是一張用墨畫在紙上的界格圖。墨分五色就是星曜的亮度；AI 講到哪一宮，一滴花青就在那一宮暈開。拒絕紫金星空，也拒絕「卡片加聊天視窗」的 AI 產品版型：整頁沒有一個卡片框。

OWN-WORLD：冷白宣紙為地（不是米黃），焦、濃、重、淡、清五階的墨；唯一的強調色是花青，只給 AI 的指盤；四化用設色四色（石綠、赭石、花青系的藍、胭脂）。界格是淡墨細線、外框濃墨；連線是乾筆筆觸；編號與按鈕是不規則的墨點形。星名、宮名、標題與引文用楷體（霞鶩文楷），AI 自己的話與介面標籤用黑體——有出處的字和沒出處的字，字體不同。暗色模式是墨底，不是把紙反相。

STORY：使用者一眼看到整張盤，從墨色深淺看出哪些星有力；問一個問題，看花青落在 AI 講的那幾宮；讀到引文時知道它出自哪裡；想追問就點下一個問題。

FIRST VIEWPORT：桌機：最上方一條細導覽（命盤、排盤、我的命盤，右端是關於）；命盤置中偏左，邊長約為視窗高度的八成；盤下是大限時間軸；右側解讀直接寫在紙上，沒有面板框，可收合，收合後盤置中。主要動作是解讀欄底部的輸入框。手機：盤滿寬在上，時間軸在盤下，解讀是從底部拉起的 sheet。

SIGNATURE（招牌動作）：落墨。AI 指盤時花青從宮的中心暈開（WebGPU 可用時是真的擴散，沒有時是靜態的暈染），並標上與解讀欄相同的編號；新落的墨在你聚焦過之前保持濕潤的亮度。動效文法：只有「落下、暈開、乾掉」三種，沒有彈跳與滑入。

FORM：重骰後自己的候選清單第 1 名（水墨宣紙），使用者在決策頁選定；骰子該輪指定的是第 3 名（漆器螺鈿）。seed:ff94a893b96c058b。選定的首屏草圖：`.impeccable/mocks/decision/r2-pick.html`。

FINISH：unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

## 未決

- 暗色（墨底）的色票還沒定；W2 做主題時一起定，亮暗都要過對比。
- 星名是否改成傳統的直書：使用者說命盤格式不可改，現行是橫排，先維持橫排，不主動改。
