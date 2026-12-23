import { expect, it } from 'vitest';
import { impactOf } from './impact';
import type { Judgement } from './impact';

/** What becomes of a post of a big company on an ordinary day, on average. */
function typical(more: Partial<Judgement>): Record<'follows' | 'unfollows' | 'likes' | 'quotes', number> {
  const sum = { follows: 0, unfollows: 0, likes: 0, quotes: 0 };
  for (let i = 0; i < 30; i++) {
    const impact = impactOf({
      seed: `post${i}`,
      at: 0,
      luck: 1,
      judgement: { quality: 0.6, hook: 0.5, controversy: 0.3, usefulness: 0.2, spam: 0, ...more },
      standing: { followers: 2_000_000, verified: true, buzz: 0 }
    });
    for (const key of Object.keys(sum) as (keyof typeof sum)[]) sum[key] += impact[key];
  }
  return sum;
}

it('carries a joke that lands, and wins followers with it even when somebody frowns', () => {
  const plain = typical({});
  const good = typical({ funny: 0.7, sharp: 0.3, backfires: 0.1 });
  expect(good.likes).toBeGreaterThan(plain.likes * 1.5);
  expect(good.follows).toBeGreaterThan(good.unfollows);
});

it('turns a joke that backfires into quotes and lost followers', () => {
  const plain = typical({});
  const bad = typical({ funny: 0.3, sharp: 0.5, backfires: 0.8 });
  expect(bad.likes).toBeLessThan(plain.likes);
  expect(bad.unfollows).toBeGreaterThan(plain.unfollows * 2);
  expect(bad.unfollows).toBeGreaterThan(bad.follows);
  expect(bad.quotes / bad.likes).toBeGreaterThan(plain.quotes / plain.likes);
});
