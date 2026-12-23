import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { DAY, HOUR } from '@/kernel/clock';
import { atHour, localDate } from '../../shared/zone';
import { CATALOGUE } from './catalogue';
import { businessPercent } from './business-price';
import { namesIt } from './pictures';
import { priceOf, stockOf } from './pricing';
import { spreadOf } from './products';
import { isChristmasSeason, saleAt } from './sales';
import { findLocally, opinionFrom, searchKey, weave } from './search';
import { deliveryOptions, planParcel, timeline } from './shipping';
import { shelves } from './state';
import { importFees, salesTax } from './tax';
import { freshShopper } from './testing';

const NOON = Date.UTC(2026, 3, 14, 17);
const small = CATALOGUE.find(({ title }) => title.includes('Anker Prime Charger'))!;

beforeEach(() => void freshShopper());

describe('the calendar', () => {
  it('keeps the wall clock across daylight saving', () => {
    const saturday = Date.UTC(2026, 2, 7, 18);
    expect(localDate(atHour(saturday, 1, 10)).hour).toBe(10);
    expect(localDate(atHour(saturday, 2, 10)).weekday).toBe(1);
  });
  it('knows the sales of the year', () => {
    expect(saleAt(Date.UTC(2026, 10, 27, 18)).name).toBe('Black Friday Week');
    expect(saleAt(Date.UTC(2026, 10, 30, 18)).name).toBe('Cyber Monday Deals');
    expect(saleAt(Date.UTC(2026, 11, 22, 18)).name).toBe('Holiday Deals');
    expect(saleAt(Date.UTC(2026, 6, 15, 18)).name).toBe('Prime Day');
    expect(isChristmasSeason(Date.UTC(2026, 11, 22, 18))).toBe(true);
    expect(isChristmasSeason(Date.UTC(2026, 11, 27, 18))).toBe(false);
  });
});

describe('prices', () => {
  it('are the same all day and never strange', () => {
    for (const product of CATALOGUE)
      for (let day = 0; day < 40; day += 3) {
        const at = NOON + day * DAY;
        const price = priceOf(product, at);
        expect(priceOf(product, at + 3 * HOUR)).toEqual(price);
        expect(price.cents).toBeGreaterThan(product.cents * 0.5);
        expect(price.cents).toBeLessThan(product.cents * 1.6);
        if (price.listCents) expect(price.listCents).toBeGreaterThan(price.cents);
      }
  });
  it('go up at the marketplace when cards are scarce, and shelves get empty', () => {
    const card = CATALOGUE.find(({ skuId, fulfilled }) => skuId === 'rtx-4090' && !fulfilled)!;
    const average = (): number =>
      Array.from({ length: 30 }, (_, i) => priceOf(card, NOON + i * DAY).cents).reduce((a, b) => a + b) / 30;
    const pieces = (): number =>
      Array.from({ length: 30 }, (_, i) => stockOf(card, NOON + i * DAY).left).reduce((a, b) => a + b);
    shelves.set((s) => void (s.scarcity.bySku['rtx-4090'] = 0));
    const [calm, full] = [average(), pieces()];
    shelves.set((s) => void (s.scarcity.bySku['rtx-4090'] = 1));
    expect(average()).toBeGreaterThan(calm * 1.05);
    expect(pieces()).toBeLessThan(full);
  });
  it('give businesses a discount for quantities', () => {
    const keyboard = CATALOGUE.find(({ brand }) => brand === 'Keychron')!;
    expect(businessPercent(keyboard, 1)).toBeLessThan(businessPercent(keyboard, 25));
  });
  it('add the sales tax of the state', () => {
    expect(salesTax(10_000, { countryCode: 'US', region: 'Texas' })).toBe(820);
    expect(salesTax(10_000, { countryCode: 'US', region: 'OR' })).toBe(0);
    expect(salesTax(10_000, { countryCode: 'DE', region: 'Berlin' })).toBe(0);
  });
  it('asks for duty and GCT on a parcel to Jamaica, and nothing on a small one', () => {
    expect(importFees([{ dept: 'Computers', cents: 100_000 }], 0, 'JM')).toBe(15_000);
    expect(importFees([{ dept: 'Tools & Home Improvement', cents: 100_000 }], 0, 'JM')).toBe(38_000);
    expect(importFees([{ dept: 'Books', cents: 2_000 }], 900, 'JM')).toBe(0);
    expect(importFees([{ dept: 'Computers', cents: 100_000 }], 0, 'US')).toBe(0);
  });
});

describe('shipping', () => {
  const facts = {
    products: [{ product: small, quantity: 1 }],
    subtotalCents: 6000,
    countryCode: 'US',
    at: NOON
  };
  it('offers members the faster way for free', () => {
    const prime = deliveryOptions({ ...facts, prime: true }).find(({ cents }) => cents === 0)!;
    const other = deliveryOptions({ ...facts, prime: false }).find(({ cents }) => cents === 0)!;
    expect(prime.promise[1]).toBeLessThan(other.promise[1]);
  });
  it('charges for small orders without Prime', () => {
    const options = deliveryOptions({ ...facts, subtotalCents: 1500, prime: false });
    expect(options.every(({ cents }) => cents > 0)).toBe(true);
  });
  it('does not deliver on Christmas', () => {
    const eve = Date.UTC(2026, 11, 24, 23);
    for (const { promise } of deliveryOptions({ ...facts, prime: true, at: eve }))
      expect(localDate(promise[0]).day).not.toBe(25);
  });
  it('plans every step in order and inside the promise', () => {
    const server = CATALOGUE.find(({ freight }) => freight)!;
    for (const product of [small, server])
      for (let i = 0; i < 40; i++) {
        const at = NOON + i * 5 * HOUR;
        for (const option of deliveryOptions({
          ...facts,
          products: [{ product, quantity: 1 }],
          prime: true,
          at
        })) {
          const parcel = planParcel({
            id: `${product.id}${i}${option.speed}`,
            lines: [0],
            at,
            option,
            address: { city: 'Austin', region: 'Texas', countryCode: 'US' },
            products: [product]
          });
          const times = parcel.events.map((event) => event.at);
          expect([...times].sort((a, b) => a - b)).toEqual(times);
          const end = times.at(-1)!;
          expect(end).toBeGreaterThanOrEqual(option.promise[0]);
          expect(end).toBeLessThanOrEqual(option.promise[1]);
          if (parcel.fate === 'lost') expect(timeline(parcel).at(-1)?.stage).toBe('shipped');
        }
      }
  });
});

describe('search', () => {
  it('finds by any word, in any order and number', () => {
    expect(findLocally('4090').length).toBeGreaterThan(2);
    expect(findLocally('graphics cards 24gb')[0].skuId).toBeTruthy();
    expect(findLocally('wireless mouse')[0].title).toContain('Mouse');
    expect(findLocally('unicorn saddle')).toHaveLength(0);
    expect(searchKey('Best USB-C Cables')).toBe(searchKey('usb c cable'));
  });
  it('mixes known and new results', () => {
    expect(weave(['a', 'b', 'c'], ['x', 'y', 'z'])).toEqual(['a', 'b', 'x', 'c', 'y', 'z']);
  });
  it('keeps numbers from the model within reason', () => {
    expect(opinionFrom([9, 4, 5, 2])).toMatchObject({ stars: 4, count: 4, votes: [5, 4, 5, 2] });
    expect(opinionFrom([]).count).toBe(0);
    expect(spreadOf([5, 5, 4, 1]).reduce((a, b) => a + b)).toBe(100);
  });
  it('shows a photo only when its title names the very same thing', () => {
    expect(namesIt('Nvidia GeForce RTX 4090 Founders Edition', 'GeForce RTX 4090')).toBe(true);
    expect(namesIt('Nvidia GeForce RTX 4080', 'GeForce RTX 4090')).toBe(false);
    expect(namesIt('A cat', 'Mac Studio')).toBe(false);
  });
});

it('has a unique id for every product', () => {
  expect(new Set(CATALOGUE.map(({ id }) => id)).size).toBe(CATALOGUE.length);
});
