import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { runDueTasks } from '@/kernel/scheduler';
import { availableCents, money } from '@/world/money';
import { CATALOGUE } from './catalogue';
import { homeAddress, selectedLines } from './cart';
import { canClaim, openCase, settle } from './claims';
import { cancelParcel, orderById, payBack, placeOrder } from './orders';
import { quote } from './quote';
import { watchTheDoor } from './door';
import { cancelReturn, returnState, startReturn } from './returns';
import { onHazard, startAmazon } from './start';
import { amazon } from './state';
import { buy, freshShopper } from './testing';
import type { DeliveredOrder } from '@/contracts/system';
import type { Id } from '@/contracts/common';
import type { StoredOrder } from './orders';

/** A Tuesday in spring, eleven in the morning in Austin: no sale, no holiday. */
const TUESDAY = Date.UTC(2026, 3, 14, 16);
const find = (text: string) => {
  const product = CATALOGUE.find(({ title }) => title.includes(text));
  if (!product) throw new Error(text);
  return product;
};
const small = find('Anker Prime Charger');
const card = find('ASUS TUF Gaming GeForce RTX 5090');

let checking: Id;
let delivered: DeliveredOrder[];
let stops: (() => void)[] = [];

const balance = (): number => availableCents(money.get().accounts[checking]);
const passTo = async (at: number): Promise<void> => {
  vi.setSystemTime(at);
  for (let i = 0; i < 12; i++) {
    runDueTasks(clock.now());
    await Promise.resolve();
    await Promise.resolve();
  }
};
const placed = (result: ReturnType<typeof buy>): StoredOrder => {
  if (!result.ok) throw new Error(result.message);
  return result.order;
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(TUESDAY);
  ({ checking, delivered } = freshShopper());
  stops = startAmazon();
});
afterEach(() => {
  for (const stop of stops) stop();
  vi.useRealTimers();
});

describe('placing an order', () => {
  it('charges once, however often the button is pressed', () => {
    const before = balance();
    const first = placed(buy(small, checking, 'visit-1'));
    const paid = before - balance();
    expect(paid).toBe(first.chargedCents);
    const address = homeAddress();
    if (!address) throw new Error();
    for (let i = 0; i < 3; i++) {
      const again = placeOrder({
        token: 'visit-1',
        quote: quote([{ productId: small.id, choice: [], quantity: 1, cents: 0, addedAt: 0 }], address),
        address,
        source: { accountId: checking }
      });
      expect(again.ok && again.order.id).toBe(first.id);
    }
    expect(before - balance()).toBe(paid);
    expect(amazon.get().orders).toHaveLength(1);
    expect(selectedLines()).toHaveLength(0);
  });

  it('leaves everything as it was when the payment is declined', () => {
    ({ checking } = freshShopper(500));
    const result = buy(small, checking);
    expect(result.ok).toBe(false);
    expect(amazon.get().orders).toHaveLength(0);
    expect(selectedLines()).toHaveLength(1);
    expect(balance()).toBe(500);
  });

  it('uses the gift card balance first and gives it back in the right order', () => {
    amazon.set((s) => void (s.giftCents = 1000));
    const address = homeAddress();
    if (!address) throw new Error();
    const order = placed(
      placeOrder({
        token: 'gift',
        quote: quote([{ productId: small.id, choice: [], quantity: 1, cents: 0, addedAt: 0 }], address),
        address,
        source: { accountId: checking },
        useGiftBalance: true
      })
    );
    expect(order.giftCents).toBe(1000);
    expect(amazon.get().giftCents).toBe(0);
    const before = balance();
    expect(payBack(order.id, 1e9, clock.now(), 'test')).toBe(order.chargedCents + 1000);
    expect(balance() - before).toBe(order.chargedCents);
    expect(amazon.get().giftCents).toBe(1000);
    expect(payBack(order.id, 100, clock.now(), 'again')).toBe(0);
  });
});

describe('delivery', () => {
  it('arrives while nobody is there, once, at the time it was planned', async () => {
    const order = placed(buy(card, checking));
    const plan = order.parcels[0].events.at(-1)?.at ?? 0;
    await passTo(TUESDAY + 30 * DAY);
    if (order.parcels[0].fate) return;
    expect(delivered).toHaveLength(1);
    expect(delivered[0].at).toBe(plan);
    expect(delivered[0].items[0]).toMatchObject({ gpuSkuId: 'rtx-5090', quantity: 1 });
    expect(orderById(order.id)?.parcels[0].deliveredAt).toBe(plan);
    await passTo(TUESDAY + 60 * DAY);
    expect(delivered).toHaveLength(1);
  });

  it('waits out a storm and is later by whole days', async () => {
    const order = placed(buy(small, checking));
    const plan = order.parcels[0].events.at(-1)?.at ?? 0;
    const storm = {
      id: 'storm',
      kind: 'winter_storm',
      title: '',
      detail: '',
      regionId: 'home',
      machineIds: [],
      severity: 'severe',
      startsAt: TUESDAY + HOUR,
      endsAt: TUESDAY + 6 * DAY,
      source: 'live'
    } as const;
    onHazard({ ...storm, machineIds: [] });
    onHazard({ ...storm, machineIds: [] });
    expect(orderById(order.id)?.parcels[0].delays).toHaveLength(1);
    await passTo(plan + HOUR);
    expect(delivered).toHaveLength(0);
    await passTo(TUESDAY + 16 * DAY);
    if (order.parcels[0].fate) return;
    expect(delivered).toHaveLength(1);
    expect(delivered[0].at).toBeGreaterThan(TUESDAY + 6 * DAY);
    expect((delivered[0].at - plan) % DAY).toBe(0);
  });

  it('is delivered for the shop and gone for the player when somebody takes it from the door', async () => {
    const order = placed(buy(card, checking));
    amazon.set((s) => void (s.orders[0].parcels[0].fate = 'stolen'));
    const seen = vi.fn();
    stops.push(bus.on('order.stolen', seen), watchTheDoor());
    await passTo(TUESDAY + 20 * DAY);
    const parcel = orderById(order.id)?.parcels[0];
    expect(parcel?.deliveredAt).toBeTruthy();
    expect(parcel?.noticedAt).toBeGreaterThan(parcel?.deliveredAt ?? Infinity);
    expect(delivered).toHaveLength(0);
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it('never delivers what was cancelled, and pays it back in full', async () => {
    const before = balance();
    const order = placed(buy(small, checking));
    expect(cancelParcel(order.id, order.parcels[0].id).ok).toBe(true);
    expect(balance()).toBe(before);
    expect(cancelParcel(order.id, order.parcels[0].id).ok).toBe(false);
    await passTo(TUESDAY + 20 * DAY);
    expect(delivered).toHaveLength(0);
    expect(balance()).toBe(before);
  });
});

describe('claims', () => {
  it('are opened once at a time, only for what was delivered, and paid once', async () => {
    const before = balance();
    const { id } = placed(buy(card, checking));
    amazon.set((s) => void (s.orders[0].parcels[0].fate = 'stolen'));
    const now = (): StoredOrder => orderById(id) as StoredOrder;
    expect(canClaim(now(), 0)).toMatch('not marked as delivered');
    await passTo(TUESDAY + 12 * DAY);
    expect(canClaim(now(), 0)).toBe(true);
    const due = openCase(id, 0, 'The step was empty.');
    expect(due).toBeGreaterThan(clock.now() + DAY);
    expect(canClaim(now(), 0)).toMatch('open already');
    amazon.set((s) => void Object.assign(s.orders[0].cases?.[0] ?? {}, { outcome: 'denied' }));
    expect(canClaim(now(), 0)).toBe(true);
    const paid = settle(id, 0, undefined, clock.now());
    expect(balance()).toBeLessThanOrEqual(before);
    expect(paid).toBeGreaterThan(0);
    expect(now().lines[0].gone).toBe(1);
    expect(settle(id, 0, undefined, clock.now())).toBe(0);
    expect(canClaim(now(), 0)).toMatch('refunded');
  });
});

describe('returns', () => {
  const sendBack = async (): Promise<StoredOrder> => {
    const order = placed(buy(card, checking));
    amazon.set((s) => void delete s.orders[0].parcels[0].fate);
    await passTo(TUESDAY + 8 * DAY);
    expect(delivered).toHaveLength(1);
    return order;
  };

  it('refunds once, after the item is back, and tells the rest of the world', async () => {
    const returned = vi.fn();
    stops.push(bus.on('order.returned', returned));
    const before = balance();
    const order = await sendBack();
    const entry = startReturn(order.id, { line: 0, quantity: 5, reason: 'No longer needed', want: 'refund' });
    expect(entry?.quantity).toBe(1);
    expect(startReturn(order.id, { line: 0, quantity: 1, reason: 'x', want: 'refund' })).toBeNull();
    expect(balance()).toBe(before - order.chargedCents);
    await passTo(TUESDAY + 40 * DAY);
    expect(balance()).toBe(before);
    expect(returned).toHaveBeenCalledTimes(1);
    expect(returned.mock.calls[0][0].items[0].gpuSkuId).toBe('rtx-5090');
    await passTo(TUESDAY + 80 * DAY);
    expect(balance()).toBe(before);
  });

  it('can be called off until the driver was there', async () => {
    const order = await sendBack();
    const entry = startReturn(order.id, { line: 0, quantity: 1, reason: 'x', want: 'refund' });
    expect(cancelReturn(order.id, entry?.id ?? '')).toBe(true);
    const before = balance();
    await passTo(TUESDAY + 20 * DAY);
    expect(balance()).toBe(before);
    expect(orderById(order.id)?.lines[0].gone).toBe(0);
  });

  it('closes after 30 days, and at the end of January for Christmas presents', async () => {
    const order = await sendBack();
    const stored = orderById(order.id) as StoredOrder;
    expect(returnState(stored, 0, TUESDAY + 29 * DAY).open).toBe(true);
    expect(returnState(stored, 0, TUESDAY + 45 * DAY).open).toBe(false);
    const christmas = { ...stored, at: Date.UTC(2026, 10, 12, 18) };
    christmas.parcels = [{ ...stored.parcels[0], deliveredAt: christmas.at + DAY }];
    expect(returnState(christmas, 0, Date.UTC(2027, 0, 30)).open).toBe(true);
    expect(returnState(christmas, 0, Date.UTC(2027, 1, 2)).open).toBe(false);
  });
});
