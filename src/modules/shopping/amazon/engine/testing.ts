import { bus } from '@/kernel/bus';
import { clock } from '@/kernel/clock';
import { accountsState } from '@/world/accounts-state';
import { money, openAccount } from '@/world/money';
import { player } from '@/world/player';
import { addToCart, homeAddress, selectedLines } from './cart';
import { placeOrder } from './orders';
import { quote } from './quote';
import { amazon, shelves } from './state';
import type { Id } from '@/contracts/common';
import type { DeliveredOrder } from '@/contracts/system';
import type { PlaceResult } from './orders';
import type { Product } from './types';

/** Fixtures for the unit tests. */
export function freshShopper(cents = 100_000_000): { checking: Id; delivered: DeliveredOrder[] } {
  for (const slice of [amazon, shelves, money, accountsState]) slice.reset();
  player.set((s) => {
    s.me = {
      firstName: 'Test',
      lastName: 'Player',
      birthday: '1995-01-01',
      phone: '(212) 555-0100',
      carrier: 'Test',
      home: {
        city: 'Austin',
        region: 'Texas',
        country: 'United States',
        countryCode: 'US',
        lat: 30.27,
        lon: -97.74,
        timezone: 'America/Chicago'
      },
      startingCapitalCents: 0,
      createdAt: 0,
      setupComplete: true
    };
  });
  accountsState.set((s) => {
    s.accounts.acc_test = {
      id: 'acc_test',
      service: 'amazon',
      displayName: 'Test Player',
      email: 'test@example.com',
      via: 'password',
      twoFactor: false,
      createdAt: clock.now()
    };
    s.current.amazon = 'acc_test';
  });
  const checking = openAccount({
    kind: 'checking',
    institution: 'northwind',
    name: 'Checking',
    balanceCents: cents
  }).id;
  const delivered: DeliveredOrder[] = [];
  bus.on('order.delivered', (order) => void delivered.push(order));
  return { checking, delivered };
}

export function buy(product: Product, checking: Id, token = product.id, quantity = 1): PlaceResult {
  addToCart(product, { quantity });
  const address = homeAddress();
  if (!address) throw new Error('no home');
  return placeOrder({
    token,
    quote: quote(selectedLines(), address),
    address,
    source: { accountId: checking }
  });
}
