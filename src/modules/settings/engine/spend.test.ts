import { describe, expect, it } from 'vitest';
import { priceOf } from '@/brain/models';
import {
  ambientCallUsd,
  breakdown,
  BUDGETS,
  budgetInWords,
  dayKey,
  hourlyUsd,
  lastDays,
  money,
  monthUsd,
  nearestBudget,
  taskLabel,
  typicalCallUsd
} from './spend';
import type { UsageDay } from './spend';

const haiku = priceOf('claude-haiku-5-5');
const day = (usd: number, byTask: UsageDay['byTask'] = {}): UsageDay => ({
  usd,
  calls: 1,
  tokensIn: 0,
  tokensOut: 0,
  byTask
});

describe('money', () => {
  it('keeps small amounts readable', () => {
    expect([0, 0.0011, 0.0127, 0.034, 0.5, 2, 12.345].map(money)).toEqual([
      '$0.00',
      '$0.0011',
      '$0.013',
      '$0.034',
      '$0.50',
      '$2.00',
      '$12.35'
    ]);
  });
});

describe('estimates', () => {
  it('puts a typical Haiku call around a tenth of a cent', () => {
    expect(typicalCallUsd(haiku)).toBeGreaterThan(0.0005);
    expect(typicalCallUsd(haiku)).toBeLessThan(0.002);
  });
  it('scales words with the budget and the model', () => {
    expect(budgetInWords(2, haiku)).toContain('1,800 answers');
    expect(budgetInWords(0.01, priceOf('claude-opus-5-6'))).toMatch(/^Not enough/);
  });
  it('uses what ambient life really cost once there are enough calls', () => {
    const few = { a: day(1, { 'x.ambient': { usd: 0.03, calls: 3 } }) };
    const many = { a: day(1, { 'x.ambient': { usd: 0.03, calls: 6 } }) };
    expect(ambientCallUsd(few, haiku)).toBe(typicalCallUsd(haiku));
    expect(ambientCallUsd(many, haiku)).toBeCloseTo(0.005);
    expect(hourlyUsd('busy', 0.005)).toBeGreaterThan(hourlyUsd('calm', 0.005));
  });
  it('snaps a budget to the slider', () => {
    expect(BUDGETS[nearestBudget(2)]).toBe(2);
    expect(BUDGETS[nearestBudget(1000)]).toBe(50);
  });
});

describe('history', () => {
  const now = new Date(2026, 11, 3, 15).getTime();
  const days = {
    [dayKey(now)]: day(0.5, { 'x.thread': { usd: 0.3, calls: 2 }, 'x.replies': { usd: 0.2, calls: 1 } }),
    [dayKey(now - 5 * 864e5)]: day(1, { 'mail.reply': { usd: 1, calls: 4 } })
  };
  it('fills empty days and keeps the calendar month apart', () => {
    const week = lastDays(days, 7, now);
    expect(week.map((d) => d.usd)).toEqual([0, 1, 0, 0, 0, 0, 0.5]);
    expect(monthUsd(days, now)).toBe(0.5);
  });
  it('groups tasks by what they are to the player', () => {
    expect(breakdown(Object.values(days))).toEqual([
      { label: 'Email', usd: 1, calls: 4 },
      { label: 'Replies on X', usd: 0.5, calls: 3 }
    ]);
  });
});

describe('taskLabel', () => {
  it('never shows a raw task name', () => {
    expect(taskLabel('x.ambient')).toBe('Everyday posts on X');
    expect(taskLabel('people.interview-notes')).toBe('Employees and candidates: interview notes');
    expect(taskLabel('somethingNew')).toBe('SomethingNew');
  });
});
