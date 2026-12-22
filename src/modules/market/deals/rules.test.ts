import { describe, expect, it } from 'vitest';
import {
  diligenceTime,
  floorCents,
  mayInvest,
  mayLend,
  monthlyPayment,
  outstanding,
  partOf,
  requirements,
  sellShares,
  tendered
} from './rules';
import type { DealFacts, Holder } from './rules';

const deal = (change: Partial<DealFacts> = {}): DealFacts => ({
  priceCents: 2_000_000_000_000,
  share: 1,
  after: 1,
  listed: false,
  small: false,
  sector: 'ai',
  targetCountry: 'US',
  buyerCountry: 'US',
  ...change
});
const who = (facts: DealFacts): string[] => requirements(facts).map(({ kind, domain }) => domain ?? kind);

describe('price floor', () => {
  it('does not sell control below value', () => {
    expect(floorCents({ worthCents: 1000, share: 1, listed: false })).toBe(900);
    expect(floorCents({ worthCents: 1000, share: 1, listed: true })).toBe(1000);
    expect(floorCents({ worthCents: 1000, share: 0.1, listed: false })).toBe(85);
  });
});

describe('who has to agree', () => {
  it('asks nobody but the founder for a small company', () => {
    expect(who(deal({ small: true }))).toEqual([]);
  });
  it('knows competition and foreign investment law', () => {
    expect(who(deal())).toEqual(['board', 'holders', 'ftc.gov']);
    expect(who(deal({ buyerCountry: 'JM' }))).toContain('commerce.gov');
    expect(who(deal({ targetCountry: 'CN' }))).toContain('english.www.gov.cn');
    expect(who(deal({ targetCountry: 'FR' }))).toEqual([
      'board',
      'holders',
      'ftc.gov',
      'ec.europa.eu',
      'elysee.fr'
    ]);
    expect(who(deal({ targetCountry: 'CN', sector: 'retail' }))).not.toContain('english.www.gov.cn');
  });
  it('leaves small stakes to the board', () => {
    expect(who(deal({ share: 0.02, after: 0.02, targetCountry: 'CN' }))).toEqual(['board']);
  });
  it('takes longer for larger deals', () => {
    expect(diligenceTime(5_000_000, true)).toBeLessThan(diligenceTime(500_000_000_000, false));
  });
});

describe('financing', () => {
  const loan = { cents: 4_000_000, ratePercent: 11, priceCents: 10_000_000, otherDebtCents: 0 };
  it('lends up to half and what the business carries', () => {
    expect(mayLend(loan)).toBe(true);
    expect(mayLend({ ...loan, otherDebtCents: 2_000_000 })).toMatch(/half/);
    expect(mayLend({ ...loan, yearlyProfitCents: 500_000 })).toMatch(/too little/);
    expect(mayLend({ ...loan, ratePercent: 0 })).toMatch(/interest/);
  });
  it('invests at the price or better for the investor', () => {
    const round = { cents: 3_000_000, percent: 35, priceCents: 10_000_000, raisedCents: 0, givenAway: 0 };
    expect(mayInvest(round)).toBe(true);
    expect(mayInvest({ ...round, percent: 10 })).toMatch(/less/);
    expect(mayInvest({ ...round, raisedCents: 6_000_000 })).toMatch(/quarter/);
  });
  it('pays a loan back completely', () => {
    const payment = monthlyPayment(1_200_000, 12, 24);
    let owed = 1_200_000;
    for (let i = 0; i < 24; i++) owed = owed * 1.01 - payment;
    expect(owed).toBeLessThanOrEqual(0);
    expect(owed).toBeGreaterThan(-100);
  });
});

describe('tender offer', () => {
  it('needs a premium, and the board matters', () => {
    const at = (offer: number, board: 'for' | 'against' | 'silent' = 'silent') =>
      tendered({ offer, price: 100, board });
    expect(at(99)).toBeLessThan(0.02);
    expect(at(110)).toBeLessThan(0.3);
    expect(at(140)).toBeGreaterThan(0.85);
    expect(at(122, 'against')).toBeLessThan(0.2);
    expect(at(122, 'for')).toBeGreaterThan(0.75);
    expect(tendered({ offer: 130, price: 100, board: 'silent', rival: 140 })).toBeLessThan(0.02);
  });
});

describe('cap table', () => {
  const holders: Holder[] = [
    { name: 'Alex', shares: 8_000_000, class: 'common' },
    { name: 'Sequoia', shares: 2_000_000, class: 'preferred', investedCents: 100 }
  ];
  it('moves shares without making any', () => {
    const after = sellShares(holders, { from: 'Alex', to: 'Acme', share: 0.3, paidCents: 5 });
    expect(outstanding(after)).toBe(10_000_000);
    expect(partOf(after, 'Acme')).toBe(0.3);
    expect(partOf(after, 'Alex')).toBe(0.5);
    const again = sellShares(after, { from: 'Alex', to: 'Acme', share: 0.9, paidCents: 5 });
    expect(partOf(again, 'Alex')).toBe(0);
    expect(partOf(again, 'Acme')).toBe(0.8);
    expect(again.filter(({ name }) => name === 'Acme')).toHaveLength(1);
    expect(again.find(({ name }) => name === 'Alex')).toBeUndefined();
  });
});
