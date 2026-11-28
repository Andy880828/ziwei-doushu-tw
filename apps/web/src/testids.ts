// 測試契約：元件、vitest、e2e 共用的元素識別字串。
//
// 規則：
// 1. 選擇器優先序：ARIA role＋accessible name ＞ data-testid（本檔）＞ 其他都不行。測試裡不可出現 CSS class 選擇器
//    （含 .astryx-* 這種第三方內部 class 與 [class*=…]）；test/selector-contract.test.ts 會擋。
// 2. 元素的「狀態」用語意 data-* 屬性（data-branch、data-ming、data-sanfang、data-reveal、data-status、data-state、data-ni、
//    data-tier、aria-current…）。它們是語意不是樣式，與本檔同屬契約：視覺翻修可以改 class 與 DOM 結構，不可改這些。
// 3. 本檔只能是純常數：e2e 以相對路徑 import（../src/testids.ts），不可 import 其他模組。
// 4. 新增識別字串：值用 kebab-case，且元件端與測試端都要真的用到；沒人用的就不要放。

export const TID = {
  // 命盤
  board: 'board',
  palace: 'palace',
  palaceHead: 'palace-head',
  palaceName: 'palace-name',
  /** 只標「身宮」那一顆標籤（時間層命宮標籤不算） */
  palaceTag: 'palace-tag',
  borrowedTag: 'borrowed-tag',
  /** 星曜項：data-star 是星 id、data-tier 是 major／aux／misc、data-borrowed 是借星 */
  star: 'star',
  starName: 'star-name',
  /** 生年四化標記 */
  starSihua: 'star-sihua',
  /** 時間層四化標記 */
  starLayerSihua: 'star-layer-sihua',
  sanfangLine: 'sanfang-line',
  sihuaLine: 'sihua-line',
  marksCaption: 'marks-caption',
  // AI 對話
  talkChat: 'talk-chat',
  talkAnswer: 'talk-answer',
  talkText: 'talk-text',
  /** 解讀欄的頂（標題列加大分頁）：手機 sheet 裡黏在捲動區上緣，低矮視窗不黏（W3-2a） */
  talkTop: 'talk-top',
  /** 對話區的錯誤橫幅（Banner） */
  chatBanner: 'chat-banner',
  // 帳號
  quotaStatus: 'quota-status',
  chartRow: 'chart-row',
  // P6-W4
  timeAxis: 'time-axis',
  /** 大限段：data-index 是第幾個大限、data-current 是今天所在的大限 */
  timeSegment: 'time-segment',
  /** 時間軸上「不能選」的原因文字 */
  timeReason: 'time-reason',
  /** 解讀欄的收合／展開鈕 */
  talkFold: 'talk-fold',
  // P6-W5
  /** AI 註記的編號墨點（宮名旁，文字是編號；data-fresh＝新落、還沒被看過） */
  annotationMark: 'annotation-mark',
  /** 註記層 SVG 裡 AI 註記的花青暈染（data-branch 是哪一宮） */
  annotationWash: 'annotation-wash',
  // P6-W7（小結卡）
  /** 一張小結卡（data-surface 是 A2UI 的 surfaceId） */
  summaryCard: 'summary-card',
  /** 卡上的宮位籤（data-palace 是宮位 id、data-focused） */
  cardPalace: 'card-palace',
  /** 卡上的引文（data-state 是 ok／unavailable、data-ni、data-unit） */
  cardQuote: 'card-quote',
  /** 引文的授權短標（在 cardQuote 的 cite 裡） */
  cardLicense: 'card-license',
  cardFollowUp: 'card-follow-up',
  /** 空狀態的起手問題 */
  starterQuestion: 'starter-question',
  // P6-W9a（對話區；工具步驟不再列在畫面上，只剩 talkProgress 給報讀器）
  /** 回答進行中的呼吸墨點（aria-hidden，沒有文字） */
  talkPending: 'talk-pending',
  /** 只給報讀器的進度（role=status，只報最新一個工具步驟） */
  talkProgress: 'talk-progress',
  /** 訪客狀態：要先登入或註冊（在保存列裡） */
  talkGuest: 'talk-guest',
  /** 保存列（欄頂）；data-kind = loading｜unavailable｜guest｜unsaved */
  saveBar: 'save-bar',
  // P7-W2
  timeChildhood: 'time-childhood',
  yearSelect: 'year-select',
  timeNote: 'time-note',
  // P7-W3
  /** 頁首帳號入口（data-state：loading／anonymous／signed-in／unavailable） */
  accountEntry: 'account-entry',
  /** 頁首主題切換圖示鈕 */
  themeToggle: 'theme-toggle',
  // P7-W7b（命盤總覽）
  /** 解讀欄頂端的總覽區（data-source：account／local；data-status） */
  overview: 'overview',
  /** 一段（data-section 段落 id、data-state：skeleton／ready／stale／failed／pending） */
  overviewSection: 'overview-section',
  /** 盤面事實一條（data-fact） */
  overviewFact: 'overview-fact',
  overviewKeyword: 'overview-keyword',
  /** 一段的狀態說明（data-kind：failed／stale） */
  overviewNote: 'overview-note',
  overviewPending: 'overview-pending',
  /** failed 段的「重試」 */
  overviewRetry: 'overview-retry',
  /** stale 段的「更新今年」 */
  overviewRefresh: 'overview-refresh',
  overviewFollowUp: 'overview-follow-up',
  /** 匿名時的登入入口 */
  /** 面板層的說明（data-kind：guest／unsaved／no-ai／problem／local-fallback） */
  overviewStatus: 'overview-status',
  // P7-W8（AI 指盤看得見）
  /** 盤邊一行：最近一次盤面變化（data-by：ai／user；data-kind：sihua／sanfang／layer／focus／clear） */
  boardPointer: 'board-pointer',
  /** AI 指盤的花青外框（BoardOverlay；data-visible＝最近一步是 AI 動的） */
  aiFocusFrame: 'ai-focus-frame',
  // P7-W9a（起手問題）
  /** 起手問題的類別鈕（data-category：starters.ts 的類別 id；aria-expanded＝這一類的題目有沒有列出來） */
  starterCategory: 'starter-category',
  // P7-W9b（操作）
  /** 排盤表單頂端「有 N 欄要補」（role=status；data-count＝要處理的欄數） */
  formErrorSummary: 'form-error-summary',
  // P8-W1-2（解讀欄版面）
  /** 欄底固定的輸入框列（輸入框不在 talkChat 裡：對話紀錄與輸入框分屬「問 AI」面板與欄底） */
  talkComposer: 'talk-composer',
  /** 解讀欄的分頁面板，也是欄內唯一的捲動容器（data-panel：read／ask） */
  talkPanel: 'talk-panel',
  /** 「問 AI」分頁上的墨點（data-state：running 回答進行中／unread 有沒看過的新回答）；沒有狀態時不畫 */
  talkAskDot: 'talk-ask-dot',
  // 管理頁
  /** 使用者清單的一列（data-username；data-status：active／disabled；data-ai：approved／not-approved） */
  adminRow: 'admin-row',
  /** 非管理員開管理頁時的「沒有權限」說明 */
  adminDenied: 'admin-denied',
  /** 總覽段落引文收合列上的來源與授權摘要（每個不同的「來源＋授權」一個子元素，data-source） */
  overviewQuoteSources: 'overview-quote-sources',
  /** 解讀欄字級的作用範圍（W1-5；data-text-size：md／lg／xl）。display: contents，只負責重新指派字級 token */
  talkScale: 'talk-scale',
  /** 盤與解讀欄之間的寬度把手（role=separator；拖曳、方向鍵、按兩下回預設寬） */
  talkResize: 'talk-resize',
  /** 手機 sheet 收起那一格的內容（W2-1；data-kind：save／guest／tabs） */
  talkPeek: 'talk-peek',
  /** 手機收起那一格的主要按鈕：保存命盤（已登入）或登入（訪客），請 AI 解讀 */
  talkPeekSave: 'talk-peek-save',
} as const;

/** 組 querySelector／locator 用的選擇器字串 */
export const tid = (id: string): string => `[data-testid="${id}"]`;
