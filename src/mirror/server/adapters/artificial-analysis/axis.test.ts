import { describe, expect, it } from 'vitest';
import { axisEnd, axisFor, shareOf } from './axis';

describe('axisEnd', () => {
  it.each([
    [64.82, 80],
    [91, 100],
    [0.79, 0.8],
    [32.4, 36],
    [0, 1]
  ])('ends an axis for %d at %d', (highest, end) => {
    expect(axisEnd(highest)).toBe(end);
  });
});

describe('axisFor', () => {
  it('has all numbers between its ends, which are the first and the last tick', () => {
    const { from, to, ticks } = axisFor([22, 51, 58, 65]);
    expect([from, to]).toEqual([ticks[0], ticks.at(-1)]);
    expect(from).toBeLessThanOrEqual(22);
    expect(to).toBeGreaterThanOrEqual(65);
  });

  it('puts the middle number into the middle of a logarithmic axis', () => {
    const axis = axisFor([0.5, 2, 10], { log: true });
    expect(shareOf(2, axis, { log: true })).toBeCloseTo(50);
    expect(axis.ticks).toEqual([0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it('can run backwards', () => {
    const kind = { log: true, reverse: true };
    const axis = axisFor([0.5, 2, 10], kind);
    expect(shareOf(10, axis, kind)).toBeLessThan(shareOf(0.5, axis, kind));
  });

  it('keeps given ends as long as all numbers are between them', () => {
    const ends: [number, number] = [50, 100];
    expect(axisFor([58, 81], { ends })).toEqual({ from: 50, to: 100, ticks: [50, 60, 70, 80, 90, 100] });
    expect(axisFor([38, 81], { ends }).from).toBeLessThanOrEqual(38);
  });
});
