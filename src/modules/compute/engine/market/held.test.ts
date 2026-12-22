import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { cloud } from '..';
import { advance } from '../sim';
import { core } from '../state';
import { calm, freshWorld, rentPod } from '../testing';
import { balanceNow, grantCredit, takeCredits } from './billing';
import { listPrices } from './reservations';
import { rateOf } from './rates';
import type { HeldCapacity } from '@/contracts/compute';

vi.mock('@/mirror', () => ({
  mirror: { raw: async () => null, gpuPrices: async () => [], hazards: async () => [] }
}));

let checking = '';
beforeEach(() => {
  vi.useFakeTimers({ now: Date.UTC(2026, 9, 5, 12), toFake: ['Date'] });
  ({ checking } = freshWorld());
});

const deal = (more: Partial<HeldCapacity> = {}): HeldCapacity => ({
  provider: 'runpod',
  skuId: 'rtx-4090',
  gpuCount: 1024,
  hourlyCents: 0,
  days: 30,
  agreementId: 'agr1',
  fromName: 'Runpod',
  ...more
});

describe('GPUs held under a deal', () => {
  it('are really there: the whole number, at the agreed price, billed from now on', async () => {
    const pod = await rentPod(checking, 100_00);
    calm();
    const { gpu: list, storage } = rateOf(pod);
    expect(list).toBeGreaterThan(0);
    const held = cloud.hold(deal({ hourlyCents: 5 }));
    expect(held).toMatchObject({ gpuCount: 1024, status: 'active', fromName: 'Runpod' });
    expect(rateOf(pod).gpu).toBeCloseTo(5);
    const before = balanceNow('runpod');
    clock.advance(10 * HOUR);
    advance();
    expect(before - balanceNow('runpod')).toBeCloseTo((5 + storage) * 10, 3);
  });

  it('cost the normal price again when they are taken back', async () => {
    const pod = await rentPod(checking, 100_00);
    calm();
    const list = rateOf(pod).gpu;
    cloud.hold(deal());
    expect(rateOf(pod).gpu).toBe(0);
    expect(cloud.release('agr1')).toHaveLength(1);
    expect(rateOf(pod).gpu).toBe(list);
    expect(cloud.release('agr1')).toEqual([]);
  });

  it('end by themselves after the agreed days', async () => {
    cloud.hold(deal({ days: 3 }));
    clock.advance(3 * DAY + HOUR);
    advance();
    expect(Object.values(core.get().reservations).map(({ status }) => status)).toEqual(['ended']);
  });

  it('have a price on the list to be compared with', () => {
    const one = listPrices('runpod').find(({ skuId }) => skuId === 'rtx-4090');
    expect(one?.hourlyCents).toBeGreaterThan(10);
  });
});

it('takes back only credits that are still there', () => {
  cloud.openCredits('runpod');
  grantCredit('runpod', 50_00, 'From a partner');
  expect(takeCredits('runpod', 80_00, 'Withdrawn')).toBe(50_00);
  expect(balanceNow('runpod')).toBeCloseTo(0);
});
