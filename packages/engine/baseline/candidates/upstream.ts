// 把上游引擎本身當成候選引擎。兩個用途：
//  1. 檢查差分工具自己——上游對上游一定要全綠，不綠就是工具壞了；
//  2. 以環境變數 BASELINE_MUTANT 注入已知的錯誤，確認工具會紅、而且紅在對的那一筆。
// 新引擎完成後不再用這個檔當候選；它只留給 self-test。
import { resolveUpstreamDir, loadUpstreamAsCandidate } from "../upstream.ts";
import type { NatalInput, BaselineCandidate } from "../suites.ts";

interface LunarOut {
  dayCount: number;
  leapMonth: number;
  valid: boolean;
  solar: unknown;
}

// 載入上游之前先留住 worker 給候選引擎的那個時鐘（故意設錯的）：載入上游會把全域 Date 換成基準時間
const ClockSeenByCandidate = Date;
const up = await loadUpstreamAsCandidate(resolveUpstreamDir());
const mutant = process.env.BASELINE_MUTANT ?? "";

const candidate: BaselineCandidate = { ...up };

if (mutant.startsWith("star:")) {
  // 只弄壞指定的那一張盤：拿掉第一個有星的宮的最後一顆星
  const key = mutant.slice("star:".length);
  candidate.natal = (input, asOf) => {
    const chart = up.natal(input, asOf) as { palaces: { stars: unknown[] }[] };
    if (`${input.year}-${input.month}-${input.day}-${input.hour}-${input.gender}` === key) chart.palaces.find((p) => p.stars.length > 0)?.stars.pop();
    return chart;
  };
} else if (mutant === "clock") {
  // 模擬「偷讀系統時鐘」的引擎：虛歲改用 new Date() 自己算
  candidate.natal = (input: NatalInput, asOf) => ({ ...(up.natal(input, asOf) as object), currentAge: new ClockSeenByCandidate().getFullYear() - input.year + 1 });
} else if (mutant === "lunar-only") {
  // 模擬「只做完曆法層」的引擎：natal 只回傳 lunarInfo，其餘欄位都還沒有
  candidate.natal = (input, asOf) => ({ lunarInfo: (up.natal(input, asOf) as { lunarInfo: unknown }).lunarInfo });
} else if (mutant.startsWith("liunian-ji:")) {
  // 流年四化少一顆：指定流年的流年化忌拿掉，其餘各層不動
  const year = Number(mutant.slice("liunian-ji:".length));
  candidate.horoscope = (input) => {
    const out = up.horoscope(input) as { liuNian: { transforms: Record<string, string> } };
    if (input.target.year === year) delete out.liuNian.transforms["忌"];
    return out;
  };
} else if (mutant.startsWith("pattern-never:")) {
  // 某個主格局永遠不命中：只從 detectPatterns 的清單拿掉，《全書》四張格表不動
  const name = mutant.slice("pattern-never:".length);
  candidate.patterns = (input) => {
    const out = up.patterns(input) as { main: { name: string }[] };
    return { ...out, main: out.main.filter((p) => p.name !== name) };
  };
} else if (mutant.startsWith("leap-missing:")) {
  // 某一年的閏月判成不存在：那年的 leapMonth 變 0，閏月的日期全部不合法
  const year = Number(mutant.slice("leap-missing:".length));
  candidate["lunar-input"] = (input) => {
    const out = up["lunar-input"](input) as LunarOut;
    if (input.year !== year) return out;
    const isThatLeap = input.isLeapMonth && input.month === out.leapMonth;
    return { ...out, leapMonth: 0, ...(isThatLeap ? { dayCount: 0, valid: false, solar: null } : {}) };
  };
} else if (mutant === "missing") {
  delete candidate["true-solar"];
} else if (mutant !== "") {
  throw new Error(`不認得的 BASELINE_MUTANT：${mutant}`);
}

export default candidate;
