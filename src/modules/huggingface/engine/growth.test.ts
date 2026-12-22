import { describe, expect, it } from 'vitest';
import { DAY, HOUR } from '@/kernel/clock';
import {
  addWave,
  audience,
  buzz,
  dailySeries,
  lastMonth,
  launch,
  newGrowth,
  setTail,
  stop,
  totalAt,
  trendingAt
} from './growth';

const T0 = 1_780_000_000_000;
const plain = { card: 0.4, interest: 0.35, reputation: 1, hasFiles: true, type: 'model' as const };

describe('growth', () => {
  it('starts at zero and never falls', () => {
    const growth = launch(newGrowth('a/b'), plain, T0);
    let previous = 0;
    for (let t = T0 - DAY; t < T0 + 60 * DAY; t += 7 * HOUR) {
      const now = totalAt(growth, 'downloads', t);
      expect(now).toBeGreaterThanOrEqual(previous);
      if (t <= T0) expect(now).toBe(0);
      previous = now;
    }
  });

  it('gives a stranger a handful', () => {
    const growth = launch(newGrowth('stranger/first-lora'), plain, T0);
    expect(lastMonth(growth, T0 + 30 * DAY)).toBeGreaterThan(8);
    expect(lastMonth(growth, T0 + 30 * DAY)).toBeLessThan(90);
    expect(totalAt(growth, 'likes', T0 + 30 * DAY)).toBeLessThanOrEqual(1);
  });

  it('grows with quality, reputation and a readable card, and shrinks with size', () => {
    const likes = (patch: Partial<typeof plain & { billions: number }>): number =>
      audience({ ...plain, ...patch }).likes.launch;
    const visits = (patch: Partial<typeof plain & { billions: number }>): number =>
      audience({ ...plain, ...patch }).downloads.launch;
    expect(likes({ interest: 0.9 })).toBeGreaterThan(likes({}));
    expect(likes({ card: 1 })).toBeGreaterThan(likes({ card: 0 }));
    expect(likes({ reputation: 50 })).toBeGreaterThan(20 * likes({}));
    expect(visits({ billions: 400 })).toBeLessThan(visits({ billions: 1 }));
    expect(visits({ hasFiles: false })).toBe(0);
  });

  it('keeps what was counted when the rate changes', () => {
    const before = setTail(newGrowth('s'), 'downloads', 100, T0);
    const now = T0 + 10 * DAY;
    const after = setTail(before, 'downloads', 1, now);
    expect(totalAt(after, 'downloads', now)).toBe(totalAt(before, 'downloads', now));
    expect(totalAt(after, 'downloads', now + 10 * DAY)).toBeLessThan(totalAt(after, 'downloads', now) + 60);
  });

  it('stands still once nobody can reach it', () => {
    const running = launch(newGrowth('s'), { ...plain, reputation: 40, interest: 1 }, T0);
    const halted = stop(running, T0 + 2 * DAY);
    const then = totalAt(halted, 'downloads', T0 + 3 * DAY);
    expect(totalAt(halted, 'downloads', T0 + 90 * DAY)).toBe(then);
    expect(then).toBeLessThan(totalAt(running, 'downloads', T0 + 90 * DAY));
  });

  it('sums its days to the month and trends on recent likes only', () => {
    const now = T0 + 40 * DAY;
    const growth = addWave(launch(newGrowth('s'), { ...plain, reputation: 9 }, T0), 'likes', {
      at: now - 3 * DAY,
      amount: 500,
      tau: HOUR
    });
    expect(dailySeries(growth, 'downloads', 30, now).reduce((a, b) => a + b, 0)).toBe(lastMonth(growth, now));
    expect(trendingAt(growth, now)).toBeGreaterThanOrEqual(499);
    expect(trendingAt(growth, now + 30 * DAY)).toBeLessThan(20);
  });

  it('never forgets a like, however many waves there were', () => {
    let growth = newGrowth('s');
    for (let i = 0; i < 200; i++)
      growth = addWave(growth, 'likes', { at: T0 + i * DAY, amount: 1.0001, tau: 1 });
    expect(totalAt(growth, 'likes', T0 + 201 * DAY)).toBe(200);
    expect(growth.likes.waves.length).toBeLessThan(80);
  });

  it('turns eyes into visits in proportion to how good it is', () => {
    const seen = (interest: number): number =>
      totalAt(buzz(newGrowth('s'), { eyes: 100_000, interest, now: T0 }), 'downloads', T0 + 20 * DAY);
    expect(seen(0.1)).toBeLessThan(300);
    expect(seen(0.9)).toBeGreaterThan(1000);
  });
});
