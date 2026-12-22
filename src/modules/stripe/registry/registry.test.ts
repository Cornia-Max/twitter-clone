import { describe, expect, it } from 'vitest';
import { DAY, HOUR } from '@/kernel/clock';
import { fromEastern, toEastern } from '../engine/business-days';
import {
  assumedParTax,
  authorizedSharesTax,
  baseFee,
  decisionAt,
  lateCharges,
  receivedAt,
  speedFee
} from './fees';
import { assistantOpen } from './irs';
import { applyFiling, decide, electionDue, resubmit } from './lifecycle';
import { hasEnding, nameKey, nameProblem, sameName, shortName } from './names';
import { makePdf } from './pdf';
import { shareOf } from './taxes';
import type { Company } from '@/contracts/company';
import type { Filing } from './state';

const wall = (y: number, m: number, d: number, h: number, min = 0): number =>
  fromEastern(Date.UTC(y, m, d, h, min));

describe('names', () => {
  it('ignores what does not distinguish a name', () => {
    expect(nameKey('The Acme & Sons, Inc.')).toBe('ACME AND SONS');
    expect(sameName('Open Harbor, Inc.', 'OPENHARBOR LLC')).toBe(true);
    expect(sameName('Open Harbor Inc.', 'Open Harbour Inc.')).toBe(false);
    expect(shortName('Acme Labs, Inc.')).toBe('Acme Labs');
  });
  it('wants the right ending', () => {
    expect(hasEnding('Acme LLC', 'LLC')).toBe(true);
    expect(hasEnding('Acme L.L.C.', 'LLC')).toBe(true);
    expect(hasEnding('Acme Inc.', 'LLC')).toBe(false);
    expect(nameProblem('Acme', 'C Corporation')?.kind).toBe('ending');
    expect(nameProblem('Acme, Inc.', 'C Corporation')).toBeNull();
  });
  it('stops misleading words', () => {
    expect(nameProblem('River Bank Inc.', 'C Corporation')?.text).toMatch(/State Bank Commissioner/);
    expect(nameProblem('Embankment Inc.', 'C Corporation')).toBeNull();
  });
});

describe('processing times', () => {
  const id = 'fil_x';
  it('finishes one-hour service within the hour while the office is open', () => {
    const at = wall(2026, 7, 5, 11);
    expect(decisionAt(at, 'one_hour', id) - at).toBeLessThanOrEqual(HOUR);
  });
  it('moves what arrives after the cut-off to the next business day', () => {
    const friday = wall(2026, 7, 7, 15);
    const received = new Date(receivedAt(friday, 'same_day'));
    expect([received.getUTCDay(), received.getUTCHours(), received.getUTCMinutes()]).toEqual([1, 8, 30]);
    expect(decisionAt(friday, 'same_day', id)).toBeGreaterThan(wall(2026, 7, 10, 8, 30));
  });
  it('orders the speeds', () => {
    const at = wall(2026, 7, 5, 10);
    const times = (['one_hour', 'two_hour', 'same_day', 'day', 'standard'] as const).map((s) =>
      decisionAt(at, s, id)
    );
    expect([...times].sort((a, b) => a - b)).toEqual(times);
    const days = (times[4] - at) / DAY;
    expect(days).toBeGreaterThan(5);
    expect(days).toBeLessThan(18);
  });
});

describe('fees and taxes', () => {
  it('uses the published schedule', () => {
    expect(baseFee('formation', 'C Corporation') + speedFee('day', 'formation')).toBe(15_900);
    expect(baseFee('formation', 'LLC')).toBe(11_000);
    expect(speedFee('same_day', 'amendment')).toBe(20_000);
    expect(speedFee('one_hour', 'formation')).toBe(100_000);
  });
  it('shocks startups with the authorized shares method', () => {
    expect(authorizedSharesTax(5_000)).toBe(17_500);
    expect(authorizedSharesTax(10_000)).toBe(25_000);
    expect(authorizedSharesTax(10_000_000)).toBe(8_516_500);
    expect(
      assumedParTax({
        authorized: 10_000_000,
        issued: 8_000_000,
        grossAssetsCents: 5_000_000,
        parCents: 0.001
      })
    ).toBe(40_000);
    expect(
      assumedParTax({
        authorized: 10_000_000,
        issued: 8_000_000,
        grossAssetsCents: 300_000_000,
        parCents: 0.001
      })
    ).toBe(160_000);
  });
  it('asks a new corporation only for the days it existed', () => {
    const since = (y: number, m: number, d: number): Company =>
      ({ filedAt: fromEastern(Date.UTC(y, m, d, 11)) }) as Company;
    expect(shareOf(since(2026, 11, 23), 2026) * 365).toBeCloseTo(9);
    expect(shareOf(since(2026, 11, 23), 2027)).toBe(1);
    expect(shareOf(since(2026, 6, 2), 2026)).toBeCloseTo(183 / 365);
  });
  it('adds a penalty and interest', () => {
    expect(lateCharges(40_000, 1000, 900)).toBe(0);
    expect(lateCharges(40_000, 0, DAY)).toBe(20_900);
  });
});

describe('filing', () => {
  const company: Company = {
    id: 'co',
    name: 'Acme',
    legalName: 'Acme, Inc.',
    type: 'C Corporation',
    state: 'Delaware',
    status: 'filing',
    sector: '',
    description: '',
    filedAt: 1,
    sharesAuthorized: 10_000_000,
    holders: []
  };
  const filing: Filing = {
    id: 'fil',
    kind: 'formation',
    via: 'state',
    companyId: 'co',
    name: 'Acme, Inc.',
    type: 'C Corporation',
    speed: 'day',
    submittedAt: 1,
    decidesAt: 2,
    status: 'pending',
    costCents: 0,
    number: '1'
  };
  it('rejects a taken or unlawful name and accepts the corrected one', () => {
    expect(decide(filing, 'ACME LLC')).toMatchObject({
      approved: false,
      reason: expect.stringContaining('ACME LLC')
    });
    expect(decide({ ...filing, name: 'Acme Bank, Inc.' }).approved).toBe(false);
    const again = resubmit(
      { ...filing, status: 'rejected', reason: 'x' },
      'Acme Harbor, Inc.',
      wall(2026, 7, 5, 10)
    );
    expect(again).toMatchObject({ status: 'pending', name: 'Acme Harbor, Inc.', reason: undefined });
    expect(again.decidesAt).toBeGreaterThan(again.submittedAt);
    expect(decide(again).approved).toBe(true);
  });
  it('forms, renames and dissolves', () => {
    const formed = applyFiling(company, filing, 5, '10412345');
    expect(formed).toMatchObject({ status: 'active', incorporatedAt: 5, fileNumber: '10412345' });
    const renamed = applyFiling(formed, { ...filing, kind: 'amendment', name: 'Harbor AI, Inc.' }, 6, 'no');
    expect(renamed).toMatchObject({
      name: 'Harbor AI',
      legalName: 'Harbor AI, Inc.',
      fileNumber: '10412345'
    });
    expect(applyFiling(renamed, { ...filing, kind: 'dissolution' }, 7, 'no').status).toBe('dissolved');
    expect(electionDue(0)).toBe(30 * DAY);
  });
});

describe('IRS assistant', () => {
  it('keeps office hours', () => {
    expect(assistantOpen(wall(2026, 7, 5, 10))).toBe(true);
    expect(assistantOpen(wall(2026, 7, 5, 3))).toBe(false);
    expect(assistantOpen(wall(2026, 7, 8, 22))).toBe(false);
    expect(assistantOpen(wall(2026, 7, 9, 12))).toBe(false);
    expect(new Date(toEastern(wall(2026, 7, 9, 19))).getUTCHours()).toBe(19);
  });
});

describe('pdf', () => {
  it('writes a file with a valid cross-reference table', () => {
    const text = new TextDecoder().decode(makePdf([{ text: 'Hello (world) “quoted”' }]));
    const start = Number(/startxref\n(\d+)/.exec(text)?.[1]);
    expect(text.slice(start, start + 4)).toBe('xref');
    expect(text).toContain('(Hello \\(world\\) "quoted")');
  });
});
