// 起手問題的守門（P7-W9a）：六類都在、順序固定、每類 3–4 題、題目不重複；健康類不引導到診斷、用藥或就醫。
import {describe, expect, it} from 'vitest';
import {STARTER_CATEGORIES, STARTER_CATEGORY_IDS} from '../src/agent/starters';

/** 健康類不可出現的方向（AGENTS.md「健康內容」：不寫疾病診斷、不給用藥或就醫建議） */
const MEDICAL = /診斷|疾病|病|藥|就醫|醫生|醫院|檢查|治療|開刀|手術|臟|器官/;

describe('起手問題', () => {
  it('六類依序都在：今年運勢、感情、財運、事業、大運、健康與人際', () => {
    expect(STARTER_CATEGORIES.map((c) => c.label)).toEqual(['今年運勢', '感情', '財運', '事業', '大運', '健康與人際']);
    expect(STARTER_CATEGORIES.map((c) => c.id)).toEqual([...STARTER_CATEGORY_IDS]);
  });

  it('每類 3–4 題，全部題目不重複、都是問句', () => {
    const all = STARTER_CATEGORIES.flatMap((c) => c.questions);
    for (const c of STARTER_CATEGORIES) {
      expect(c.questions.length, c.id).toBeGreaterThanOrEqual(3);
      expect(c.questions.length, c.id).toBeLessThanOrEqual(4);
    }
    expect(new Set(all).size).toBe(all.length);
    for (const q of all) expect(q, q).toMatch(/？$/);
  });

  it('健康類只問體質傾向與該留意的方向，不引導到診斷、用藥或就醫', () => {
    const health = STARTER_CATEGORIES.find((c) => c.id === 'health-people')!;
    for (const q of health.questions) expect(q, q).not.toMatch(MEDICAL);
    // 偵測器自身的正例：真的有醫療字眼時要抓得到
    for (const bad of ['我會不會生病？', '我該去哪家醫院檢查？', '我適合吃什麼藥？']) expect(bad).toMatch(MEDICAL);
  });

  it('不問讀本答不了的具體日期吉凶', () => {
    for (const q of STARTER_CATEGORIES.flatMap((c) => c.questions)) expect(q, q).not.toMatch(/哪一天|幾月幾日|吉日|良辰|擇日/);
  });
});
