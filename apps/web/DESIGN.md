---
name: 紫微斗數台灣版
description: 水墨宣紙——命盤是一張用墨畫在紙上的界格圖，花青只屬於 AI。
colors:
  paper: "#F1F1EC"
  paper-dark: "#131412"
  ink-1-jiao: "#0C0C0C"
  ink-1-jiao-dark: "#F0F0EA"
  ink-2-nong: "#2B2B2B"
  ink-2-nong-dark: "#D6D6CF"
  ink-3-zhong: "#3E3E3C"
  ink-3-zhong-dark: "#BDBDB5"
  ink-4-dan: "#7C7C75"
  ink-4-dan-dark: "#8F8F88"
  ink-5-qing: "#8A8A82"
  ink-5-qing-dark: "#76766F"
  secondary-text: "#6C6C65"
  secondary-text-dark: "#9A9A93"
  surface: "#F6F6F2"
  surface-dark: "#1A1B19"
  popover: "#FAFAF7"
  popover-dark: "#222320"
  huaqing: "#2F5D8A"
  huaqing-dark: "#6FA3D6"
  huaqing-wash: "#2F5D8A47"
  huaqing-wash-dark: "#6FA3D640"
  sihua-lu-shilv: "#42785A"
  sihua-lu-shilv-dark: "#6DBE93"
  sihua-quan-zheshi: "#A5562B"
  sihua-quan-zheshi-dark: "#D98B5E"
  sihua-ke-tenghuang: "#8C671A"
  sihua-ke-tenghuang-dark: "#D4A93F"
  sihua-ji-yanzhi: "#B23A48"
  sihua-ji-yanzhi-dark: "#E27A86"
  error-text: "#A1313E"
  error-text-dark: "#E5BBBB"
  on-fill: "#FFFFFF"
  on-fill-dark: "#131412"
typography:
  display:
    fontFamily: "LXGW WenKai TC, Noto Serif TC, serif"
    fontSize: "2.0625rem"
    fontWeight: 700
    lineHeight: 1.2
  headline:
    fontFamily: "LXGW WenKai TC, Noto Serif TC, serif"
    fontSize: "1.75rem"
    fontWeight: 700
    lineHeight: 1.2
  title:
    fontFamily: "LXGW WenKai TC, Noto Serif TC, serif"
    fontSize: "1.4375rem"
    fontWeight: 700
    letterSpacing: "0.08em"
  quote:
    fontFamily: "LXGW WenKai TC, Noto Serif TC, serif"
    fontSize: "1.1875rem"
    fontWeight: 400
    lineHeight: 1.7
  body:
    fontFamily: "Noto Sans TC Variable, Noto Sans TC, PingFang TC, Microsoft JhengHei, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.75
  label:
    fontFamily: "Noto Sans TC Variable, Noto Sans TC, PingFang TC, Microsoft JhengHei, system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 400
  caption:
    fontFamily: "Noto Sans TC Variable, Noto Sans TC, PingFang TC, Microsoft JhengHei, system-ui, sans-serif"
    fontSize: "0.5625rem"
    fontWeight: 400
rounded:
  inner: "1px"
  element: "2px"
  container: "3px"
  page: "7px"
  brush-tail: "0 0 3px 1px"
  ink-blob: "40% 60% 55% 45% / 60% 50% 50% 40%"
  ink-dot: "46% 54% 50% 50% / 52% 46% 54% 48%"
spacing:
  "1": "0.25rem"
  "1-5": "0.375rem"
  "2": "0.5rem"
  "3": "0.75rem"
  "4": "1rem"
  "5": "1.25rem"
  "6": "1.5rem"
  "8": "2rem"
  "10": "2.5rem"
  "12": "3rem"
components:
  button-primary:
    backgroundColor: "{colors.ink-2-nong}"
    textColor: "{colors.paper}"
    rounded: "{rounded.ink-blob}"
    padding: "0 1.25rem"
  button-text:
    textColor: "{colors.ink-1-jiao}"
    padding: "0"
  button-destructive:
    textColor: "{colors.error-text}"
  input-underline:
    textColor: "{colors.ink-1-jiao}"
    rounded: "{rounded.inner}"
    padding: "0"
  ink-switch:
    textColor: "{colors.secondary-text}"
    rounded: "{rounded.brush-tail}"
    padding: "0.25rem 0 0.125rem"
  ink-switch-on:
    textColor: "{colors.ink-1-jiao}"
  segmented-on:
    textColor: "{colors.ink-1-jiao}"
    rounded: "{rounded.brush-tail}"
  nav-current:
    textColor: "{colors.ink-1-jiao}"
  time-tab-selected:
    backgroundColor: "{colors.ink-1-jiao}"
    textColor: "{colors.paper}"
    rounded: "{rounded.ink-blob}"
  time-segment-selected:
    backgroundColor: "{colors.ink-1-jiao}"
    textColor: "{colors.paper}"
  anno-number:
    backgroundColor: "{colors.huaqing}"
    textColor: "{colors.on-fill}"
    rounded: "{rounded.ink-dot}"
    size: "1.4em"
  board-pointer-ai:
    textColor: "{colors.huaqing}"
    typography: "{typography.body}"
  followup-ai:
    textColor: "{colors.huaqing}"
    rounded: "{rounded.brush-tail}"
  sihua-chip-lu:
    backgroundColor: "{colors.sihua-lu-shilv}"
    textColor: "{colors.on-fill}"
    typography: "{typography.caption}"
  sihua-chip-ke:
    backgroundColor: "{colors.sihua-ke-tenghuang}"
    textColor: "{colors.on-fill}"
    typography: "{typography.caption}"
  talk-notice:
    textColor: "{colors.secondary-text}"
    typography: "{typography.label}"
    padding: "0.5rem 0 0"
  textsize-menu:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink-1-jiao}"
    rounded: "{rounded.page}"
    padding: "0.25rem"
  textsize-item:
    textColor: "{colors.secondary-text}"
    height: "2.75rem"
    padding: "0.5rem 1rem"
  palace-cell:
    textColor: "{colors.ink-2-nong}"
    padding: "0.5rem 0.5rem 0.375rem"
---

# Design System: 紫微斗數台灣版

> 從已上線的成品反推（2026-11-25；2026-11-28 P8 W3 結案時依 W3-2a／b／c 的成品再對照一次，W3-1 審查清單「不採」的理由收在各相關段）。色值的唯一決定點是 `src/themes/shuimo/shuimoTheme.ts` 的 `ziweiColors`；本檔 frontmatter 是它的抄本（`error-text` 由 Astryx 依 `palette.danger` 產生），不一致時以主題檔為準並回頭更新本檔。改主題後要 `theme:build` 再 `astryx theme add shuimo`；產生檔不手改。

## Overview

**Creative North Star: "墨畫在紙上的界格圖"**

命盤是主角：一張冷白宣紙上的 4×4 界格，外框濃墨、界格清墨細線、格子不填色。桌機上盤是橫向長方形，一屏看完；字級跟著盤放大，但有下限。星曜的亮度用墨分五色表達。AI 講到哪一宮，一滴花青就在那一宮暈開、圈上花青外框、標上與解讀欄相同的編號，盤邊同時寫出「AI 在看什麼」；花青是整個系統唯一屬於 AI 的顏色。四化是資料系列，用設色四色。

整頁沒有卡片框，也沒有陰影：解讀欄直接寫在紙上，分組靠楷黑兩種字、留白與一條清墨線。控制件去掉底色塊——輸入框是一條底線，開關與分段選項是一行字加墨線，主要按鈕是一顆不規則的墨點。全站底下鋪一層冷白長纖維紙紋，fx 與靜態後備是同一張。頁首左端是 LOGO「北辰」（一顆墨點加一道缺口的繞行弧，單色 currentColor），不放站名文字。暗色是墨底（自己定的色票），不是把紙反相。

動效只有三種文法：**落下、暈開、乾掉**。換頁是舊畫面淡出、新畫面從微糊收成清楚；切亮暗是新配色從按下處像墨一樣化開。沒有彈跳、沒有滑入。裝飾層是延遲載入的 WebGL2；沒有它時靜態的 SVG／CSS 畫面完整。

**Key Characteristics:**
- 冷白宣紙地＋紙紋＋五階墨；花青只給 AI；四化四色只給四化（胭脂另兼錯誤與破壞性動作，但從不出現在盤上）。
- 有出處的字用楷體（霞鶩文楷），沒出處的字用黑體（Noto Sans TC）。
- 沒有卡片框、沒有陰影；分隔只用一條清墨線，彈出層也只是一條清墨細框。
- 圓角 0–3px 的筆畫收邊；凡是「點」與「鈕」都是不規則墨形；底線類收尾是筆鋒提起。
- 粗墨線（3px）只表示「目前／選中／開」；語義在 DOM 與 SVG，裝飾在 shader。

## Colors

冷灰白的紙、無彩的墨，加上兩組嚴格分工的設色：花青（AI）與四化四色（資料）。

### Primary
- **焦墨／濃墨**（`ink-1-jiao`、`ink-2-nong`）：主要動作、目前頁、選中、使用者自己的聚焦、盤的外框。Astryx 的 accent 就是濃墨，不是彩色。

### Secondary
- **花青**（`huaqing`，暈染用 `huaqing-wash`）：AI 指盤的暈染與宮格外框、AI 編號墨點、盤邊一行裡 AI 的那一句、小結卡宮位籤的編號與選中暈、引文左側筆觸、AI 可以接著回答的問題（追問與起手題目的花青底線）。暗色的暈改用 55% 的 `huaqing`（`huaqing-wash` 疊在墨底上像水漬）。

### Tertiary
- **四化設色**（`sihua-lu-shilv` 石綠／`sihua-quan-zheshi` 赭石／`sihua-ke-tenghuang` 藤黃／`sihua-ji-yanzhi` 胭脂）：生年四化是實心小墨點加字（字色 `on-fill`），時間層四化是同色外框；路徑線與落點圓讀同一個變數。祿、科要當 11px 粗體小字（`.star-sihua`）用，亮色已壓到文字級 ≥ 4.5（石綠 #4F8F6B→#42785A、藤黃 #A67A1F→#8C671A，只降明度）；權、忌本來就 ≥ 4.5，四色一律守文字級。
- **錯誤與破壞**（Astryx 的 `--color-error`＝胭脂、字用 `error-text`）：欄位錯誤、頂端摘要、刪除類按鈕。
- **警示框色**（Astryx 的 `--color-border-warning`）：只給倪師引文的側條與「非商用」小框、日光節約重疊選擇的側條。

### Neutral
- **宣紙**（`paper`）：全站地色與盤底。**面**（`surface`）、**彈出層**（`popover`）比紙浮一階，只給 Astryx 的 dialog、sheet、選單。
- **墨五階**：焦＝內文與亮星；濃＝宮名、盤框、輔煞星；重＝平與陷的主星、查不到亮度、盤面事實小字；淡＝不、閒陷、借星、雜曜（只過大字 3:1，小字改次要字色）、停用；清＝只給格線與分隔線，不給字。
- **次要文字**（`secondary-text`）：內文等級的次要字。紙紋中等強度下它落在纖維芯上最低約 4.1:1、平均紙面 ≥ 4.6:1。

### Named Rules
**The 花青只屬於 AI Rule.** 花青只出現在 AI 產生、指向盤面或出處的東西上。使用者自己的聚焦、選取、hover、鍵盤焦點一律是墨；AI 指盤時使用者的濃墨內框讓開，同一格不會有兩個框。四化與花青不可撞色（「科」改用藤黃就是因此）。

**The 墨分五色 Rule.** 亮度 → 墨階只有一個決定點 `src/chart/brightness.ts`：廟旺焦、得利濃、平與陷重、不與閒陷淡；查不到亮度是重墨（查不到不等於落陷）。暗色下輔煞星降一階。亮度字永遠留在星名旁，顏色不是唯一訊號。

**The 配對才算數 Rule.** 每一組前景／背景都登記在 `test/theme-contrast.test.ts`（內文 ≥ 4.5、大字與線條 ≥ 3，亮暗各驗；紙紋三組濃度都驗）。主題變數的 `[亮, 暗]` 值內不可有逗號；亮暗相同寫成單一字串。

## Typography

**Display Font:** LXGW WenKai TC 霞鶩文楷（400、700；fallback Noto Serif TC, serif）
**Body Font:** Noto Sans TC Variable（fallback PingFang TC, Microsoft JhengHei, system-ui）

**Character:** 楷體是「有出處的字」——星名宮名、標題、段標、盤面事實、引文、開關；黑體是「沒出處的字」——介面標籤與 AI 自己的話（含總覽的白話）。一眼分得出誰在說話。

### Hierarchy
- **Display**（楷 700，3xl，行高 1.2）：小結卡主題名。
- **Headline**（楷 700，2xl，行高 1.2）：中宮的五行局、總覽的段標、頁面 h1。
- **Title**（楷 700，xl，字距 0.08em）：「AI 解讀」「逐項看盤」、宮位詳情標題。
- **Quote**（楷 400，lg，行高 1.7，行長 ≤ 38em）：引文、反問的問題。
- **Body**（黑 400，base 16px，行高 1.75，行長 ≤ 38em）：AI 解讀與總覽白話，只用一個字級；盤邊一行也是 base。
- **Label**（黑 400，sm）：supporting、圖例、出處行、「你問」、時間軸歲數。
- **Caption**（黑，2xs）：亮度字、四化字、宮的歲數與干支、雜曜。

字級由 Astryx 依 base 16、級距 1.2 產生；觸控且寬 < 1024px 時小字級各放大一級距。**盤上字級另算**：盤寬 > 48rem 時以盤寬（桌機另受視窗高度限制）的 1% 為單位放大，並有下限——主星 ≥ 22px、宮名 ≥ 16px、輔星 ≥ 14px、雜曜 ≥ 12px、歲數干支與亮度／四化小字 ≥ 11px；倍率與下限只寫在 `board.css` 一處。寬盤的 `clamp()` 上限（主星 2.5rem、宮名 1.625rem、中宮五行局 3rem 等）是寫死的 rem、不在 Astryx 字級表裡，這是刻意的：它們跟著盤寬而不是跟著字級表走（P7 A0 寬盤下限的決定），不要為了「全部取 token」把它們改掉。

**解讀欄字級另有三階**（標準／大／特大）：欄內把 `--font-size-*` 整組上移一階或兩階（即 ×1.2、×1.44，頂端夾在 5xl），並把 `--text-*-size` 一起重新指向，所以欄內任何取 token 的字都跟著放大；盤、頁首、表單在欄外，不動。輸入框與送出鈕也跟著放大（說明字單行省略號，不折行）：調大字級的人最需要輸入框跟著大，舊的「輸入框固定標準字級」例外已刪（它本來就被 Astryx 內層的 `--text-*-size` 蓋掉，是假旋鈕）。唯一的例外是字級選單的選項，固定 1rem（選單在 top layer，不在 `.talk-scale` 之內）。選擇記在瀏覽器，重新整理後還在。特大字級下段落格約占欄高四分之一，這是使用者選的大，不另外縮。

### Named Rules
**The 有出處用楷 Rule.** 星名、宮名、引文、標題、盤面事實用楷體；AI 生成的句子、介面標籤、數字說明用黑體。不可把 AI 的話設成楷體。

**The 字級下限 Rule.** 中文本文 16px；淡墨只能用在大字，小字的「淡」換成次要字色；盤放大時有下限，盤縮小時不低於下限。時間軸是主要操作，宮名桌機用 base，不當註腳。

## Layout

- **頁首：** 一條細導覽，沒有色帶、沒有頁尾。左 LOGO（2.5rem 點擊範圍）、主導覽「排盤・命盤・我的命盤」；右端「關於」、亮暗圖示鈕、帳號入口（未登入是「登入」，已登入是墨點＋名稱＋可轉向的小 chevron，展開 Astryx 選單）。≤ 40rem 主導覽換到第二行並可橫捲。
- **單欄頁：** 排盤、帳號、關於、空狀態同一欄寬 40rem、同一左界（切頁籤標題不跳）；排盤表單本身 34rem。關於頁行高 1.8。
- **命盤頁（兩欄）：**「兩欄 vs sheet」的條件只有一個決定點 `src/chart/layout-query.ts`：寬 > 60rem，或（寬 > 48rem 且橫向且高 ≥ 37.5rem）；其餘（直向平板、手機、橫向手機）走 sheet，樣式檔逐字寫同一串，`test/layout-breakpoint.test.ts` 守住。768 直向若兩欄盤只剩約 350px、比 sheet 糟；960×600 這類橫向平板與小筆電兩欄時盤寬 572（800×600 為 432，仍 ≥ 400）。 左欄＝工具列＋盤＋時間軸，高度等於視窗扣掉頁首，盤吃掉其餘高度、寬度占滿，成為橫向長方形；放不下時列撐高而不裁字。矮視窗（高 ≤ 56rem）收緊盤外與格內留白，字級不動。
- **解讀欄（兩欄）：** 直接寫在紙上，高度鎖成與左欄相同，直向三層：頂（標題列與字級鈕、大分頁、保存列）不捲；中間是目前分頁的面板，**欄內唯一的捲動容器**；底是輸入框，永遠看得到。與盤之間一條清墨線，線的中點壓一顆靜止就看得到的握把（見 Components）：拖曳或方向鍵調寬，按兩下回預設寬；收合只走標題列的「收起」。寬度與收合狀態記住。
  - 預設寬＝視窗 27%，夾在 340–480px（盤要橫向占滿左欄）；下限 320px（仍放得下約 18 個中文字一行）。
  - 上限是三項取最小（決定點 `ChartViewScreen.tsx` 的 `talkMaxWidth`）：`max(320, min(max(640, 50vw), 保留盤, 保留時間軸))`。`max(640, 50vw)` 只是起點，真正的目的是後兩項——**保留盤**＝`min(vw, 1920) − 400 − 100`，盤永遠保有矮視窗（600 高）下的 400px 邊長（100 是左欄留白、欄內距與把手熱區；1920 是頁面最大寬，超出的是兩側留白、不算欄寬）；**保留時間軸**＝拖到最寬時左欄仍放得下完整時間軸（約 704px＝44rem：十三段各 3rem 加本命／大限／流年欄），十二宮都看得到，視窗窄到連這都做不到時退到 400、時間軸靠橫向捲動。實際值 1280→528、1440→688、1920→960。
  - 時間軸容器（`@container time-axis`）有兩道門檻：窄於 **52rem** 時宮名縮一級（sm）——分隔條在上限時時間軸剛好 44rem，每格 3rem 正好被 base 字級三個字填滿，不縮就黏成一串（44–52rem 間 sm 字 42px 落在 48px 格內、留約 6px）；窄於 44rem（真的放不下）時每格再加寬到 3.25rem 並橫捲，1024×768 的十三段橫捲（右緣有淡墨影、最後一段被切一半作為提示），不撐出整頁。
- **命盤頁（sheet）：** 盤滿寬正方形在上，時間軸在下，解讀是底部拉起的 BottomSheet，裡面是同一套三層（頂＝標題列與大分頁、中＝面板、底＝輸入框）：BottomSheet 自己的捲動區是唯一的捲動容器（面板不捲），頂 `sticky top`、輸入框 `sticky bottom`，欄撐到捲動區的可視高度（內容少時輸入框也在底端）。三格高度：收起 76px、半高、全高；半高＝max(50dvh, 380px)（320×568 特大字級的一半 284px 只放得下一行，380px 起中間面板至少約 160px）；低矮視窗（高 < 500px，例如橫向手機 844×390；門檻的決定點是 `SHEET_LOW_VIEWPORT_PX`，它在頁上標 `data-low`）不給半高、展開直接全高（半高 380px 會比全高還高、蓋掉導覽列），而且**頂層不 sticky**、隨內容捲走，只有輸入框仍黏底：黏住時可讀區只剩約 155px，放開後約 255px。點宮後的捲動一律瞬間（`behavior: auto`），sheet 一幀就跳到半高，平滑捲動會讓被點的宮先被蓋住；只在頂層 sticky 時扣它的高度。sheet 版面保存命盤後焦點交給目前的大分頁，不 focus 輸入框（不彈鍵盤、不把 sheet 升全高）；桌機照舊交給輸入框。sheet 拉滿視窗寬（Astryx 預設最寬 640px 置中，768 直向兩側會露出盤的殘片）。收起那一格只掛 PeekBar：未保存＝「保存命盤，請 AI 解讀」（已登入升半高並聚焦名稱欄；訪客去登入），已保存＝「看解讀｜問 AI」兩個分頁本身（點了升半高並切過去），右側一直有「展開」。點宮升半高並切到「宮位」格。螢幕鍵盤由 `useKeyboardInset` 量 visualViewport、寫 `--kb-inset`，輸入框與欄底吃它；底部安全區用 `env(safe-area-inset-bottom)`（頁面沒有 viewport-fit=cover，目前為 0）。觸控目標（≤ 48rem 或 coarse pointer）：盤下開關、本命｜大限｜流年（改成橫排一列）、重看排盤過程、標題列「Aa」與「展開」、分頁、送出、起手題等真實點擊區 ≥ 44×44，用透明 border／padding 加等量負 margin 撐大，墨色藥丸與底線留在原位（只往上撐的才用在底線型按鈕）。頁底留出與 sheet 目前高度相同的空間，流年控制捲進可視範圍時停在 sheet 上緣之上。
- **命盤（硬約束）：** 4×4 地支位置與宮內資訊種類不可改。宮內家具：左上宮名與標記、中間星曜、左下大限歲數、右下宮干支。盤寬 < 48rem 主星降一級；< 36rem 格內縮小留白、線變細，雜曜不在格內顯示。
- **節奏：** 全用 Astryx 的 `--spacing-*`；版面寬度（rem、ch、%）屬於結構，可直接寫。

## Elevation & Depth

沒有陰影層級。深度來自四件事：墨的濃淡、紙與面的一階明度差、紙紋，以及疊層順序——紙紋在所有內容之下，註記 SVG 與 fx 畫布在宮格文字**底下**。有連線經過時，宮格文字帶一圈紙色描邊（`paint-order: stroke fill`）加紙色暈，線在字下仍斷得開；自帶底色的小件不帶。

`box-shadow` 只當「線」用：1px 濃墨內框（使用者聚焦的宮）、輸入框聚焦加粗的底線、ghost 鈕的底線、停用主要按鈕與破壞性按鈕的細框。彈出層（帳號選單、下拉）取消 Astryx 的陰影，改一條 1px 清墨細框。

### Named Rules
**The 線在字下 Rule.** 任何連線、暈染、外框、shader 紋理都在宮格文字之下。

**The 語義在 SVG Rule.** 四化線、三方四正、AI 外框與編號在 DOM／SVG；shader 只畫紙紋、花青擴散、乾筆、落墨。fx 能力閘門（WebGL2、沒有減少動態、沒有省流量）不成立時不下載 fx chunk，靜態紙紋貼圖照樣在。

## Shapes

筆畫收邊：容器 3px、元素 2px、盤框 1px；最大只到 `--radius-page` 7px（時間軸被選段的下緣兩角、「Aa」字級選單），沒有大圓角。圓角一律取 `--radius-*`（`--radius-md` 在主題裡不存在，寫了會靜默落到 fallback）。凡是「點」與「鈕」都是不規則墨形——主要按鈕、時間層選中、反問選項、送出、亮暗鈕用 `ink-blob`；AI 編號、四化點、圖例點、帳號墨點、總覽關鍵詞與聚焦點用 `ink-dot`。底線類（命宮宮名、開關、分段選中、起手類別、追問、年份選單、「你問」的短線）收尾用 `brush-tail`，像筆鋒提起。

線寬屬於圖框：盤外框 2.5px 濃墨、界格 1.5px 清墨（窄盤 2px／1px）；時間軸頂端 3px 濃墨；「目前／選中／開」是 3px 墨線；可點的提示是 1px 淡墨線，hover 轉焦墨 2px。

## Components

### Buttons
- **主要（Astryx primary）：** 濃墨底、紙色字的 `ink-blob`，左右留 spacing-5。停用時不透明，改淡底加 1px 細框、字用停用色。
- **次要（ghost）：** 底線文字鈕，沒有底色塊；1px 淡墨底線，hover 轉焦墨 2px。關於頁連結同一手勢。
- **破壞性：** 刪除單張、清空、刪除帳號是胭脂字加 1px 胭脂細框，hover 只透一層 8% 胭脂；ghost 版是胭脂底線。刪除區與日常操作之間留大段空白、上緣一條錯誤色細線。
- **墨點鈕：** 反問選項與送出鈕，焦墨底紙色字，hover opacity 0.85；停止鈕是空心濃墨圈。
- **按壓與 hover：** 墨點鈕、送出、追問、重試按下時 `:active` 縮到 `scale(0.97)`（只動 transform，`--duration-fast`）。hover 樣式一律包在 `@media (hover: hover)` 裡，觸控上不黏住。
- **圖示鈕：** 亮暗切換是 20px 單色線稿；流年前後一年是自繪 chevron，點擊範圍 32px、觸控 44px。
- **焦點：** 全站 `:focus-visible` 2px 墨色外框、offset 2px（寫在 Astryx 的 reset 圖層）。

### Inputs / Fields
- **Style:** 只有一條淡墨底線、不填底色、不加圓角。年份選單同一文法，右側一個 chevron，字用楷體。
- **Focus:** 底線轉焦墨並加粗一倍。
- **Error:** 欄位下方一行錯誤色的字（不疊在框上、沒有底色塊），底線換錯誤色；表單頂端一行半粗的「有 N 欄要補」。
- **分段控制：** 沒有底槽；選項是字，選中轉焦墨半粗、字下一條 3px 墨線（與導覽目前頁、開關「開」同一手勢）。必填還沒選時每個選項一圈淡墨細框，選了框就退成透明、字不跳。
- **開關（ink-switch）：** 一行楷體字；關是次要字色，開轉焦墨並多一條 3px 底線。

### Navigation
- **頁首：** 黑體字，目前頁焦墨加 3px 底線，其餘次要字色、hover 轉焦墨。3px 底線在頁首只給目前頁；帳號入口用墨點與 chevron，不畫底線。
- **時間軸：** 左側本命／大限／流年直排小字，選中是焦墨 `ink-blob` 底。分頁高至少 24px。右側十二段（含童限）全可選，每段的報讀名稱以可見文字開頭：頂端一條 3px 濃墨線，目前大限角落一顆墨點，被選的段整段落墨（紙色字）；不可選的段淡墨加刪除線。流年層多一列「‹ 年份選單 ›」。右緣還有內容時一道淡墨影提示可橫捲。

### 命盤（Signature）
- 宮格無填色；使用者聚焦＝1px 濃墨內框；命宮＝宮名下 3px 墨線；時間層命宮＝SVG 焦墨框，換層時位置與尺寸一起滑過去。
- 三方四正：乾筆連線（feTurbulence＋feDisplacementMap 打毛邊），對宮點線；其餘八宮退成次要字色。
- 四化路徑：設色筆觸，從起點宮的邊上起筆（空心設色小環），落點是實心圓；第一次從 0 畫出、祿權科忌錯開，之後可中斷地位移。
- 安星落墨：還沒輪到的星透明、2px 模糊，輪到時收成清楚的字，同一步依宮序錯開；從掛上到落定約 2.8–3.4 秒，fx 的落墨再晚約 0.8 秒。同一分頁只自動播第一次、看過的盤不重播、減少動態時直接顯示完成；播放中中宮下緣有「跳過」，工具列有「重看排盤過程」。

### AI 指盤（Signature）
- **盤邊一行：** 工具列中段一行 base 字「誰＋在看什麼」：AI 的是花青小墨點＋「AI」＋花青字，使用者的是濃墨小墨點＋「你」＋濃墨字。每一步重新落墨（從淡、微糊收成清楚）。
- **落墨：** 花青從宮中心暈開，宮格一圈 2px 花青外框（換宮時滑過去），宮名右側落一顆花青編號墨點；新落的保持飽滿，看過之後乾下來。

### 解讀欄、總覽與對話
- **欄頂：** 標題列「AI 解讀」＋右側小小的「Aa」（字級，點了彈出「標準／大／特大」三個單選，目前值左側一條 3px 墨線，選了就關）與「收起」。「Aa」的報讀名稱是「解讀字級」、不含可見的「Aa」：「Aa」是符號式圖示，WCAG 2.5.3 不要求名稱含它，另有 title 說明。選單開啟時只以 `@starting-style` 淡入 opacity（`--duration-fast`、不加 blur），關閉瞬間；Esc 只關選單、焦點回「Aa」，sheet 不跟著收。下面一列是大分頁「看解讀｜問 AI」：兩格等寬、只有字（lg），選中轉焦墨半粗加 3px 焦墨底線（字色與底線同一個 `--duration-fast` 過渡）；「問 AI」字旁一顆墨點，回答進行中呼吸、在別的分頁時答完變成靜止實心點（未讀），回到「問 AI」就清掉。這一列下緣一條淡墨線。
- **狀態點不推字：** 「問 AI」墨點與段落格的狀態點都是絕對定位（墨點在字的右側、段落格的點在格子右上角），出現、消失、換狀態時字永遠不位移；`test/css-contract.test.ts` 守。
- **保存列：** 在大分頁之下、捲動容器之外，哪個分頁都看得到；「要讓 AI 解讀得先做什麼」全欄只在這裡說一次。訪客是一句說明加 2px 焦墨底線的「登入或註冊」，附一行「看盤不用登入」；已登入未保存是名稱欄加主要按鈕「保存命盤」，錯誤寫在名稱欄下；登入狀態還沒確認時不放入口（不猜）。存好整列消失，焦點交給輸入框（sheet 版面見 Layout）。下緣一條淡墨線。
- **通知：** 「要等或要去找人」的警示類說明（帳號未核可、額度用完）是無框的 TalkNotice：次要字色、supporting 字級、上緣一條清墨線、`role=status`，沒有底色塊——它曾是整頁唯一的黃色色塊，違反「沒有卡片框」。錯誤類（連線失敗、AI 執行錯誤）仍是 Astryx 的 error Banner，附錯誤代碼。
- **分頁行為：** 兩個面板一直掛著，切走不中斷串流、各自留住捲動位置。使用者在盤上點宮 → 切到「看解讀＞宮位」；AI 指盤與點段標不切分頁（不搶使用者正在看的）。在「看解讀」送出問題 → 切到「問 AI」並捲到底；新內容進來會跟到底，使用者往上捲在看舊內容時不搶。不能對話時「問 AI」只留一句空狀態，原因寫在保存列與輸入框的說明字。
- **逐項看盤（總覽）：** 無框。段落格兩排四格（七段短名＋「宮位」），楷體 base、四欄等寬，欄再窄字再大也不橫捲；選中是 3px 焦墨線，一次只看一段。格的狀態用形狀不用顏色：寫作中是呼吸的實心墨點、失敗是空心圈、過期是一道短橫。「宮位」格是盤上聚焦宮的詳情。段標楷體 Headline，可點；盤上聚焦的是這段的宮時，段名前一顆濃墨點（不用粗底線）。下一行楷體小字的盤面事實（重墨），再來是黑體白話、楷體加墨點的關鍵詞、淡墨短橫的要點；還不能對話時追問題目是停用的次要字。等待中是一顆呼吸的重墨點。段落落定時 fx 在旁邊收一筆淡墨。
- **原文收合：** 每段引文預設收合，收合列寫「依據 N 則原文」加來源名稱・授權短標（同來源同授權只列一次；來源還沒查到時只寫則數，不猜）。收合時內容不在 Tab 順序也不給報讀器，點或鍵盤才展開。
- **小結卡：** 主題名 Display；宮位籤一列一個（花青編號＋楷體宮名＋主星，hover 只讓宮名轉濃，選中才暈一團花青）；引文是楷體 Quote 加左側 3px 花青筆觸與出處行。小結卡的引文**不收合**（與總覽的原文收合不同）：它是這一輪回答的依據，收起來讓「有出處才說」多一步。重評觸發：真對話裡單張卡的引文超過一屏。
- **追問與起手：** 起手先列六類楷體字鈕，打開的那類下一條 3px 濃墨線；題目與追問是花青字加 1.5px 花青 `brush-tail` 底線。
- **使用者訊息：** 不是泡泡——沒有底色與圓角。開頭一段 2px 濃墨短線＋次要字色的「你問」，下面一條清墨線與 AI 回答隔開。
- **問這張盤：** 固定在欄底，只有一條 3px 焦墨底線，字在左、墨點送出鈕在右，字級跟著解讀欄（見 Typography）；停用時說明字寫原因，而且不再變淡——Astryx 停用時疊了兩層 opacity，等效對比掉到 2 左右，兩層都設回 1（亮 4.67／暗 6.53），停用只由送出鈕變灰、沒有游標表示。回答進行中是一顆呼吸的墨點，不列工具步驟。
- **分隔條握把：** 壓在盤與欄之間的清墨線中點，紙色底、一圈淡墨細框、直排三顆重墨點的小長條（element 圓角）；hover 與拖曳時框轉焦墨，鍵盤焦點是全站同一圈外框。握把本身不接指標，熱區由 Astryx 給，游標是左右調整；報讀值是「解讀欄寬 N px」。

### 介面用字
- 同一件事只有一個說法：`/account` 在導覽、帳號選單、頁面標題、連結都叫「我的命盤」（頁內小標「帳號」、清單區「已保存的命盤」）；動作一律「展開／收起」「保存」「重試」。
- 失敗訊息同類同說法並附下一步：讀取類「…載入失敗，請按重試／重新整理」；保存類「保存失敗：原因」；AI 寫作類「…沒寫完，請按重試」。placeholder 只寫停用原因，不放錯誤。
- 「查不到」只給真的查無資料（例如亮度查不到）；無法確定的事說「無法確認…」。
- 登入過期分兩種、各一句，都只住在 `api/client.ts`：閘門過期（請重新整理頁面）與本站 401（請重新登入）——使用者該做的事不同，不合併。
- 欄、分頁、段落、段內小節各有名字（AI 解讀／看解讀・問 AI／命格總覽等／白話），它們是不同層級，不是同義詞，不必統一。

### 動效
時間只取 Astryx `--duration-fast／medium／slow`（主題 tempo 1.4 放慢）與 `--ease-standard／entrance／move`。換頁與亮暗用 View Transitions；不支援或減少動態時直接切換。新加的動畫只動 `transform`／`opacity`。安星落墨與換頁新畫面的 `filter: blur(2px)` 是 P7 的落墨招牌，保留：一次性、減少動態時關閉；重評觸發是真機看到掉幀。

reduced-motion 維持在 `responsive.css` **全域歸零**（所有元素的 transition 與 animation 時間、延遲歸零），無限循環的呼吸墨點另外明確停住並設成靜止的 opacity 0.6。不改成逐條宣告：每個狀態都有靜態呈現（逐項實測過），逐條宣告只會增加漏網的機會。

## Do's and Don'ts

### Do:
- **Do** 顏色、間距、動畫時間一律取 `--ziwei-*`、`--color-*`、`--spacing-*`、`--duration-*`、`--ease-*`；新色值加進 `ziweiColors`，並在對比守門登記配對。
- **Do** 用墨的濃淡、字重、底線、墨點表達狀態，顏色永遠不是唯一訊號；3px 墨線只留給「目前／選中／開」。
- **Do** 宮格文字永遠是 DOM；語義線在 SVG；裝飾在延遲載入、有能力閘門的 WebGL2，且靜態後備與 fx 畫同一張。
- **Do** 錯誤寫在欄位下方，表單頂端說有幾欄要補；破壞性動作用胭脂並與日常操作拉開距離。
- **Do** 用 ARIA role 加名稱或 `src/testids.ts` 的 testid 當測試選擇器，狀態用語意 `data-*`。
- **Do** 手寫樣式依畫面分檔放在 `src/styles/`，`index.css` 只負責 import；捲動容器一律是定位元素，解讀欄內只有分頁面板一個捲動容器。
- **Do** 解讀欄內的字級一律取 `--font-size-*` 或 `--text-*-size`，寫死的字級不會跟著字級控制放大。
- **Do** hover 包在 `@media (hover: hover)`；可按的墨點鈕給 `:active` `scale(0.97)` 的按壓回饋；會出現又消失的狀態點用絕對定位，不推字。
- **Do** 警示類說明用無框的次要字加一條清墨線；只有錯誤用 Banner。

### Don't:
- **Don't** 加卡片框、面板框、陰影、大圓角、漸層按鈕、對話泡泡或儀表板式排版。
- **Don't** 用花青表示使用者自己的聚焦或選取；不可讓四化的顏色靠近花青；不可把胭脂的錯誤色放進盤裡。
- **Don't** 改命盤 4×4 的地支位置與宮內資訊種類；不可在 390 寬的格內塞回雜曜；不可為了放大字而縮盤。
- **Don't** 把聲明與警語放在操作畫面上；全部只在 `/about`。
- **Don't** 做仿古文創：做舊紙、滿版毛筆字、亂蓋印章；也不寫 AI 自述的文字。
- **Don't** 用 `shaders`（shaders.com）或 `@a2ui/react`；不可在能力閘門不成立時下載 fx chunk。
- **Don't** 替 `.astryx-*` 寫 `::before／::after`（觸控熱區用掉了）；不用 CSS class 當測試選擇器。
- **Don't** 用色塊（warning Banner、黃底框）做提示；不在新動畫裡動 `transform`／`opacity` 以外的屬性。
