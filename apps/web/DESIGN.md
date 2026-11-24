---
name: 紫微斗數台灣版
description: 水墨宣紙——命盤是一張用墨畫在紙上的界格圖，花青只屬於 AI 的指盤。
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
  sihua-lu-shilv: "#4F8F6B"
  sihua-lu-shilv-dark: "#6DBE93"
  sihua-quan-zheshi: "#A5562B"
  sihua-quan-zheshi-dark: "#D98B5E"
  sihua-ke-tenghuang: "#A67A1F"
  sihua-ke-tenghuang-dark: "#D4A93F"
  sihua-ji-yanzhi: "#B23A48"
  sihua-ji-yanzhi-dark: "#E27A86"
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
    letterSpacing: "0.1em"
  title:
    fontFamily: "LXGW WenKai TC, Noto Serif TC, serif"
    fontSize: "1.4375rem"
    fontWeight: 700
    lineHeight: 1.2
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
  "10": "2.5rem"
components:
  button-primary:
    backgroundColor: "{colors.ink-2-nong}"
    textColor: "{colors.paper}"
    rounded: "{rounded.ink-blob}"
    padding: "0 1.25rem"
  button-text:
    textColor: "{colors.ink-1-jiao}"
    padding: "0"
  input-underline:
    textColor: "{colors.ink-1-jiao}"
    rounded: "{rounded.inner}"
    padding: "0"
  ink-switch:
    textColor: "{colors.secondary-text}"
    typography: "{typography.label}"
    padding: "0.25rem 0 0.125rem"
  ink-switch-on:
    textColor: "{colors.ink-1-jiao}"
  time-tab-selected:
    backgroundColor: "{colors.ink-1-jiao}"
    textColor: "{colors.paper}"
    rounded: "{rounded.ink-blob}"
  anno-number:
    backgroundColor: "{colors.huaqing}"
    textColor: "{colors.on-fill}"
    rounded: "{rounded.ink-dot}"
    size: "1.4em"
  sihua-chip-lu:
    backgroundColor: "{colors.sihua-lu-shilv}"
    textColor: "{colors.on-fill}"
    typography: "{typography.caption}"
  palace-cell:
    textColor: "{colors.ink-2-nong}"
    padding: "0.5rem 0.5rem 0.375rem"
---

# Design System: 紫微斗數台灣版

> 從已上線的成品反推（2026-11-24，W9 收尾修正之後）。色值的唯一決定點是 `src/themes/shuimo/shuimoTheme.ts` 的 `ziweiColors`；本檔的 frontmatter 是它的抄本，兩者不一致時以主題檔為準，並回頭更新本檔。
> 改主題後要 `pnpm --filter @ziwei/web theme:build` 再 `pnpm exec astryx theme add shuimo`；產生的 `shuimo.css`／`astryx-themes.ts` 不手改。

## Overview

**Creative North Star: "墨畫在紙上的界格圖"**

命盤是主角：一張冷白宣紙上的 4×4 界格，外框濃墨、界格清墨細線、格子不填色。星曜的亮度用墨分五色表達，看一眼墨的深淺就知道哪些星有力。AI 講到哪一宮，一滴花青就在那一宮暈開，並標上與解讀欄相同的編號；這是整個系統唯一的彩色強調。四化是資料系列，用設色四色（石綠、赭石、藤黃、胭脂）。

版面上沒有任何卡片框：解讀欄直接寫在紙上，與盤之間只有一條清墨分隔；分組靠字體、留白與淡墨細線。控制件也去掉底色塊——輸入框是一條底線，開關是一行字加墨線，主要按鈕是一顆不規則的墨點。暗色模式是墨底（自己定的色票），不是把紙反相。

動效只有三種文法：**落下、暈開、乾掉**。沒有彈跳、沒有滑入。裝飾層（紙紋、花青擴散、乾筆筆毛）是延遲載入的 WebGL2；沒有它時靜態的 SVG／CSS 畫面完整。

**Key Characteristics:**
- 冷白宣紙地＋五階墨；花青只給 AI；四化四色只給四化。
- 有出處的字用楷體（霞鶩文楷：星名、宮名、標題、引文），沒出處的字用黑體（Noto Sans TC：介面、AI 自己的話）。
- 整頁沒有卡片框；分隔只用一條清墨線。
- 圓角 0–3px 的筆畫收邊；凡是「點」與「鈕」都是不規則墨形。
- 語義在 DOM 與 SVG，裝飾在 shader。

## Colors

冷灰白的紙、無彩的墨，加上兩組嚴格分工的設色：花青（AI）與四化四色（資料）。

### Primary
- **焦墨／濃墨**（`ink-1-jiao`、`ink-2-nong`）：主要動作、目前選取、使用者自己的聚焦、盤的外框。Astryx 的 accent 就是濃墨（`palette.accent`），不是彩色。

### Secondary
- **花青**（`huaqing`，暈染用 `huaqing-wash`）：AI 指盤的暈染、AI 註記的編號墨點、小結卡宮位籤的編號與選中暈、引文左側的筆觸。對紙 ≥ 4.5（當文字用）。

### Tertiary
- **四化設色**（`sihua-lu-shilv` 石綠／`sihua-quan-zheshi` 赭石／`sihua-ke-tenghuang` 藤黃／`sihua-ji-yanzhi` 胭脂）：生年四化是實心小墨點加字（字色 `on-fill`），時間層四化是同色外框；四化路徑線與落點圓讀同一個 `--sihua` 變數。只過「大字／圖形 ≥ 3」，不給內文。

### Neutral
- **宣紙**（`paper`）：全站地色，也是盤底。**面**（`surface`）、**彈出層**（`popover`）比紙浮一階，只給 Astryx 的 dialog、sheet、選單，不加框。
- **墨五階**（焦、濃、重、淡、清）：焦＝內文與亮星；濃＝宮名、盤框、輔煞星；重＝平星、查不到亮度的主星；淡＝暗星、借星、雜曜（只過大字 3:1，小字時改用次要字色）、停用文字；清＝只給格線與分隔線，不給字。
- **次要文字**（`secondary-text`）：內文等級（≥ 4.5）的次要字，亮度字、說明、時間軸理由。

### Named Rules
**The 花青只屬於 AI Rule.** 花青只出現在 AI 產生、指向盤面或出處的東西上。使用者自己的聚焦、選取、hover 一律是墨（宮格被使用者聚焦是 1px 濃墨內框）。花青與四化之間不可撞色：「科」改用藤黃，就是因為花青系的藍會與 AI 指盤混淆。

**The 墨分五色 Rule.** 星曜亮度 → 墨階的對應只有一個決定點（`src/chart/brightness.ts`）：廟旺焦、得利濃、平重、不陷閒淡；查不到亮度是重墨，不是淡墨（查不到不等於落陷）。暗色下輔煞星降一階（濃 → 重）。亮度字永遠留在星名旁，顏色不是唯一訊號。

**The 配對才算數 Rule.** 每一組前景／背景用法都要登記在 `test/theme-contrast.test.ts` 的 PAIRS（內文 ≥ 4.5、大字與線條 ≥ 3，亮暗各驗一次）；沒登記的用法不受保護。主題變數寫成 `[亮, 暗]` 陣列時值內不可有逗號（會產生多引數的 `light-dark()`，整個宣告靜默失效）；亮暗相同的值寫成單一字串。

## Typography

**Display Font:** LXGW WenKai TC 霞鶩文楷（400、700；fallback Noto Serif TC, serif）
**Body Font:** Noto Sans TC Variable（fallback PingFang TC, Microsoft JhengHei, system-ui）

**Character:** 楷體是「有出處的字」——命盤上的星名宮名、標題、引文；黑體是「沒出處的字」——介面標籤與 AI 自己的話。兩種字一眼分得出誰在說話。

### Hierarchy
- **Display**（楷 700，3xl，行高 1.2）：小結卡的主題名。
- **Headline**（楷 700，2xl，字距 0.1em）：中宮的「陽男・土五局」；頁面 h1 也用楷體。
- **Title**（楷 700，xl，行高 1.2）：盤上的主星；宮名是楷 700 base；宮位詳情標題楷 xl。
- **Quote**（楷 400，lg，行高 1.7，行長 ≤ 38em）：引文、反問的問題。
- **Body**（黑 400，base 16px，行高 1.75，行長 ≤ 38em）：AI 解讀內文，只用一個字級。
- **Label**（黑 400，sm）：supporting 文字、圖例、時間軸、出處行。
- **Caption**（黑，2xs）：亮度字、四化字、宮的歲數與干支、雜曜。

字級由 Astryx 依 base 16、級距 1.2 產生；觸控且寬度 < 1024px 時小字級各放大一級距（sm 13→14px、2xs 9→10px），大字級略收。

### Named Rules
**The 有出處用楷 Rule.** 星名、宮名、引文、標題用楷體；AI 自己的話、介面標籤、數字說明用黑體。不可把 AI 生成的句子設成楷體。

**The 字級下限 Rule.** 中文本文 16px；淡墨（`ink-4-dan`）只能用在大字，小字的「淡」一律換成次要字色。

## Layout

- **版心：** 一般頁 88rem、命盤頁 96rem 置中；排盤 34rem、帳號 40rem、關於 40rem 單欄（行長約 35–40 字，行高 1.8）。
- **頁首：** 一條細導覽，沒有色帶：左楷體站名、命盤／排盤／我的命盤，右端「關於」與明暗切換。窄螢幕導覽換到第二行並可橫捲。沒有頁尾。
- **命盤頁（桌機）：** 盤的邊長 `min(100%, 100dvh − 12.5rem)`，置中偏左；盤上是工具列（三方四正、四化路徑、四化圖例、重播安星順序），盤下是大限時間軸（本命／大限／流年 ＋ 十二段）；右側解讀欄直接寫在紙上，左側一條清墨線分隔，可收合，收合後盤置中。
- **命盤頁（≤ 60rem）：** 盤滿寬在上，時間軸在盤下，解讀是從底部拉起的 BottomSheet（收起時只露標題列，頁底留出同高的空間）。
- **命盤（硬約束）：** 4×4 十二宮的地支位置與宮內資訊種類不可改。宮內固定家具：左上宮名與標記、中間星曜、左下大限歲數、右下宮干支。盤寬 < 48rem 主星降一級；< 36rem（390px 手機）格內縮小留白、線寬變細，**雜曜不在格內顯示**，完整清單在宮位詳情。
- **節奏：** 全用 Astryx 的 `--spacing-*`；版面寬度（rem、ch、%）屬於結構，可直接寫。

## Elevation & Depth

沒有陰影的層級系統。深度來自三件事：墨的濃淡（五階）、紙與面的一階明度差（`surface`／`popover`），以及疊層順序——註記 SVG 與 fx 畫布在宮格文字**底下**，線與暈染永遠不壓字。中宮的字帶一圈紙色 halo（同色 text-shadow 疊四層、不偏移），讓穿過中宮的三方四正線不打斷閱讀。

`box-shadow` 只當「線」用：1px 內框（使用者聚焦的宮）、輸入框聚焦時加粗的底線、停用主要按鈕的細框。

### Named Rules
**The 線在字下 Rule.** 任何連線、暈染、shader 紋理都在宮格文字之下；文字層的 z-index 永遠高於註記層。

**The 語義在 SVG Rule.** 四化線、三方四正、AI 註記編號這些「看了才懂盤」的東西在 DOM／SVG；shader 只畫紙紋、花青擴散、乾筆筆毛。fx 能力閘門（WebGL2 可用、沒有減少動態、沒有省流量）不成立時不下載 fx chunk，靜態畫面要完整。不用 `shaders` 套件。

## Shapes

筆畫收邊：容器 3px、元素 2px、盤框 1px（`--radius-*`）；沒有大圓角。凡是「點」與「鈕」都是不規則墨形——主要按鈕、時間層選中、反問選項、送出鈕用 `ink-blob`；AI 編號、四化點、分段控制的選中點、圖例點用 `ink-dot` 一族的不規則橢圓。底線類（命宮宮名、開關、輸入框、問這張盤）收尾用不對稱的 `0 0 3px 1px`，像筆鋒提起。

線寬屬於圖框：盤外框 2.5px 濃墨、界格 1.5px 清墨（窄盤 2px／1px）；目前頁、開關「開」、命宮宮名是 3px 墨線。

## Components

### Buttons
- **主要（Astryx primary）：** 濃墨底、紙色字的不規則墨點（`ink-blob`，左右留 spacing-5）。停用時不透明，改淡底加 1px 細框、字用停用色（Astryx 預設的 opacity 0.5 只剩約 2.8:1）。
- **次要（ghost）：** 底線文字鈕，沒有底色塊；底線 1px 淡墨，hover 轉焦墨 2px。
- **墨點鈕：** 反問選項與「問這張盤」的送出鈕，焦墨底紙色字；hover opacity 0.85；停止鈕是空心濃墨圈。
- **焦點：** 全站 `:focus-visible` 是 2px accent 外框、offset 2px（寫在 Astryx 的 reset 圖層，不另開圖層）。

### Chips
- **四化點：** 生年四化實心設色小墨點加白字（暗色時字改墨底色）；時間層四化同色 1.5px 外框並帶「限」「年」「童」。
- **宮標籤：** 身宮、時間層命宮是墨線圈起的小字，圈是不規則墨形；時間層的是焦墨實心。

### Inputs / Fields
- **Style:** 只有一條淡墨底線、不填底色、不加圓角。
- **Focus:** 底線轉焦墨並加粗一倍（不只靠顏色）。
- **Error:** 底線換錯誤色。
- **分段控制：** 沒有底槽；選項是字，選中轉焦墨 600 並在字下落一顆墨點（著重號的位置）。
- **開關（ink-switch）：** 一行楷體字；關是次要字色，開轉焦墨並多一條 3px 底線（與導覽的目前頁同一手勢）。

### Navigation
頁首導覽是黑體字，目前頁焦墨加 3px 底線，其餘次要字色、hover 轉焦墨。時間軸：本命／大限／流年上下排成一欄小字，選中是焦墨墨點底；十二段頂端一條 3px 濃墨線，目前大限角落多一顆墨點，被選取的段整段落墨（紙色字）。

### 命盤（Signature）
- 宮格無填色；使用者聚焦＝1px 濃墨內框；命宮＝宮名下 3px 墨線（本命命宮不另加框）；時間層命宮＝SVG 焦墨框，換層時位置與尺寸一起滑過去。
- 三方四正：乾筆連線（SVG feTurbulence ＋ feDisplacementMap 打毛邊），濃墨 opacity 0.38，對宮是點線；其餘八宮內容淡到 0.55。
- 四化路徑：設色筆觸 2.5px，第一次從 0 畫出（祿權科忌依序錯開），起落點改變時以 transform 過渡、可中斷；落點是設色實心圓加紙色描邊，起點是空心焦墨環。
- 安星順序：還沒輪到的星是「還沒落下的墨」（透明、2px 模糊），輪到時收成清楚的字，同一步內依宮序錯開；不位移。

### 落墨（AI 指盤，Signature）
花青從宮的中心暈開（SVG 徑向漸層，從 0.35 倍放大），宮名右側落一顆花青編號墨點（從 1.35 倍收成一點）；新落的墨保持飽滿（`data-fresh`），被聚焦看過之後乾下來（opacity 降到 0.6／0.78）。fx 可用時另有真的擴散與游標漣漪。

### 解讀欄與小結卡
無框。標題「AI 解讀」楷體字距 0.08em；宮位詳情在頂部、下一條清墨線。小結卡：主題名 Display 楷體、宮位籤一列一個（花青編號墨點＋楷體宮名＋主星；hover 只讓宮名轉濃，選中才在編號後暈一團花青）、引文是楷體 Quote 加左側 3px 花青筆觸與出處行。「問這張盤」只有一條 3px 焦墨底線，送出鈕是墨點；回答進行中是一顆呼吸的墨點，不列工具步驟。

### 動效
時間只取 Astryx：fast 125ms、medium 300ms、slow 700ms（主題 tempo 1.4），曲線 `--ease-standard`／`--ease-entrance`／`--ease-move`。reduced-motion 時過渡與動畫全部歸零、狀態直接切換；安星順序仍逐步出現（那是說明，不是裝飾）。

## Do's and Don'ts

### Do:
- **Do** 顏色、間距、動畫時間一律取 `--ziwei-*`、`--color-*`、`--spacing-*`、`--duration-*`、`--ease-*`；新色值加進 `ziweiColors`，並在對比守門登記配對。
- **Do** 用墨的濃淡、字重、底線、墨點表達狀態，顏色永遠不是唯一訊號。
- **Do** 宮格文字永遠是 DOM；語義線在 SVG；裝飾在延遲載入、有能力閘門的 WebGL2。
- **Do** 用 ARIA role 加名稱或 `src/testids.ts` 的 testid 當測試選擇器，狀態用語意 `data-*`；視覺翻修可改 class 與 DOM，不可改 testid 與那些 `data-*`。
- **Do** 手寫樣式依畫面分檔放在 `src/styles/`，`index.css` 只負責 import。

### Don't:
- **Don't** 加卡片框、面板框、大圓角、漸層按鈕或儀表板式排版（科技 SaaS 後台感）。
- **Don't** 用花青表示使用者自己的聚焦或選取；也不可讓四化的顏色靠近花青。
- **Don't** 改命盤 4×4 的地支位置與宮內資訊種類；不可在 390 寬的格內塞回雜曜。
- **Don't** 把聲明與警語放在操作畫面上；健康聲明、資料集標註、倪師非商用聲明、MIT 聲明都只在 `/about`。
- **Don't** 做仿古文創：做舊紙、滿版毛筆字、亂蓋印章；也不寫 AI 自述的文字。
- **Don't** 用 `shaders`（shaders.com）或 `@a2ui/react`；也不可在能力閘門不成立時下載 fx chunk。
- **Don't** 用 CSS class 當測試選擇器（含 `.astryx-*`）。
