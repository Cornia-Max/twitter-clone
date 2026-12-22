import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { bus } from '@/kernel/bus';
import { clock, DAY } from '@/kernel/clock';
import { cloud } from '..';
import { freshWorld } from '../testing';
import { balanceNow, topUp } from './billing';
import { watchChargebacks } from './chargebacks';
import { grievances } from './standing';
import type { Dispute } from '@/modules/bank/engine/types';

vi.mock('@/mirror', () => ({
  mirror: { raw: async () => null, gpuPrices: async () => [], hazards: async () => [] }
}));

let stop = (): void => undefined;
beforeEach(() => {
  const { checking } = freshWorld();
  topUp(50_00, { accountId: checking }, 'spheron');
  topUp(20_00, { accountId: checking }, 'spheron');
  stop = watchChargebacks();
});
afterEach(() => stop());

const dispute = (event: 'opened' | 'won' | 'lost', openedAt: number): void =>
  bus.emit('bank.dispute', {
    dispute: { amountCents: 50_00, openedAt } as Dispute,
    ref: 'credits:spheron',
    event
  });

it('takes the credits away when the bank gives the money back', () => {
  const openedAt = clock.now();
  dispute('opened', openedAt);
  expect(balanceNow('spheron')).toBe(70_00);
  expect(grievances('spheron').join()).toContain('disputes $50.00');
  clock.advance(8 * DAY);
  dispute('won', openedAt);
  expect(balanceNow('spheron')).toBe(20_00);
  expect(
    cloud
      .payments()
      .filter((p) => p.dispute)
      .map((p) => [p.amountCents, p.dispute?.status])
  ).toEqual([[50_00, 'reversed']]);
  expect(cloud.support('spheron').facts).toContain('$50.00 of card payments were taken back');
});

it('forgets about it when the bank decides against the customer', () => {
  const openedAt = clock.now();
  dispute('opened', openedAt);
  dispute('lost', openedAt);
  expect(balanceNow('spheron')).toBe(70_00);
  expect(grievances('spheron')).toEqual([]);
});
