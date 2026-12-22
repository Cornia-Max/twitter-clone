import { describe, expect, it } from 'vitest';
import { DAY, HOUR } from '@/kernel/clock';
import { addWave, buzz, daily, gained, launch, newGrowth, setTail, stop, totalAt } from './growth';

const T0 = 1_780_000_000_000;

describe('growth of a repository', () => {
  it('only rises, and gives the same answer however often it is asked', () => {
    const growth = launch(newGrowth('a'), { craft: 0.8, interest: 0.7, reputation: 20 }, T0);
    let before = 0;
    for (let h = 0; h < 60 * 24; h += 7) {
      const now = totalAt(growth, 'stars', T0 + h * HOUR);
      expect(now).toBeGreaterThanOrEqual(before);
      before = now;
    }
    expect(totalAt(growth, 'stars', T0 + 60 * DAY)).toBe(
      before === 0 ? 0 : totalAt(growth, 'stars', T0 + 60 * DAY)
    );
    expect(before).toBeGreaterThan(20);
  });

  it("leaves a stranger's test upload alone", () => {
    const growth = launch(newGrowth('b'), { craft: 0.1, interest: 0.05, reputation: 1 }, T0);
    expect(totalAt(growth, 'stars', T0 + 90 * DAY)).toBe(0);
    expect(totalAt(growth, 'forks', T0 + 365 * DAY)).toBe(0);
    expect(totalAt(growth, 'views', T0 + 30 * DAY)).toBeGreaterThan(3);
  });

  it('turns attention into stars only when it is worth something', () => {
    const at = (interest: number): number =>
      totalAt(buzz(newGrowth('c'), { eyes: 50_000, interest, craft: 0.8, now: T0 }), 'stars', T0 + 14 * DAY);
    expect(at(0.05)).toBeLessThan(3);
    expect(at(0.7)).toBeGreaterThan(50);
    expect(at(0.7)).toBeLessThan(500);
  });

  it('stands still once it is private', () => {
    const live = launch(newGrowth('d'), { craft: 0.9, interest: 0.9, reputation: 50 }, T0);
    const halted = stop(live, T0 + 3 * DAY);
    expect(totalAt(halted, 'stars', T0 + 3 * DAY)).toBe(totalAt(live, 'stars', T0 + 3 * DAY));
    expect(gained(halted, 'stars', T0 + 3 * DAY, T0 + 300 * DAY)).toBeLessThanOrEqual(1);
  });

  it('keeps its total when old waves are folded, and when the pace changes', () => {
    let growth = newGrowth('e');
    for (let i = 0; i < 80; i++)
      growth = addWave(growth, 'stars', { at: T0 + i * DAY, amount: 10, tau: 0.2 * DAY });
    expect(growth.stars.waves.length).toBeLessThan(80);
    expect(totalAt(growth, 'stars', T0 + 100 * DAY)).toBeGreaterThanOrEqual(798);
    const now = T0 + 100 * DAY;
    expect(totalAt(setTail(growth, 'stars', 40, now), 'stars', now)).toBe(totalAt(growth, 'stars', now));
  });

  it('splits visitors into days that add up', () => {
    const growth = launch(newGrowth('f'), { craft: 0.8, interest: 0.8, reputation: 10 }, T0);
    const now = T0 + 9 * DAY + 5 * HOUR;
    const days = daily(growth, 'views', 14, now);
    expect(days).toHaveLength(14);
    expect(days.reduce((sum, { count }) => sum + count, 0)).toBe(totalAt(growth, 'views', now));
  });
});
