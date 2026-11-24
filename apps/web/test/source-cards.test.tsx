// 出處卡元件：沒有出處、載入成功（授權、來源、倪師內容的標示）、對不上讀本（400）各一種狀態都要寫明。
import {cleanup, render, screen, waitFor} from '@testing-library/react';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {NI_CONTENT_NOTICE} from '@ziwei/contracts';
import type {SourceCardsResponse} from '@ziwei/contracts';
import {SourceCards} from '../src/agent/ChatPanel';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const CARD = {topic: 'career', asOf: '2026-11-24', units: ['content:1', 'content:2']} as const;
const SOURCE = {id: 1, name: '紫微斗数开源解读数据集 v4.0', attribution: '來源：…（管線用的字串）', license: 'CC-BY-4.0'};
const OK: SourceCardsResponse = {
  topic: 'career',
  asOf: '2026-11-24',
  cards: [
    {key: 'content:1', category: 'content', text: '**事業**穩定', license: 'CC-BY-4.0', nc: 'none', niContent: false, ncFree: false, source: SOURCE},
    {key: 'content:2', category: 'content', text: '倪師說位高無權', license: 'CC-BY-4.0', nc: 'pure', niContent: true, ncFree: false, source: SOURCE},
  ],
};

function stubFetch(status: number, body: unknown): string[] {
  const urls: string[] = [];
  vi.stubGlobal('fetch', async (url: string) => {
    urls.push(url);
    return new Response(JSON.stringify(body), {status, headers: {'content-type': 'application/json'}});
  });
  return urls;
}

describe('出處卡', () => {
  it('沒有出處：寫明「目前還沒有引用」，不打 API', () => {
    const urls = stubFetch(200, OK);
    render(<SourceCards chartId="c1" card={null} onClose={() => {}} />);
    expect(screen.getByText(/目前還沒有引用/u)).toBeTruthy();
    expect(urls).toEqual([]);
  });

  it('載入成功：用 state 裡的 id 取內容；每則有授權連結；倪師內容有「禁止商用」標示與聲明；來源寫資料集名稱', async () => {
    const urls = stubFetch(200, OK);
    const {container} = render(<SourceCards chartId="c1" card={{...CARD, units: [...CARD.units]}} onClose={() => {}} />);
    await waitFor(() => expect(container.querySelectorAll('.source-card')).toHaveLength(2));
    expect(urls).toEqual(['/api/charts/c1/sources?topic=career&asOf=2026-11-24&units=content%3A1%2Ccontent%3A2']);
    expect(screen.getByText('出處・事業職業')).toBeTruthy();
    const links = [...container.querySelectorAll('.source-card a')].map((a) => [a.textContent?.replace('(opens in new tab)', ''), a.getAttribute('href')]);
    expect(links).toEqual([
      ['CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0/deed.zh-hant'],
      ['CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0/deed.zh-hant'],
    ]);
    const cards = [...container.querySelectorAll('.source-card')];
    expect(cards.map((c) => c.hasAttribute('data-ni'))).toEqual([false, true]);
    expect(cards[1]!.textContent).toContain('倪海廈內容・禁止商用');
    expect(cards[0]!.querySelector('strong')?.textContent).toBe('事業');
    expect(container.querySelector('.source-cards-foot')!.textContent).toContain(NI_CONTENT_NOTICE);
    expect(container.querySelector('.source-cards-foot')!.textContent).toContain(`來源：${SOURCE.name}`);
  });

  it('單元對不上讀本（400）：寫明要再問一次，不顯示空白', async () => {
    stubFetch(400, {error: {code: 'validation_failed', message: 'x', fields: [{path: 'units.0', code: 'not_in_reading', message: 'x'}]}});
    render(<SourceCards chartId="c1" card={{...CARD, units: [...CARD.units]}} onClose={() => {}} />);
    await waitFor(() => expect(screen.getByText(/對不上目前的斷語資料/u)).toBeTruthy());
  });
});
