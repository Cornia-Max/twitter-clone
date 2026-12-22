import { describe, expect, it } from 'vitest';
import { DAY } from '@/kernel/clock';
import { occurrences, readTerms, scheduleOf } from './terms';
import type { Means, RawTerms } from './terms';

const means: Means = {
  capCents: 100_000_00,
  host: 'deepseek.com',
  theirNames: ['DeepSeek', '@deepseek_ai'],
  playerNames: ['Northlight', '@northlight'],
  playerHasShares: true,
  theyHaveShares: true,
  providers: ['runpod', 'anthropic'],
  skus: [{ id: 'rtx-5090', msrpUsd: 2000 }]
};
type Duty = RawTerms['obligations'][number];
const duty = (more: Partial<Duty>): Duty => ({
  by: 'them',
  text: 'Do it',
  check: 'payment',
  dueDays: 10,
  afterDuty: null,
  repeat: 'once',
  times: null,
  usd: null,
  provider: null,
  gpu: null,
  quantity: null,
  days: null,
  percent: null,
  what: null,
  ...more
});
const raw = (obligations: Duty[], more: Partial<RawTerms> = {}): RawTerms => ({
  kind: 'partnership',
  obligations,
  termDays: null,
  noticeDays: null,
  cureDays: 5,
  damagesPlayerUsd: 0,
  damagesThemUsd: 0,
  confidential: false,
  ...more
});
const checksOf = (duties: Duty[]) =>
  readTerms(raw(duties), means).terms.obligations.map(({ check }) => check);

describe('what a contract may promise', () => {
  it('turns every kind of duty into something code can check', () => {
    expect(
      checksOf([
        duty({ usd: 500 }),
        duty({ check: 'credits', usd: 1000, provider: 'RunPod' }),
        duty({ check: 'hardware', gpu: 'RTX-5090', quantity: 2 }),
        duty({ check: 'x_post', what: 'Northlight-7B' }),
        duty({ check: 'website', what: 'our logo among the partners' }),
        duty({ check: 'introduction', what: 'an investor in Berlin' }),
        duty({ check: 'shares', percent: 5 }),
        duty({ check: 'exclusivity', what: 'other labs' }),
        duty({ by: 'player', check: 'hub_repo', what: 'northlight/model' })
      ])
    ).toEqual(
      [
        { kind: 'payment', amountCents: 50_000 },
        { kind: 'credits', provider: 'runpod', amountCents: 100_000 },
        { kind: 'hardware', skuId: 'rtx-5090', quantity: 2 },
        { kind: 'x_post', mentions: ['Northlight-7B', 'Northlight', '@northlight'] },
        { kind: 'website', host: 'deepseek.com', what: 'our logo among the partners' },
        { kind: 'introduction', who: 'an investor in Berlin' },
        { kind: 'shares', share: 0.05 }
      ].concat([
        { kind: 'exclusivity', what: 'other labs' },
        { kind: 'hub_repo', name: 'northlight/model' }
      ] as never)
    );
  });

  it('holds exactly the GPUs, the price and the days that were agreed, and never quietly fewer', () => {
    const cloudy = {
      ...means,
      capCents: 100_000_000,
      shipsNothing: true,
      clouds: [{ id: 'runpod', name: 'Runpod', skus: [{ id: 'rtx-5090', hourlyCents: 90 }] }]
    };
    const wish = duty({ check: 'compute', gpu: 'rtx-5090', quantity: 1024, usd: 0.25, days: 30 });
    const { terms, problems } = readTerms(raw([wish]), cloudy);
    expect(problems).toEqual([]);
    expect(terms.obligations[0].check).toEqual({
      kind: 'compute',
      provider: 'runpod',
      skuId: 'rtx-5090',
      gpuCount: 1024,
      hourlyCents: 25,
      days: 30
    });
    expect(terms.obligations[0].text).toContain('1,024x');
    const saying = (change: Partial<Duty>, by = cloudy) =>
      readTerms(raw([{ ...wish, ...change }]), by).problems.join(' ');
    expect(saying({ usd: 0, days: 1000 })).toMatch(/give away/);
    expect(saying({ usd: 2 })).toMatch(/no advantage/);
    expect(saying({ quantity: 50_000 })).toMatch(/16,384/);
    expect(saying({ check: 'hardware' })).toMatch(/ship none/);
    expect(saying({ check: 'credits', provider: 'runpod', usd: 5_000_000 })).toMatch(/beyond/);
    expect(readTerms(raw([wish]), means).problems.join(' ')).toMatch(/no GPUs in a cloud/);
    // Paid up front for the whole month, and then billed for every hour as well.
    const prepaid = (usd: number) => [
      duty({ by: 'player', check: 'payment', usd: 180_000, text: 'Pays for the month' }),
      { ...wish, usd, afterDuty: 1 }
    ];
    expect(readTerms(raw(prepaid(0.25)), cloudy).problems.join(' ')).toMatch(
      /prepaid, so usd of that duty is 0/
    );
    expect(readTerms(raw(prepaid(0)), cloudy).problems).toEqual([]);
  });

  it('leaves out what this world cannot deliver and says why', () => {
    const { terms, problems } = readTerms(
      raw([
        duty({ usd: 5_000_000 }),
        duty({ check: 'credits', usd: 100, provider: 'aws' }),
        duty({ check: 'hardware', gpu: 'quantum-9' }),
        duty({ check: 'other', text: 'Be nice' }),
        duty({ check: 'hub_repo', text: 'Publish weights' }),
        duty({ by: 'player', check: 'hardware', gpu: 'rtx-5090' }),
        duty({ by: 'player', check: 'credits', usd: 10, provider: 'runpod' }),
        duty({ by: 'player', check: 'other', text: 'Attend the call' })
      ]),
      means
    );
    expect(problems).toHaveLength(7);
    expect(terms.obligations).toEqual([
      { by: 'player', text: 'Attend the call', check: undefined, dueInMs: 10 * DAY }
    ]);
    const poor = { ...means, host: undefined, theyHaveShares: false, playerHasShares: false };
    expect(
      readTerms(
        raw([
          duty({ check: 'website' }),
          duty({ check: 'shares', percent: 5 }),
          duty({ by: 'player', check: 'shares', percent: 5 })
        ]),
        poor
      ).terms.obligations
    ).toHaveLength(0);
  });

  it('promises a place on the one site they can really change', () => {
    expect(
      checksOf([duty({ check: 'website', what: 'partner page of deepseekfoundation.org: name and logo' })])
    ).toEqual([
      { kind: 'website', host: 'deepseek.com', what: 'partner page of deepseek.com: name and logo' }
    ]);
  });

  it('clamps amounts, times and damages', () => {
    const { terms } = readTerms(
      raw(
        [
          duty({ check: 'hardware', gpu: 'rtx-5090', quantity: 50, dueDays: 0 }),
          duty({ by: 'player', check: 'shares', percent: 95, dueDays: -4 }),
          duty({ check: 'payment', usd: 100, dueDays: NaN, repeat: 'monthly', times: 1e9 })
        ],
        { termDays: 99_999, noticeDays: -1, cureDays: 900, damagesPlayerUsd: 1e12, damagesThemUsd: 1e12 }
      ),
      means
    );
    expect(terms.obligations[0]).toMatchObject({ check: { quantity: 50 }, dueInMs: 7 * DAY });
    expect(terms.obligations[1]).toMatchObject({ check: { share: 0.49 }, dueInMs: DAY });
    expect(terms.obligations[2]).toMatchObject({ dueInMs: 0, times: 260 });
    expect(terms).toMatchObject({ termMs: 1825 * DAY, noticeMs: 0, cureMs: 30 * DAY });
    expect(terms.penaltyCents).toBeLessThan(1e9);
    expect(terms.counterPenaltyCents).toBeLessThanOrEqual(means.capCents);
  });

  it('keeps chains of duties intact when one is dropped, and breaks circles', () => {
    const { terms } = readTerms(
      raw([
        duty({ check: 'other', text: 'Impossible' }),
        duty({ by: 'player', check: 'x_post', dueDays: 7, repeat: 'weekly', times: 4 }),
        duty({ usd: 100, afterDuty: 2, dueDays: 14 }),
        duty({ usd: 100, afterDuty: 1 })
      ]),
      means
    );
    expect(terms.obligations[1].after).toEqual({ index: 0, ms: 14 * DAY });
    expect(terms.obligations[2]).toMatchObject({ dueInMs: 10 * DAY });
    const circle = readTerms(raw([duty({ usd: 1, afterDuty: 2 }), duty({ usd: 1, afterDuty: 1 })]), means);
    expect(circle.terms.obligations.every(({ after }) => !after)).toBe(true);
  });

  it('gives a term to what would otherwise never end', () => {
    expect(readTerms(raw([duty({ check: 'exclusivity', what: 'x' })]), means).terms.termMs).toBe(365 * DAY);
    const monthly = readTerms(raw([duty({ usd: 100, repeat: 'monthly' })], { termDays: 90 }), means).terms;
    expect(occurrences(monthly.obligations[0], monthly.termMs)).toBe(3);
    expect(monthly.valueCents).toBe(30_000);
  });

  it('writes the binding schedule from the checked terms', () => {
    const { terms } = readTerms(
      raw([
        duty({ by: 'player', check: 'x_post', text: 'Publish a post about DeepSeek.', dueDays: 7 }),
        duty({ usd: 100, text: 'Pay $100', afterDuty: 1, dueDays: 14 })
      ]),
      means
    );
    expect(scheduleOf(terms, { player: 'Northlight', them: 'DeepSeek' })).toBe(
      '1. **Northlight:** Publish a post about DeepSeek, within 7 days of signature.\n2. **DeepSeek:** Pay $100, within 14 days after item 1 is done.'
    );
  });
});
