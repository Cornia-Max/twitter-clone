import { describe, expect, it } from 'vitest';
import { matches } from './alerts';
import { summarize } from './billing';
import type { Alert } from './alerts';
import type { UsageRecord } from '@/contracts/compute';
import type { VmOffer } from './catalog';

const offer = {
  available: 2,
  gpuCount: 1,
  tier: 'spot',
  hourlyCents: 149.6,
  vm: { gpuType: 'H100_SXM5', cluster: 'OSL1' }
} as unknown as VmOffer;
const alert = (extra: Partial<Alert> = {}): Alert => ({
  id: 'a',
  gpuType: 'H100_SXM5',
  gpuName: 'H100 SXM5',
  status: 'pending',
  createdAt: 0,
  ...extra
});

describe('alerts', () => {
  it('wait for stock', () => {
    expect(matches(alert(), offer)).toBe(true);
    expect(matches(alert(), { ...offer, available: 0 })).toBe(false);
  });
  it('compare the price as it is shown', () => {
    expect(matches(alert({ targetCents: 150 }), offer)).toBe(true);
    expect(matches(alert({ targetCents: 149 }), offer)).toBe(false);
  });
  it('keep to the type, size and region that were asked for', () => {
    expect(matches(alert({ spot: false }), offer)).toBe(false);
    expect(matches(alert({ gpuCount: 8 }), offer)).toBe(false);
    expect(matches(alert({ cluster: 'MON1' }), offer)).toBe(false);
  });
});

describe('usage', () => {
  it('leaves out what other clouds billed', () => {
    const row = (resourceId: string, kind: string, cents: number): UsageRecord =>
      ({ resourceId, kind, cents, seconds: 60 }) as UsageRecord;
    const sum = summarize(
      [row('mine', 'gpu', 10), row('mine', 'disk', 2), row('vol_1', 'storage', 3), row('runpod', 'gpu', 99)],
      (id) => id === 'mine',
      (id) => id.startsWith('vol_')
    );
    expect(sum).toMatchObject({ gpuCents: 12, volumeCents: 3, billed: 1 });
    expect(sum.byInstance.get('mine')).toEqual({ cents: 12, ms: 60_000 });
  });
});
