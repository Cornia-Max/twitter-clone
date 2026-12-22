import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bus } from '@/kernel/bus';
import { controls, holdingOf, holdings, setHolding } from './holdings';
import type { Holding } from '@/contracts/holdings';

const shop = (change: Partial<Holding> = {}): Holding => ({
  companyId: 'co:shop',
  name: 'Shop',
  share: 1,
  costCents: 5_000_000,
  since: 0,
  control: true,
  ...change
});

beforeEach(() => holdings.reset());
afterEach(() => bus.clear());

describe('holdings', () => {
  it('tells what changed and forgets what was sold', () => {
    const changes: [number, number][] = [];
    bus.on(
      'holding.changed',
      ({ holding, previousShare }) => void changes.push([previousShare, holding.share])
    );
    setHolding(shop());
    expect(controls('co:shop')).toBe(true);
    setHolding(shop({ share: 0, control: false }));
    expect(holdingOf('co:shop')).toBeUndefined();
    expect(changes).toEqual([
      [0, 1],
      [1, 0]
    ]);
  });

  it('refuses shares above the whole', () => {
    setHolding(shop({ share: 1.4 }));
    expect(holdingOf('co:shop')?.share).toBe(1);
  });
});
