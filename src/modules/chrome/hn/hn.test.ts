import { describe, expect, it } from 'vitest';
import { DAY, HOUR } from '@/kernel/clock';
import { finalPoints, placed, pointsAt } from './state';

describe('Hacker News threads of this world', () => {
  it('mostly die on the new page, unless they matter', () => {
    const share = (appeal: number): number => {
      let up = 0;
      for (let i = 0; i < 400; i++) if (finalPoints({ id: `t${i}`, appeal }) > 5) up++;
      return up / 400;
    };
    expect(share(0.02)).toBeLessThan(0.15);
    expect(share(0.8)).toBeGreaterThan(0.85);
  });
  it('gain points steadily and never lose any', () => {
    const thread = { id: 't7', appeal: 0.9, at: 0 };
    const seen = [0, HOUR, 5 * HOUR, DAY, 9 * DAY].map((age) => pointsAt(thread, age));
    expect(seen).toEqual([...seen].sort((a, b) => a - b));
    expect(seen[0]).toBe(1);
    expect(seen.at(-1)).toBe(finalPoints(thread));
  });
  it('take the place on the front page their points earn', () => {
    const now = DAY;
    const at = now - 4 * HOUR;
    const real = [500, 200, 80, 20].map((points) => ({ points, at }));
    expect(placed(real, [{ points: 100, at }], now).map(({ points }) => points)).toEqual([
      500, 200, 100, 80, 20
    ]);
    expect(placed(real, [{ points: 3, at }], now)).toHaveLength(4);
  });
});
