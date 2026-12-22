import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { agreements, signAgreement } from '@/world/agreements';
import { cloud, compute } from '.';
import { raiseHazard, strike } from './hazards/engine';
import { topUp } from './market/billing';
import { watchReservations } from './market/reservations';
import { advance } from './sim';
import { calm, freshWorld, rentPod } from './testing';
import { supportOf } from './support';

vi.mock('@/mirror', () => ({
  mirror: { raw: async () => null, gpuPrices: async () => [], hazards: async () => [] }
}));

let checking = '';
beforeEach(() => {
  vi.useFakeTimers({ now: Date.UTC(2026, 9, 5, 12), toFake: ['Date'] });
  ({ checking } = freshWorld());
  agreements.reset();
});
const ability = (id: string) => supportOf('runpod').abilities.find((a) => a.id === id);

describe('support desk', () => {
  it('knows what became of a machine, also after it was deleted', async () => {
    const pod = await rentPod(checking, 100_00);
    calm();
    clock.advance(HOUR);
    advance();
    expect(supportOf('runpod').facts).toContain(`Now there: Pod ${pod.id} "trainer"`);
    compute.terminate(pod.id);
    expect(supportOf('runpod').facts).toMatch(/No Pods at the moment[^]*Deleted in the last two weeks: Pod/);
    expect(supportOf('runpod').facts).toContain('terminated (Terminated by you)');
    clock.advance(20 * DAY);
    expect(supportOf('runpod').facts).not.toContain('trainer');
  });

  it('raises the limit only as far as the payment history carries', () => {
    topUp(500_00, { accountId: checking });
    expect(ability('raise_spend_limit')?.allow?.({ amount: 5000 })).toMatch(/at most/);
    expect(ability('raise_spend_limit')?.allow?.({ amount: 400 })).toBe(true);
    ability('raise_spend_limit')?.run({ amount: 400 });
    expect(cloud.spendLimitCents()).toBe(400_00);
  });

  it('credits an outage that happened, once, and never more than it was worth', async () => {
    const pod = await rentPod(checking, 100_00);
    calm();
    clock.advance(DAY);
    advance();
    expect(ability('credit_outage')).toBeUndefined();
    const hazard = raiseHazard({
      kind: 'hardware_failure',
      title: 'Host unreachable',
      detail: '',
      regionId: pod.regionId,
      machineIds: [pod.id],
      severity: 'moderate',
      startsAt: clock.now(),
      source: 'simulated'
    });
    strike(hazard.id, [pod.id], {
      cause: 'structure',
      status: 'offline',
      delayMs: 0,
      durationMs: 3 * HOUR,
      reason: 'Host unreachable',
      damaged: false
    });
    clock.advance(4 * HOUR);
    advance();
    const offer = ability('credit_outage');
    // Secure hosts were credited automatically already.
    if (pod.tier === 'secure') return expect(offer).toBeUndefined();
    expect(offer?.allow?.({ amount: 500 })).toMatch(/not covered/);
    const before = cloud.balanceCents();
    await offer?.run({ amount: 1 });
    expect(cloud.balanceCents() - before).toBeCloseTo(100, 4);
    expect(ability('credit_outage')).toBeUndefined();
  });

  it('sends a contract; once signed the reserved GPUs cost a monthly fee instead of the hourly price', async () => {
    const pod = await rentPod(checking, 5000_00);
    calm();
    const stop = watchReservations();
    const reserve = ability('offer_reservation');
    expect(reserve?.allow?.({ amount: 1, text: 'some gpu' })).toMatch(/GPU/);
    expect(reserve?.allow?.({ amount: 1, text: 'rtx-4090, 3 months' })).toBe(true);
    await reserve?.run({ amount: 1, text: 'rtx-4090, 3 months' });
    const [contract] = Object.values(agreements.get().items);
    const before = cloud.burnRateCents();
    expect(cloud.reservations()).toHaveLength(0);
    signAgreement(contract.id, 'Test Player');
    expect(cloud.reservations()).toMatchObject([{ status: 'active', skuId: 'rtx-4090', gpuCount: 1 }]);
    expect(before - cloud.burnRateCents()).toBeCloseTo(pod.hourlyCents, 6);
    const [{ monthlyCents }] = cloud.reservations();
    expect(cloud.balanceCents()).toBeCloseTo(5000_00 - monthlyCents, 0);
    clock.advance(91 * DAY);
    advance();
    expect(cloud.reservations()).toMatchObject([{ status: 'ended' }]);
    expect(agreements.get().items[contract.id].status).toBe('completed');
    stop();
  });
});
