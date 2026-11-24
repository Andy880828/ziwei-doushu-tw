// 命盤總覽骨架（P7-W6）：零 LLM、純函式，從已排好的 DTO 取出每段要擺的盤面事實，組成 A2UI 操作。
//
// 只「搬運」：宮位、主星、亮度、生年四化、五行局取自 ChartDto；流年段取自 timeLayers（同一份 horoscope 結果，
// 與 agent 的 read_year 工具同源）。不新增任何安星、四化、亮度規則，也不寫任何斷語文字。
// 每段對應哪個宮位：取 domain 的 TOPICS（段落的 topic → palace），不在這裡另列一份。
// 與引擎逐欄一致由 test/overview-skeleton.test.ts 以 1,000 張盤守住。
import {
  OVERVIEW_SECTIONS,
  displayedBrightnessId,
  toOverviewOperations,
  type ChartDto,
  type ChartPalaceDto,
  type OverviewFact,
  type OverviewOperations,
  type OverviewSectionId,
  type OverviewSectionSpec,
  type TimeLayersDto,
} from "@ziwei/contracts";
import { TOPICS, type BranchId, type PalaceId } from "@ziwei/domain";

const ymdString = (y: { year: number; month: number; day: number }): string => `${y.year}-${String(y.month).padStart(2, "0")}-${String(y.day).padStart(2, "0")}`;

/** 該段對應的宮位（本命盤的 palace id）；year 段沒有 */
function sectionPalace(section: OverviewSectionId): PalaceId | null {
  const topic = OVERVIEW_SECTIONS.find((s) => s.id === section)!.topic;
  return topic === null ? null : TOPICS.find((t) => t.id === topic)!.palace;
}

function palaceFacts(chart: ChartDto, palaceId: PalaceId): OverviewFact[] {
  const byBranch = (b: BranchId): ChartPalaceDto => chart.palaces.find((p) => p.branch === b)!;
  const p = chart.palaces.find((x) => x.palace === palaceId)!;
  const facts: OverviewFact[] = [];
  const stars = (from: ChartPalaceDto) =>
    from.majorStars.map((s): OverviewFact => ({ fact: "star", palace: from.palace, star: s.id, brightness: displayedBrightnessId(s) }));
  if (p.isEmpty) {
    // 空宮借對宮：主星是被借那一宮的 majorStars，事實的 palace 標被借的宮
    const from = byBranch(p.borrowedFromBranch!);
    facts.push({ fact: "empty", palace: p.palace, borrowedFrom: from.palace }, ...stars(from));
  } else facts.push(...stars(p));
  for (const s of [...p.majorStars, ...p.auxStars, ...p.miscStars]) {
    if (s.natalSihua !== null) facts.push({ fact: "sihua", palace: p.palace, star: s.id, sihua: s.natalSihua });
  }
  return facts;
}

function yearFacts(chart: ChartDto, t: Extract<TimeLayersDto, { kind: "resolved" }>): OverviewFact[] {
  const palaceOf = (b: BranchId): PalaceId => chart.palaces.find((p) => p.branch === b)!.palace;
  const y = t.yearly;
  const facts: OverviewFact[] = [
    { fact: "yearPillar", year: y.year, nominalAge: t.nominalAge, stem: y.stem, branch: y.branch },
    { fact: "yearMing", palace: palaceOf(y.branch) },
  ];
  if (t.decadal !== null) facts.push({ fact: "yearDecadal", palace: palaceOf(t.decadal.palaceBranch), startAge: t.decadal.startAge, endAge: t.decadal.endAge });
  for (const x of y.transforms) facts.push({ fact: "yearSihua", sihua: x.sihua, star: x.star, palace: x.palaceBranch === null ? null : palaceOf(x.palaceBranch) });
  return facts;
}

/**
 * 總覽骨架：每段狀態 skeleton，只有盤面事實。asOf 沒給（needs-as-of）時沒有 year 段、Overview.asOf 為 null——
 * 後端不讀時鐘，也不編一個「今年」。
 */
export function buildOverviewSkeleton(chart: ChartDto, timeLayers: TimeLayersDto): OverviewOperations {
  return toOverviewOperations(overviewSkeletonSpecs(chart, timeLayers));
}

/** 骨架的組版輸入（每段 skeleton、只有事實）。W7a 的總覽端點在這份上換入已存的白話，再交給 toOverviewOperations。 */
export function overviewSkeletonSpecs(chart: ChartDto, timeLayers: TimeLayersDto): { asOf: string | null; sections: OverviewSectionSpec[] } {
  const resolved = timeLayers.kind === "resolved" ? timeLayers : null;
  const sections: OverviewSectionSpec[] = [];
  for (const s of OVERVIEW_SECTIONS) {
    const palace = sectionPalace(s.id);
    if (palace === null) {
      if (resolved !== null) sections.push({ section: s.id, state: "skeleton", facts: yearFacts(chart, resolved) });
      continue;
    }
    const facts = palaceFacts(chart, palace);
    // 五行局屬於命宮的事實：放在以命宮為對應宮位的段落（命格總覽、性格特質）
    if (palace === "ming") facts.push({ fact: "ju", wuxingJu: chart.wuxingJu });
    sections.push({ section: s.id, state: "skeleton", facts });
  }
  return { asOf: resolved === null ? null : ymdString(resolved.asOf), sections };
}
