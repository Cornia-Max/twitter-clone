import { describe, expect, it } from 'vitest';
import { newYorkTime } from './calendar';
import {
  averagePrice,
  expiryOf,
  filledCents,
  filledShares,
  isLive,
  neededCents,
  stateWhenPlaced,
  step
} from './orders';
import type { Order, Print } from './orders';

const at = (day: number, minute: number): number => newYorkTime(2026, 12, day, minute);
const OPEN = 9 * 60 + 30;

function order(input: Partial<Order> = {}): Order {
  const placedAt = input.placedAt ?? at(22, 600);
  const type = input.type ?? 'market';
  const extended = input.extended ?? false;
  const tif = input.tif ?? 'gfd';
  return {
    id: 'o',
    symbol: 'NVDA',
    name: 'NVIDIA',
    side: 'buy',
    type,
    shares: input.cents === undefined ? 10 : undefined,
    tif,
    extended,
    state: stateWhenPlaced({ extended }, placedAt),
    placedAt,
    settledAt: placedAt,
    expiresAt: expiryOf(type, tif, extended, placedAt),
    fills: [],
    heldCents: 0,
    ...input
  };
}
const print = (when: number, price: number, more: Partial<Print> = {}): Print => ({
  at: when,
  price,
  perMinute: 100_000,
  spanMs: 60_000,
  ...more
});

describe('orders', () => {
  it('fills a market order at once, slightly above the price', () => {
    const { order: done, fill } = step(order(), print(at(22, 601), 141));
    expect(done.state).toBe('filled');
    expect(fill?.price).toBeGreaterThan(141);
    expect(fill?.price).toBeLessThan(141.05);
    expect(filledShares(done)).toBe(10);
  });

  it('waits in the queue at night and trades at the opening', () => {
    let o = order({ placedAt: at(21, 22 * 60) });
    expect(o.state).toBe('queued');
    o = step(o, print(at(22, 5 * 60), 140)).order;
    expect(o.state).toBe('queued');
    expect(o.fills).toHaveLength(0);
    o = step(o, print(at(22, OPEN), 143)).order;
    expect(o.state).toBe('filled');
    expect(averagePrice(o)).toBeGreaterThan(143);
  });

  it('keeps a limit, and gives a better price when there is one', () => {
    const limit = order({ type: 'limit', limit: 140 });
    expect(step(limit, print(at(22, 601), 141)).fill).toBeUndefined();
    expect(step(limit, print(at(22, 602), 141, { low: 139.5 })).fill?.price).toBe(140);
    expect(step(limit, print(at(22, 602), 138)).fill?.price).toBeLessThan(138.1);
    const sale = order({ side: 'sell', type: 'limit', limit: 150 });
    expect(step(sale, print(at(22, 602), 149)).fill).toBeUndefined();
    expect(step(sale, print(at(22, 603), 152)).fill?.price).toBeGreaterThan(151.9);
  });

  it('turns a stop into a market order that can slip', () => {
    const stop = order({ side: 'sell', type: 'stop', stop: 135 });
    expect(step(stop, print(at(22, 601), 136)).order.triggered).toBeUndefined();
    const { order: sold, fill } = step(stop, print(at(22, 602), 131, { low: 130 }));
    expect(sold.triggered).toBe(true);
    expect(fill?.price).toBeLessThan(131);
  });

  it('leaves a stop limit hanging when the price falls through it', () => {
    const o = order({ side: 'sell', type: 'stop_limit', stop: 135, limit: 134 });
    const fell = step(o, print(at(22, 602), 130, { high: 133 })).order;
    expect(fell.triggered).toBe(true);
    expect(fell.fills).toHaveLength(0);
    expect(step(fell, print(at(22, 603), 134.5)).order.state).toBe('filled');
  });

  it('fills a large order in pieces and never more than was asked', () => {
    let o = order({ shares: 5000 });
    let minutes = 1;
    while (isLive(o) && minutes < 100)
      o = step(o, print(at(22, 600 + minutes++), 10, { perMinute: 9000 })).order;
    expect(o.fills.length).toBe(6);
    expect(o.state).toBe('filled');
    expect(filledShares(o)).toBe(5000);
  });

  it('expires with the day and keeps what it got', () => {
    const o = step(order({ shares: 5000 }), print(at(22, 601), 10, { perMinute: 9000 })).order;
    expect(o.state).toBe('partially_filled');
    const late = step(o, print(at(22, 16 * 60 + 5), 10)).order;
    expect(late.state).toBe('expired');
    expect(filledShares(late)).toBe(900);
    expect(late.closedAt).toBe(at(22, 16 * 60));
  });

  it('spends exactly the dollars of a dollar order', () => {
    const o = step(order({ cents: 100_000 }), print(at(22, 601), 141.4371)).order;
    expect(filledCents(o)).toBe(100_000);
    expect(filledShares(o)).toBeCloseTo(7.07, 2);
  });

  it('trades early and late only when asked to', () => {
    const early = at(22, 8 * 60);
    expect(
      step(order({ type: 'limit', limit: 150, placedAt: early }), print(early + 60_000, 140)).fill
    ).toBeUndefined();
    const o = order({ type: 'limit', limit: 150, placedAt: early, extended: true });
    expect(o.state).toBe('open');
    expect(step(o, print(early + 60_000, 140)).order.state).toBe('filled');
  });

  it('sets aside five percent more for a market order', () => {
    expect(neededCents({ type: 'market', shares: 2 }, 100)).toBe(21_000);
    expect(neededCents({ type: 'limit', shares: 2, limit: 99 }, 100)).toBe(19_800);
    expect(neededCents({ type: 'market', cents: 5000 }, 100)).toBe(5000);
  });
});
