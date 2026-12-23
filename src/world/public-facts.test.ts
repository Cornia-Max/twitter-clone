import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { inDollars } from './exchange';
import { factsAbout, publicFacts, readNumber, unlikely } from './public-facts';

const asked = vi.hoisted(() => ({ answers: [] as unknown[], prompts: [] as string[] }));
vi.mock('@/brain', () => ({
  brainAvailable: () => true,
  brain: {
    research: async () => null,
    json: async ({ prompt }: { prompt: string }) => {
      asked.prompts.push(prompt);
      return asked.answers.shift();
    }
  }
}));
vi.mock('@/mirror', () => ({ mirror: { wikiSummary: async () => null, webSearch: async () => [] } }));
vi.mock('@/mirror/wikidata', () => ({ wikidataAbout: async () => null }));

const amount = (
  of: 'revenue' | 'costs' | 'cash' | 'staff' | 'customers' | 'growthPercent',
  value: number,
  scale: 'one' | 'million' | 'billion' | 'trillion' = 'one',
  currency = 'USD',
  per: 'month' | 'quarter' | 'year' | 'once' = 'month'
) => ({
  of,
  value,
  scale,
  currency,
  per,
  kind: 'estimate' as const,
  basis: 'From its report.',
  source: null
});

beforeEach(() => {
  publicFacts.reset();
  asked.prompts = [];
});
afterEach(() => void (asked.answers = []));

it('reads an amount in any currency, for any time, as dollars a month', () => {
  const yen = readNumber(amount('revenue', 1.8, 'trillion', 'JPY', 'year'))!;
  expect(yen.value).toBeCloseTo(1.8e12 / 155 / 12, -5);
  expect(yen.basis).toBe('From its report. Worked out from JPY 1.8T a year.');
  expect(readNumber(amount('revenue', 127.5, 'billion', 'USD', 'quarter'))?.value).toBeCloseTo(42.5e9);
  expect(readNumber(amount('cash', 2, 'trillion', 'yen', 'year'))?.value).toBeCloseTo(2e12 / 155);
  expect(readNumber(amount('staff', 7000, 'one', '', 'once'))?.value).toBe(7000);
  expect(readNumber(amount('growthPercent', 12.68, 'one', '', 'year'))?.value).toBeCloseTo(1, 2);
  // Written out and with its word.
  expect(readNumber(amount('revenue', 1.8e12, 'trillion', 'JPY', 'year'))?.value).toBeCloseTo(yen.value, 0);
  expect(readNumber(amount('revenue', 5, 'million', 'XYZ'))).toBeUndefined();
  expect(inDollars(1, 'RMB')).toBeCloseTo(1 / 7.1);
});

it('notices what cannot be right for a company of that size', () => {
  const company = (revenue: number, costs: number, cash: number) =>
    unlikely([
      amount('staff', 7000),
      amount('revenue', revenue),
      amount('costs', costs),
      amount('cash', cash)
    ]);
  expect(company(960e6, 820e6, 1e10)).toEqual([]);
  expect(company(1.8e12, 1.6e12, 1e12)).toEqual(['revenue', 'costs']);
  expect(company(1, 1, 1)).toEqual(['revenue', 'costs']);
  expect(company(128, 95e6, 100)).toEqual(['revenue', 'cash']);
});

it('asks once more for what cannot be right, and never keeps it', async () => {
  const file = {
    description: 'Makes consoles.',
    unit: 'yen',
    others: [],
    numbers: [
      amount('customers', 150, 'million'),
      amount('revenue', 1.8e12),
      amount('costs', 1.6, 'trillion', 'JPY', 'year'),
      amount('staff', 7000),
      amount('cash', 2, 'trillion', 'JPY')
    ]
  };
  asked.answers = [file, { numbers: [amount('revenue', 1.8, 'trillion', 'JPY', 'year')] }];
  const { facts } = await factsAbout({ id: 'org:n', name: 'Nintendo', real: true }, 'react');
  const revenue = facts.numbers.find(({ of }) => of === 'revenue')!.value;
  expect(revenue).toBeGreaterThan(5e8);
  expect(revenue).toBeLessThan(2e9);
  expect(facts.unit).toBe('customers');
  expect(asked.prompts[1]).not.toContain('revenue:');
  asked.answers = [file, null];
  const again = await factsAbout({ id: 'org:m', name: 'Nintendo', real: true }, 'react');
  expect(again.facts.numbers.map(({ of }) => of)).not.toContain('revenue');
});
