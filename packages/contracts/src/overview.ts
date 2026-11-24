// 命盤總覽（P7-W6）：零 LLM 的「盤面事實骨架」，以及日後 AI 白話填進同一張版面的契約。
//
// 三層分工：
//   - 骨架（本檔 + apps/api/src/overview/skeleton.ts）：每段對應的宮位事實（主星、亮度、生年四化、五行局；流年段取時間層）。
//     純後端換算、匿名也有，隨排盤回應的 `overview` 欄位送出。
//   - 白話（W7a）：每段一次獨立的 LLM 呼叫，模型只交 overviewSectionInputSchema 的參數；
//     經驗證後存起來，讀取時才用 toOverviewOperations 組成 A2UI 操作。
//   - 渲染（W7b）：前端自己寫的小渲染器，元件名稱與屬性渲染前再驗一次 overviewOperationsSchema。
//
// 卡片上沒有模型自己寫的斷語：引文只收單元鍵（原文、來源與授權由前端向出處端點取），白話只是「用自己的話講盤面事實」。
// 上限（OVERVIEW_LIMITS）是 P1 探針（2026-11-25，5 盤 × 6 段）的實測值：prose 實測 144–225 字、引文模型每次都交滿上限。
// json_schema 結構輸出管不到陣列與字串長度，上限一律由這裡的 zod 在執行時把關。
import { ALL_BRIGHTNESSES, BRANCHES, PALACES, SIHUA, STAR_IDS, STEMS, WUXING_JU, type StarId } from "@ziwei/domain";
import { z } from "zod";
import { asOfSchema, ids } from "./birth.ts";
import { countUnitKeys, readingUnitKeySchema, topicIdSchema } from "./sources.ts";
import { A2UI_VERSION } from "./summary-card.ts";

export const OVERVIEW_CATALOG_ID = "urn:ziwei:a2ui:catalog:overview:v1";
export const OVERVIEW_ROOT_ID = "root";
export const OVERVIEW_DEFAULT_SURFACE_ID = "overview";

/**
 * 段落：畫面順序就是這個順序（唯一決定點）。topic＝這段的斷語主題（對應宮位取自 domain 的 TOPICS）；
 * year 是流年段：沒有主題（它看的是時間層，不是一個宮位的讀本），也不做白話、不呼叫 LLM（P7-P2 定案），
 * 永遠只有盤面事實，狀態恆為 skeleton——這是完整、合法的終態，不是「還沒生成」。
 */
export const OVERVIEW_SECTIONS = [
  { id: "overview", topic: "overview" },
  { id: "personality", topic: "personality" },
  { id: "career", topic: "career" },
  { id: "wealth", topic: "wealth" },
  { id: "love", topic: "love" },
  { id: "health", topic: "health" },
  { id: "year", topic: null },
] as const satisfies readonly { id: string; topic: z.infer<typeof topicIdSchema> | null }[];
export type OverviewSectionId = (typeof OVERVIEW_SECTIONS)[number]["id"];
export const overviewSectionIdSchema = z.enum(ids(OVERVIEW_SECTIONS));
/** 可生成白話的段落（有主題的段落）；year 不在內。W7a 只能對這個清單呼叫 LLM（test 守住） */
export const OVERVIEW_GENERATED_SECTIONS = OVERVIEW_SECTIONS.filter((s) => s.topic !== null).map((s) => s.id) as Exclude<OverviewSectionId, "year">[];
export const overviewSectionTopic = (id: OverviewSectionId): z.infer<typeof topicIdSchema> | null => OVERVIEW_SECTIONS.find((s) => s.id === id)!.topic;

/** 段落狀態：skeleton 只有盤面事實；ready 有白話；failed 這段生成失敗（只剩事實）；stale 白話是舊的（跨年或倪師層切換），按了才重生 */
export const OVERVIEW_SECTION_STATES = ["skeleton", "ready", "failed", "stale"] as const;
export type OverviewSectionState = (typeof OVERVIEW_SECTION_STATES)[number];

/** P1 實測定案（docs/PROGRESS.md「P1 結論」）。prose 上限 240 字（實測 144–225）；引文 1–2 則（模型每次都交滿 2） */
export const OVERVIEW_LIMITS = {
  prose: { minChars: 20, maxChars: 240 },
  keywords: { max: 3, minChars: 2, maxChars: 6 },
  points: { max: 3, maxChars: 30 },
  quotes: { min: 1, max: 2 },
  /** 一段最多幾條盤面事實（宮內主星加借星、生年四化、五行局；超過就是骨架產生器出錯） */
  factsPerSection: 16,
} as const;

const unique = <T>(a: readonly T[]): boolean => new Set(a).size === a.length;
const text = (min: number, max: number, what: string) =>
  z.string().trim().min(min, { message: `${what}太短（至少 ${min} 字）` }).max(max, { message: `${what}最多 ${max} 個字` });

const proseText = text(OVERVIEW_LIMITS.prose.minChars, OVERVIEW_LIMITS.prose.maxChars, "白話").refine((s) => countUnitKeys(s) === 0, { message: "白話不可夾帶單元鍵" });
const keywordText = text(OVERVIEW_LIMITS.keywords.minChars, OVERVIEW_LIMITS.keywords.maxChars, "關鍵詞");
const pointText = text(2, OVERVIEW_LIMITS.points.maxChars, "重點");

/** 模型每段交的參數：白話、關鍵詞、重點是唯一的自由文字（白話不可夾帶單元鍵）。只有 OVERVIEW_GENERATED_SECTIONS 會用到 */
const sectionInputShape = {
  prose: proseText,
  keywords: z
    .array(keywordText)
    .min(1, { message: "至少要一個關鍵詞" })
    .max(OVERVIEW_LIMITS.keywords.max, { message: `最多 ${OVERVIEW_LIMITS.keywords.max} 個關鍵詞` })
    .refine(unique, { message: "關鍵詞不可重複" }),
  points: z
    .array(pointText)
    .min(1, { message: "至少要一個重點" })
    .max(OVERVIEW_LIMITS.points.max, { message: `最多 ${OVERVIEW_LIMITS.points.max} 個重點` })
    .refine(unique, { message: "重點不可重複" }),
};
export const overviewSectionInputSchema = z.strictObject({
  ...sectionInputShape,
  /** 引用的斷語單元鍵（該段主題）。至少一則：沒有依據就不該有白話 */
  quotes: z
    .array(readingUnitKeySchema)
    .min(OVERVIEW_LIMITS.quotes.min, { message: "至少要一則引文" })
    .max(OVERVIEW_LIMITS.quotes.max, { message: `最多 ${OVERVIEW_LIMITS.quotes.max} 則引文` })
    .refine(unique, { message: "引文不可重複" }),
});
export type OverviewSectionInput = z.infer<typeof overviewSectionInputSchema>;

// ---- A2UI v1.0 元件 ----

export const OVERVIEW_COMPONENTS = { overview: "Overview", section: "Section", fact: "Fact", prose: "Prose", keyword: "Keyword", point: "Point", quote: "Quote" } as const;

const componentId = z.string().min(1).max(64);
const palaceId = z.enum(ids(PALACES));
const starId = z.enum(STAR_IDS as [StarId, ...StarId[]]);
const sihuaId = z.enum(ids(SIHUA));
const brightnessId = z.enum(ids(ALL_BRIGHTNESSES));
const branchId = z.enum(ids(BRANCHES));
const stemId = z.enum(ids(STEMS));

/**
 * 盤面事實：每一條都是引擎已經算好的值，不含任何文字（顯示名由前端從 @ziwei/domain 取）。
 *   star       本宮（或空宮所借對宮）的主星與亮度；brightness null＝這一套亮度表對這顆星在這一格沒有亮度（不是「平」）
 *   empty      本宮沒有主星，借 borrowedFrom 宮的主星（接著的 star 事實的 palace 就是被借的那一宮）
 *   sihua      本宮的星有生年四化
 *   ju         五行局
 *   yearPillar 流年干支與虛歲
 *   yearMing   流年命宮落在本命盤的哪一宮
 *   yearSihua  流年四化；palace null＝這顆星不在本命盤上
 *   yearDecadal 流年所在的大限（命宮落在本命盤哪一宮、虛歲區間）；童限或範圍外時沒有這條
 */
const factProps = {
  star: z.strictObject({ fact: z.literal("star"), palace: palaceId, star: starId, brightness: brightnessId.nullable() }),
  empty: z.strictObject({ fact: z.literal("empty"), palace: palaceId, borrowedFrom: palaceId }),
  sihua: z.strictObject({ fact: z.literal("sihua"), palace: palaceId, star: starId, sihua: sihuaId }),
  ju: z.strictObject({ fact: z.literal("ju"), wuxingJu: z.enum(ids(WUXING_JU)) }),
  yearPillar: z.strictObject({ fact: z.literal("yearPillar"), year: z.int(), nominalAge: z.int(), stem: stemId, branch: branchId }),
  yearMing: z.strictObject({ fact: z.literal("yearMing"), palace: palaceId }),
  yearSihua: z.strictObject({ fact: z.literal("yearSihua"), sihua: sihuaId, star: starId, palace: palaceId.nullable() }),
  yearDecadal: z.strictObject({ fact: z.literal("yearDecadal"), palace: palaceId, startAge: z.int(), endAge: z.int() }),
} as const;
export const overviewFactSchema = z.discriminatedUnion("fact", [factProps.star, factProps.empty, factProps.sihua, factProps.ju, factProps.yearPillar, factProps.yearMing, factProps.yearSihua, factProps.yearDecadal]);
export type OverviewFact = z.infer<typeof overviewFactSchema>;
const factComponent = <S extends z.ZodRawShape>(s: z.ZodObject<S>) => z.strictObject({ id: componentId, component: z.literal(OVERVIEW_COMPONENTS.fact), ...s.shape });
const factComponentSchema = z.discriminatedUnion("fact", [
  factComponent(factProps.star),
  factComponent(factProps.empty),
  factComponent(factProps.sihua),
  factComponent(factProps.ju),
  factComponent(factProps.yearPillar),
  factComponent(factProps.yearMing),
  factComponent(factProps.yearSihua),
  factComponent(factProps.yearDecadal),
]);

const SECTION_MAX_CHILDREN = OVERVIEW_LIMITS.factsPerSection + 1 + OVERVIEW_LIMITS.keywords.max + OVERVIEW_LIMITS.points.max + OVERVIEW_LIMITS.quotes.max;
const MAX_COMPONENTS = 1 + OVERVIEW_SECTIONS.length * (1 + SECTION_MAX_CHILDREN);

const otherComponentSchema = z.discriminatedUnion("component", [
  /** asOf：快照的日期。null＝請求沒帶 asOf（後端不讀時鐘），此時沒有流年段 */
  z.strictObject({ id: componentId, component: z.literal(OVERVIEW_COMPONENTS.overview), asOf: asOfSchema.nullable(), children: z.array(componentId).max(OVERVIEW_SECTIONS.length) }),
  z.strictObject({
    id: componentId,
    component: z.literal(OVERVIEW_COMPONENTS.section),
    section: overviewSectionIdSchema,
    state: z.enum(OVERVIEW_SECTION_STATES),
    children: z.array(componentId).max(SECTION_MAX_CHILDREN),
  }),
  z.strictObject({ id: componentId, component: z.literal(OVERVIEW_COMPONENTS.prose), text: proseText }),
  z.strictObject({ id: componentId, component: z.literal(OVERVIEW_COMPONENTS.keyword), text: keywordText }),
  z.strictObject({ id: componentId, component: z.literal(OVERVIEW_COMPONENTS.point), text: pointText }),
  z.strictObject({ id: componentId, component: z.literal(OVERVIEW_COMPONENTS.quote), unitKey: readingUnitKeySchema, topic: topicIdSchema, asOf: asOfSchema }),
]);

/** 不在 catalog 的元件名（或屬性不合）一律被擋；官方渲染器對這種情況完全靜默（P6-P1 實測） */
export const overviewComponentSchema = z.union([otherComponentSchema, factComponentSchema]);
export type OverviewComponent = z.infer<typeof overviewComponentSchema>;

export const overviewOperationsSchema = z
  .tuple([
    z.strictObject({ version: z.literal(A2UI_VERSION), createSurface: z.strictObject({ surfaceId: z.string().min(1).max(128), catalogId: z.literal(OVERVIEW_CATALOG_ID) }) }),
    z.strictObject({
      version: z.literal(A2UI_VERSION),
      updateComponents: z.strictObject({ surfaceId: z.string().min(1).max(128), components: z.array(overviewComponentSchema).min(2).max(MAX_COMPONENTS) }),
    }),
  ])
  .superRefine(([create, update], ctx) => {
    const issue = (message: string): void => ctx.addIssue({ code: "custom", message });
    const { surfaceId, components } = update.updateComponents;
    if (create.createSurface.surfaceId !== surfaceId) issue("createSurface 與 updateComponents 的 surfaceId 不同");
    const byId = new Map<string, OverviewComponent>();
    for (const c of components) {
      if (byId.has(c.id)) issue(`元件 id 重複：${c.id}`);
      byId.set(c.id, c);
    }
    const root = byId.get(OVERVIEW_ROOT_ID);
    if (!root || root.component !== OVERVIEW_COMPONENTS.overview) return issue(`要有一個 id 是 ${OVERVIEW_ROOT_ID} 的 ${OVERVIEW_COMPONENTS.overview}`);
    if (components.filter((c) => c.component === OVERVIEW_COMPONENTS.overview).length !== 1) issue(`${OVERVIEW_COMPONENTS.overview} 只能有一個（根元件）`);

    // 引用：每個非根元件恰好被父元件列一次、列出的都存在；根的子元件都是 Section，Section 的子元件不是 Section／Overview
    const referenced = new Map<string, number>();
    const ref = (parent: string, childIds: readonly string[]): OverviewComponent[] => {
      const out: OverviewComponent[] = [];
      for (const cid of childIds) {
        referenced.set(cid, (referenced.get(cid) ?? 0) + 1);
        const child = byId.get(cid);
        if (!child) issue(`${parent} 引用了不存在的元件 ${cid}`);
        else out.push(child);
      }
      return out;
    };
    let lastOrder = -1;
    const seen = new Set<string>();
    for (const s of ref(root.id, root.children)) {
      if (s.component !== OVERVIEW_COMPONENTS.section) {
        issue(`${OVERVIEW_COMPONENTS.overview} 的子元件只能是 ${OVERVIEW_COMPONENTS.section}（${s.id}）`);
        continue;
      }
      const order = OVERVIEW_SECTIONS.findIndex((x) => x.id === s.section);
      if (seen.has(s.section)) issue(`段落重複：${s.section}`);
      if (order < lastOrder) issue(`段落順序要依 OVERVIEW_SECTIONS（${s.section} 排錯位置）`);
      seen.add(s.section);
      lastOrder = Math.max(lastOrder, order);
      const kids = ref(s.id, s.children);
      const count = (k: OverviewComponent["component"]): number => kids.filter((c) => c.component === k).length;
      if (kids.some((c) => c.component === OVERVIEW_COMPONENTS.overview || c.component === OVERVIEW_COMPONENTS.section)) issue(`${s.id} 的子元件不可是 ${OVERVIEW_COMPONENTS.overview} 或 ${OVERVIEW_COMPONENTS.section}`);
      if (count(OVERVIEW_COMPONENTS.fact) > OVERVIEW_LIMITS.factsPerSection) issue(`${s.id} 的盤面事實超過 ${OVERVIEW_LIMITS.factsPerSection} 條`);
      const textual = [OVERVIEW_COMPONENTS.prose, OVERVIEW_COMPONENTS.keyword, OVERVIEW_COMPONENTS.point, OVERVIEW_COMPONENTS.quote].reduce((n, k) => n + count(k), 0);
      if (s.section === "year") {
        // 流年段只有盤面事實：不做白話、不呼叫 LLM（P7-P2），狀態恆為 skeleton
        if (s.state !== "skeleton") issue(`${s.id} 沒有白話，狀態只能是 skeleton（目前 ${s.state}）`);
        if (textual > 0) issue(`${s.id} 只放盤面事實，不可帶白話內容`);
        continue;
      }
      if (s.state === "skeleton" || s.state === "failed") {
        if (textual > 0) issue(`${s.id} 狀態是 ${s.state}，不可帶白話內容`);
        continue;
      }
      if (count(OVERVIEW_COMPONENTS.prose) !== 1) issue(`${s.id} 要有一段白話`);
      if (count(OVERVIEW_COMPONENTS.keyword) < 1 || count(OVERVIEW_COMPONENTS.keyword) > OVERVIEW_LIMITS.keywords.max) issue(`${s.id} 的關鍵詞要 1–${OVERVIEW_LIMITS.keywords.max} 個`);
      if (count(OVERVIEW_COMPONENTS.point) < 1 || count(OVERVIEW_COMPONENTS.point) > OVERVIEW_LIMITS.points.max) issue(`${s.id} 的重點要 1–${OVERVIEW_LIMITS.points.max} 個`);
      const q = count(OVERVIEW_COMPONENTS.quote);
      if (q < OVERVIEW_LIMITS.quotes.min || q > OVERVIEW_LIMITS.quotes.max) issue(`${s.id} 的引文要 ${OVERVIEW_LIMITS.quotes.min}–${OVERVIEW_LIMITS.quotes.max} 則`);
      const topic = overviewSectionTopic(s.section);
      for (const c of kids) if (c.component === OVERVIEW_COMPONENTS.quote && c.topic !== topic) issue(`${s.id} 的引文主題要是 ${topic}（${c.id} 是 ${c.topic}）`);
    }
    for (const c of components) {
      if (c.id === OVERVIEW_ROOT_ID) continue;
      const n = referenced.get(c.id) ?? 0;
      if (n !== 1) issue(`元件 ${c.id} 要被父元件列出剛好一次（目前 ${n} 次）`);
    }
  });
export type OverviewOperations = z.infer<typeof overviewOperationsSchema>;

/** 一段的組版輸入：facts 是骨架事實；content 只有 ready／stale 要有 */
export interface OverviewSectionSpec {
  section: OverviewSectionId;
  state: OverviewSectionState;
  facts: readonly OverviewFact[];
  content?: OverviewSectionInput;
}

/**
 * 總覽的 A2UI v1.0 操作：一個 createSurface 加一個 updateComponents。純函式：asOf 由呼叫端給（null＝沒給 asOf）。
 * 元件 id 由段落名與序號決定，同一份輸入永遠得到同一份輸出。引文帶該段的主題與 asOf，原文由前端向出處端點取。
 * 輸出一律過 overviewOperationsSchema 才回傳：骨架產生器或日後的 W7a 組錯了會在後端就失敗，而不是送到前端靜默壞掉。
 * 白話內容與狀態不符（skeleton／failed 帶 content、ready／stale 缺 content、有引文卻沒有 asOf）一律丟錯，不悄悄丟掉。year 段只能是 skeleton。
 */
export function toOverviewOperations(o: { surfaceId?: string; asOf: string | null; sections: readonly OverviewSectionSpec[] }): OverviewOperations {
  const surfaceId = o.surfaceId ?? OVERVIEW_DEFAULT_SURFACE_ID;
  const comps: OverviewComponent[] = [];
  const sectionIds: string[] = [];
  for (const spec of o.sections) {
    const hasText = spec.state === "ready" || spec.state === "stale";
    if (hasText !== (spec.content !== undefined)) throw new Error(`overview：${spec.section} 狀態 ${spec.state} 與白話內容不符（${spec.content === undefined ? "缺 content" : "不該帶 content"}）`);
    if (spec.section === "year" && spec.state !== "skeleton") throw new Error(`overview：year 段只有盤面事實，狀態只能是 skeleton（目前 ${spec.state}）`);
    const kids: OverviewComponent[] = spec.facts.map((f, i) => ({ id: `${spec.section}_fact_${i + 1}`, component: OVERVIEW_COMPONENTS.fact, ...f }) as OverviewComponent);
    const content = spec.content;
    if (content !== undefined) {
      kids.push({ id: `${spec.section}_prose`, component: OVERVIEW_COMPONENTS.prose, text: content.prose });
      content.keywords.forEach((t, i) => kids.push({ id: `${spec.section}_keyword_${i + 1}`, component: OVERVIEW_COMPONENTS.keyword, text: t }));
      content.points.forEach((t, i) => kids.push({ id: `${spec.section}_point_${i + 1}`, component: OVERVIEW_COMPONENTS.point, text: t }));
      const topic = overviewSectionTopic(spec.section);
      {
        if (topic === null || o.asOf === null) throw new Error(`overview：${spec.section} 帶了引文，但${topic === null ? "這段沒有主題" : "沒有 asOf"}`);
        const asOf = o.asOf;
        content.quotes.forEach((unitKey, i) => kids.push({ id: `${spec.section}_quote_${i + 1}`, component: OVERVIEW_COMPONENTS.quote, unitKey, topic, asOf }));
      }
    }
    comps.push({ id: `section_${spec.section}`, component: OVERVIEW_COMPONENTS.section, section: spec.section, state: spec.state, children: kids.map((k) => k.id) }, ...kids);
    sectionIds.push(`section_${spec.section}`);
  }
  const root: OverviewComponent = { id: OVERVIEW_ROOT_ID, component: OVERVIEW_COMPONENTS.overview, asOf: o.asOf, children: sectionIds };
  return overviewOperationsSchema.parse([
    { version: A2UI_VERSION, createSurface: { surfaceId, catalogId: OVERVIEW_CATALOG_ID } },
    { version: A2UI_VERSION, updateComponents: { surfaceId, components: [root, ...comps] } },
  ]);
}

// ---- 端點回應（P7-W7a 定義、W7b 搬進契約；apps/api 與 apps/web 共用同一份形狀） ----

/** stale 的原因（讀取時比出來、不存）；意義見 apps/api/src/overview/overview.ts */
export const STALE_REASONS = ["decadal_changed", "ni_layer_off", "quotes_unavailable"] as const;
export type StaleReason = (typeof STALE_REASONS)[number];

/** 段落的中繼資料（給前端顯示 stale 原因、失敗分類）；A2UI 本身只帶狀態 */
export interface OverviewSectionMeta {
  section: OverviewSectionId;
  state: OverviewSectionState;
  staleReasons?: StaleReason[];
  errorCode?: string;
  generatedAt?: string;
}

/** GET /charts/:id/overview 的回應 */
export interface OverviewResponse {
  chartId: string;
  asOf: string;
  operations: OverviewOperations;
  sections: OverviewSectionMeta[];
  /** 前端第一次打開時要不要自動送 POST run：這張盤沒有任何一列，且這個帳號現在可以呼叫 AI */
  autoGenerate: boolean;
}
