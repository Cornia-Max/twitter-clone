import { describe, expect, it } from 'vitest';
import { newCalls } from './logs';
import type { UsageDay } from './spend';

const day = (calls: number, usd: number, byTask: UsageDay['byTask']): UsageDay => ({
  calls,
  usd,
  tokensIn: calls * 100,
  tokensOut: calls * 10,
  byTask
});

describe('newCalls', () => {
  it('finds the call that just finished', () => {
    const before = { d: day(2, 0.2, { a: { usd: 0.2, calls: 2 } }) };
    const after = { d: day(3, 0.5, { a: before.d.byTask.a, b: { usd: 0.3, calls: 1 } }) };
    expect(newCalls(before, after)).toEqual([{ task: 'b', usd: 0.3, tokensIn: 100, tokensOut: 10 }]);
    expect(newCalls({}, { d: day(1, 0.1, { a: { usd: 0.1, calls: 1 } }) })).toHaveLength(1);
  });
  it('ignores a restored or reset meter', () => {
    expect(newCalls({}, { d: day(40, 1, { a: { usd: 1, calls: 40 } }) })).toEqual([]);
    expect(newCalls({ d: day(3, 1, { a: { usd: 1, calls: 3 } }) }, {})).toEqual([]);
  });
});
