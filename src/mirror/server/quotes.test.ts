import { describe, expect, it } from 'vitest';
import {
  accountsFrom,
  withoutStrays,
  findTickers,
  historyFrom,
  infoboxFrom,
  parseDirectory,
  quoteFrom
} from './quotes';

const chart = {
  meta: {
    symbol: 'NVDA',
    currency: 'USD',
    longName: 'NVIDIA Corporation',
    fullExchangeName: 'NasdaqGS',
    instrumentType: 'EQUITY',
    regularMarketTime: 1797886800,
    regularMarketPrice: 141.44,
    fulldayPrice: 134.68,
    previousClose: 141.22,
    chartPreviousClose: 141.22
  },
  timestamp: [1797843600, 1797843900, 1797844200],
  indicators: { quote: [{ close: [144.3, null, 144.9], volume: [0, null, 120] }] },
  events: {
    dividends: { a: { amount: 0.01, date: 1797800000 } },
    splits: { b: { date: 1717900000, numerator: 10, denominator: 1 } }
  }
};

describe('prices', () => {
  it('takes the last trade of any session and keeps the regular close apart', () => {
    expect(quoteFrom(chart)).toMatchObject({
      symbol: 'NVDA',
      exchange: 'NASDAQ',
      kind: 'stock',
      price: 134.68,
      regular: 141.44,
      previousClose: 141.22,
      at: 1797886800000
    });
    expect(quoteFrom(chart)?.day).toHaveLength(2);
    expect(quoteFrom({ meta: {} })).toBeNull();
  });

  it('reads bars, dividends and splits', () => {
    const history = historyFrom('NVDA', '1D', chart);
    expect(history.bars).toEqual([
      { at: 1797843600000, price: 144.3 },
      { at: 1797844200000, price: 144.9, volume: 120 }
    ]);
    expect(history.dividends).toEqual([{ at: 1797800000000, amount: 0.01 }]);
    expect(history.splits[0].ratio).toBe(10);
  });
});

describe('directory', () => {
  const nasdaq = parseDirectory(
    `Symbol|Security Name|Market Category|Test Issue|Financial Status|Round Lot Size|ETF|NextShares
NVDA|NVIDIA Corporation - Common Stock|Q|N|N|100|N|N
NVDX|T-Rex 2X Long NVIDIA Daily Target ETF|G|N|N|100|Y|N
AACIW|Armada Acquisition Corp. III - Warrant|G|N|N|100|N|N
ZAZZT|Tick Pilot Test Stock|G|Y|N|100|N|N
File Creation Time: 1222202603:01|||||||`
  );
  const other = parseDirectory(
    `ACT Symbol|Security Name|Exchange|CQS Symbol|ETF|Round Lot Size|Test Issue|NASDAQ Symbol
BRK.B|Berkshire Hathaway Inc. Class B Common Stock|N|BRK.B|N|100|N|BRK.B
F|Ford Motor Company Common Stock|N|F|N|100|N|F`
  );

  it('keeps shares and funds, with clean names', () => {
    expect(nasdaq.map(({ symbol, name }) => [symbol, name])).toEqual([
      ['NVDA', 'NVIDIA Corporation'],
      ['NVDX', 'T-Rex 2X Long NVIDIA Daily Target ETF']
    ]);
    expect(other[0]).toEqual({
      symbol: 'BRK-B',
      name: 'Berkshire Hathaway Inc.',
      exchange: 'NYSE',
      etf: false
    });
  });

  it('finds by symbol and by name', () => {
    const all = [...nasdaq, ...other];
    expect(findTickers(all, 'nvidia')[0].symbol).toBe('NVDA');
    expect(findTickers(all, 'brk.b')[0].symbol).toBe('BRK-B');
    expect(findTickers(all, 'f')[0].symbol).toBe('F');
    expect(findTickers(all, 'zzz')).toEqual([]);
  });
});

describe('companies', () => {
  it('adds up four quarters or none', () => {
    const line = (type: string, values: number[]) => ({
      meta: { type: [type] },
      [type]: values.map((raw, i) => ({ asOfDate: `2026-0${i + 1}-30`, reportedValue: { raw } }))
    });
    const result = [
      line('quarterlyNetIncome', [1, 2, 3, 4, 5]),
      line('quarterlyOrdinarySharesNumber', [9, 10]),
      line('quarterlyOperatingRevenue', [7, 7])
    ] as never;
    expect(accountsFrom({ timeseries: { result } })).toEqual({
      netIncome: 14,
      sharesOutstanding: 10,
      revenue: undefined,
      asOf: '2026-05-30'
    });
  });

  it('counts receipts instead of ordinary shares where one stands for several', () => {
    const shares = {
      meta: { type: ['quarterlyOrdinarySharesNumber'] },
      quarterlyOrdinarySharesNumber: [
        { asOfDate: '2026-06-30', currencyCode: 'TWD', reportedValue: { raw: 25_000 } }
      ]
    };
    const answer = { timeseries: { result: [shares] } } as never;
    expect(accountsFrom(answer, 'Taiwan Semiconductor Manufacturing', 'TSM').sharesOutstanding).toBe(5000);
  });

  it('reads the facts of an infobox', () => {
    expect(
      infoboxFrom(`{{Infobox company
| name = Nvidia Corporation
| founded = {{start date and age|1993|04|05}} in [[Sunnyvale, California]]
| hq_location = [[2788 San Tomas Expressway]]
| hq_location_city = [[Santa Clara, California]]
| key_people = {{ubl
 | [[Jensen Huang]] ([[President (corporate title)|president]] and [[Chief executive officer|CEO]])
 | [[Colette Kress]] (CFO)}}
| num_employees = {{increase}} 42,000 (2026)
}}`)
    ).toMatchObject({ ceo: 'Jensen Huang', employees: '42,000', founded: '1993' });
  });

  it('leaves out single prices that both neighbours contradict, and keeps real jumps', () => {
    const line = (...prices: number[]): { price: number }[] => prices.map((price) => ({ price }));
    expect(withoutStrays(line(100, 100.2, 93, 100.1, 100.3))).toEqual(line(100, 100.2, 100.1, 100.3));
    expect(withoutStrays(line(100, 100.2, 93, 92.8, 93.1))).toHaveLength(5);
  });
});
