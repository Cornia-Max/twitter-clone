import { describe, expect, it } from 'vitest';
import { choiceOf, draft, looksPerGpu, maxCents, pick, switchTo, timersOf } from './draft';
import type { GpuGroup, VmOffer } from '../../engine/catalog';

const offer = (id: string, hourlyCents: number, gpuCount: number, operator: string, spot = false): VmOffer =>
  ({
    id,
    hourlyCents,
    gpuCount,
    tier: spot ? 'spot' : 'secure',
    vm: {
      operator,
      cluster: `${operator}-1`,
      gpuType: 'H100_SXM5',
      gpuName: 'H100 SXM5',
      osOptions: ['Ubuntu 22.04', 'Ubuntu 24.04'],
      liveSpotPrice: spot
    }
  }) as unknown as VmOffer;

const one = offer('one', 200, 1, 'a');
const eight = offer('eight', 1600, 8, 'a');
const other = offer('other', 250, 1, 'b');
const spot = offer('spot', 120, 1, 'b', true);
const group = { offers: [one, eight, other, spot] } as unknown as GpuGroup;

describe('the deployment form', () => {
  it('keeps the other answers when one changes, as far as they exist', () => {
    expect(switchTo(group, choiceOf(one), { gpuCount: 8 })?.id).toBe('eight');
    expect(switchTo(group, choiceOf(eight), { operator: 'b' })?.id).toBe('other');
    expect(switchTo(group, choiceOf(eight), { spot: true })?.id).toBe('spot');
  });

  it('forgets the volume and the price limit of another machine, not the operating system', () => {
    pick(spot);
    draft.set((s) => ({ ...s, os: 'Ubuntu 24.04', volumeId: 'vol_1', max: 'plus10' }));
    pick(one);
    expect(draft.get()).toMatchObject({ offerId: 'one', os: 'Ubuntu 24.04', volumeId: null, max: 'none' });
  });

  it('reads the price limit for the whole machine', () => {
    const d = { ...draft.get(), max: 'custom' as const };
    expect(maxCents({ ...d, maxCustom: '1.50' }, spot)).toBe(150);
    expect(maxCents({ ...d, maxCustom: 'cheap' }, spot)).toBeNull();
    expect(maxCents({ ...d, max: 'plus25' }, spot)).toBe(150);
    expect(maxCents({ ...d, maxCustom: '1.50' }, one)).toBeUndefined();
    expect(looksPerGpu(200, eight)).toBe(true);
    expect(looksPerGpu(1600, eight)).toBe(false);
  });

  it('sends no timers when none is set', () => {
    expect(timersOf(draft.get())).toBeUndefined();
    expect(timersOf({ ...draft.get(), stopAfter: '6' })?.stopAfterHours).toBe(6);
  });
});
