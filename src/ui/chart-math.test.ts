import { describe, expect, it } from 'vitest';
import {
  barPath,
  downsample,
  linear,
  linePath,
  logTicks,
  nearest,
  niceDomain,
  segments,
  ticks,
  timeTicks,
  wholeRows
} from './chart-math';

describe('ticks', () => {
  it('lands on round numbers without float noise', () => {
    expect(ticks(0, 1, 5)).toEqual([0, 0.2, 0.4, 0.6, 0.8, 1]);
    expect(ticks(3, 97, 5)).toEqual([20, 40, 60, 80]);
    expect(ticks(5, 5, 5)).toEqual([5]);
  });
  it('counts whole things in whole steps', () => {
    expect(ticks(0, 1, wholeRows(5, 1, [0, 1, null]))).toEqual([0, 1]);
    expect(ticks(0, 3, wholeRows(5, 3, [3]))).toEqual([0, 1, 2, 3]);
    expect(wholeRows(5, 1, [0.4])).toBe(5);
    expect(wholeRows(5, 0, [0])).toBe(1);
  });
  it('widens domains to round numbers', () => {
    expect(niceDomain(3, 97, 5, true)).toEqual([0, 100]);
    expect(niceDomain(-12, 40, 5, true)).toEqual([-20, 40]);
    expect(niceDomain(7, 7, 5, false)[0]).toBeLessThan(7);
    expect(niceDomain(0, 0, 5, true)).toEqual([0, 1]);
    expect(niceDomain(Infinity, -Infinity, 5, true)).toEqual([0, 1]);
  });
  it('uses decades on log axes', () => {
    expect(logTicks(1, 1e6, 6)).toEqual([1, 10, 100, 1e3, 1e4, 1e5, 1e6]);
    expect(logTicks(1, 100, 6)).toEqual([1, 2, 5, 10, 20, 50, 100]);
  });
  it('puts times on the clock and the calendar', () => {
    const at = (d: number, h = 0, m = 0): number => new Date(2026, 2, d, h, m).getTime();
    const day = timeTicks(at(3, 1, 7), at(3, 22), 8);
    expect(day.ticks.map((t) => new Date(t).getHours())).toEqual([3, 6, 9, 12, 15, 18, 21]);
    expect(day.format(day.ticks[0])).toBe('3 AM');
    const week = timeTicks(at(1), at(8), 8);
    expect(week.ticks.map(week.format)[1]).toBe('Mar 2');
    const years = timeTicks(new Date(2018, 5, 1).getTime(), new Date(2026, 5, 1).getTime(), 10);
    expect(years.ticks.map(years.format)).toEqual([
      '2019',
      '2020',
      '2021',
      '2022',
      '2023',
      '2024',
      '2025',
      '2026'
    ]);
  });
});

describe('downsample', () => {
  const points = Array.from({ length: 50_000 }, (_, x) => ({ x, y: x === 31_234 ? 999 : Math.sin(x / 400) }));
  it('keeps the ends and every spike', () => {
    const out = downsample(points, 400);
    expect(out.length).toBeLessThan(1700);
    expect(out[0]).toBe(points[0]);
    expect(out.at(-1)).toBe(points.at(-1));
    expect(out).toContain(points[31_234]);
  });
  it('keeps gaps', () => {
    const holed = points.map((p) => (p.x > 20_000 && p.x < 20_500 ? { x: p.x, y: null } : p));
    expect(segments(downsample(holed, 400), Number, Number)).toHaveLength(2);
  });
  it('leaves short series alone', () => expect(downsample(points.slice(0, 50), 400)).toHaveLength(50));
});

describe('niceDomain around zero', () => {
  it('gives a small negative side half a step, not a whole one', () =>
    expect(niceDomain(-300, 9800, 4, true)).toEqual([-2500, 10_000]));
  it('still starts at zero for positive data', () => expect(niceDomain(0, 9800, 4, true)[0]).toBe(0));
});

describe('geometry', () => {
  it('finds the closest point', () => {
    const points = [0, 10, 20, 40].map((x) => ({ x }));
    expect([-5, 4, 6, 29, 31, 99].map((x) => nearest(points, x))).toEqual([0, 0, 1, 2, 3, 3]);
  });
  it('never overshoots with smooth lines', () => {
    const path = linePath(
      [
        [0, 0],
        [10, 10],
        [20, 10],
        [30, 0]
      ],
      'smooth'
    );
    const ys = [...path.matchAll(/,(-?[\d.]+)/g)].map((m) => Number(m[1]));
    expect(Math.max(...ys)).toBe(10);
    expect(Math.min(...ys)).toBe(0);
  });
  it('maps degenerate domains to the middle', () => expect(linear([5, 5], [0, 100])(5)).toBe(50));
  it('draws bars that stay in their box', () => {
    expect(barPath(0, 0, 10, 40, 'top')).toBe('M0,40v-36q0,-4 4,-4h2q4,0 4,4v36z');
    expect(barPath(0, 0, 10, 0, 'top')).toBe('M0,0h10v0h-10z');
  });
});
