import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { bus } from '@/kernel/bus';
import { money } from '@/world/money';
import { cloud, compute } from '..';
import { interrupt, machineById } from '../machines';
import { advance } from '../sim';
import { core, history } from '../state';
import { calm, freshWorld, rentPod } from '../testing';
import { balanceNow, chargeCredits, grantCredit, runsOutAt } from './billing';
import { POLICY } from './providers';
import { rateOf } from './rates';
import type { Machine } from '@/contracts/compute';

vi.mock('@/mirror', () => ({
  mirror: { raw: async () => null, gpuPrices: async () => [], hazards: async () => [] }
}));

let checking = '';
beforeEach(() => {
  vi.useFakeTimers({ now: Date.UTC(2026, 9, 5, 12), toFake: ['Date'] });
  ({ checking } = freshWorld());
});

describe('per-second billing', () => {
  it('charges the same for one absence as for many short ticks', async () => {
    const pod = await rentPod(checking, 100_00);
    calm();
    const { gpu, storage } = rateOf(pod);
    for (let i = 0; i < 90; i++) {
      clock.advance(20_000);
      advance();
    }
    clock.advance(9.5 * HOUR);
    advance();
    expect(balanceNow('runpod')).toBeCloseTo(100_00 - (gpu + storage) * 10, 4);
    const usage = cloud.usage({ from: 0, to: clock.now() });
    expect(usage.reduce((sum, u) => sum + u.cents, 0)).toBeCloseTo((gpu + storage) * 10, 4);
  });

  it('bills only the volume disk of a stopped pod, at the higher idle rate', async () => {
    const pod = await rentPod(checking, 100_00, 'rtx-4090', 100);
    calm();
    clock.advance(HOUR);
    compute.stop(pod.id);
    const before = balanceNow('runpod');
    clock.advance(30 * DAY);
    advance();
    // $0.20 per GB and month
    expect(before - balanceNow('runpod')).toBeGreaterThan(19_00);
    expect(before - balanceNow('runpod')).toBeLessThan(21_00);
    compute.terminate(pod.id);
    expect(cloud.burnRateCents()).toBe(0);
    expect(cloud.runsOutAt()).toBeNull();
  });

  it('stops the pod at the exact moment the credits run out, however long the player is away', async () => {
    const pod = await rentPod(checking, 10_00);
    calm();
    const due = runsOutAt('runpod') as number;
    expect(due).toBeGreaterThan(clock.now() + HOUR);
    clock.advance(due - clock.now() + 3 * DAY);
    advance();
    const stopped = machineById(pod.id);
    expect(stopped?.status).toBe('stopped');
    expect(Math.abs((stopped?.statusSince ?? 0) - due)).toBeLessThan(5);
    // From then on only the volume disk adds up, as a small debt.
    expect(balanceNow('runpod')).toBeCloseTo(-rateOf(stopped as Machine).storage * 72, 2);
    expect((await compute.start(pod.id)).ok).toBe(false);
  });

  it('keeps volumes for the grace period, then deletes them', async () => {
    const pod = await rentPod(checking, 10_00);
    calm();
    const due = runsOutAt('runpod') as number;
    clock.advance(due - clock.now() + POLICY.runpod.grace - HOUR);
    advance();
    expect(machineById(pod.id)?.status).toBe('stopped');
    clock.advance(2 * HOUR);
    advance();
    expect(machineById(pod.id)?.status).toBe('terminated');
  });

  it('refuses pods the balance cannot carry for an hour', async () => {
    await expect(
      rentPod(checking, 10_00, 'b200-sxm').then(() => rentPod(checking, 10_00, 'b200-sxm'))
    ).resolves.toBeTruthy();
    clock.advance(5 * HOUR);
    advance();
    expect(balanceNow('runpod')).toBeLessThan(1);
    expect(cloud.topUp(5_00).ok).toBe(false);
  });
});

const emptySince = (): number | undefined => core.get().providers.runpod.emptySince;

describe('credits that were not bought', () => {
  it('end the empty state like a payment does', async () => {
    const old = await rentPod(checking, 10_00);
    calm();
    clock.advance((runsOutAt('runpod') as number) - clock.now() + HOUR);
    advance();
    expect(machineById(old.id)?.status).toBe('stopped');
    expect(emptySince()).toBeDefined();
    grantCredit('runpod', 20_00, 'Goodwill');
    expect(emptySince()).toBeUndefined();
    const started = await compute.start(old.id);
    expect(started.ok || /not enough free GPUs/.test(started.message ?? '')).toBe(true);
    clock.advance(POLICY.runpod.grace + DAY);
    advance();
    expect(balanceNow('runpod')).toBeGreaterThan(-5_00);
  });

  it('do not end it while the account is still in debt', async () => {
    await rentPod(checking, 10_00, 'rtx-4090', 2000);
    calm();
    clock.advance((runsOutAt('runpod') as number) - clock.now() + 5 * DAY);
    advance();
    grantCredit('runpod', 1_00, 'Goodwill');
    expect(emptySince()).toBeDefined();
  });
});

describe('a fixed fee', () => {
  it('that the credits do not cover is charged whole and leaves them as they were', async () => {
    const pod = await rentPod(checking, 100_00);
    calm();
    const before = balanceNow('runpod');
    expect(chargeCredits('runpod', 3_000_00).ok).toBe(true);
    expect(balanceNow('runpod')).toBeCloseTo(before, 4);
    expect(money.get().accounts[checking].balanceCents).toBe(100_000_000 - 3_100_00);
    clock.advance(HOUR);
    advance();
    expect(machineById(pod.id)?.status).toBe('running');
  });

  it('comes out of the credits when they cover it', async () => {
    await rentPod(checking, 100_00);
    calm();
    expect(chargeCredits('runpod', 40_00).ok).toBe(true);
    expect(balanceNow('runpod')).toBeCloseTo(60_00, 4);
    expect(money.get().accounts[checking].balanceCents).toBe(100_000_000 - 100_00);
  });

  it('does not end an empty spell, because nothing is left of the payment', async () => {
    await rentPod(checking, 10_00);
    calm();
    clock.advance((runsOutAt('runpod') as number) - clock.now() + DAY);
    advance();
    const since = emptySince();
    expect(chargeCredits('runpod', 500_00).ok).toBe(true);
    clock.advance(HOUR);
    advance();
    expect(emptySince()).toBe(since);
  });
});

describe('auto-pay', () => {
  it('tops up when the balance crosses the threshold during an absence', async () => {
    const pod = await rentPod(checking, 10_00);
    calm();
    cloud.setAutoPay({ enabled: true, thresholdCents: 5_00, amountCents: 25_00 });
    clock.advance(5 * DAY);
    advance();
    expect(machineById(pod.id)?.status).toBe('running');
    const auto = cloud.payments().filter((p) => p.kind === 'auto_pay');
    expect(auto.length).toBeGreaterThan(1);
    expect(auto.every((p) => p.status === 'paid')).toBe(true);
    const paid = cloud.payments().reduce((sum, p) => sum + p.amountCents, 0);
    const { gpu, storage } = rateOf(pod);
    expect(balanceNow('runpod')).toBeCloseTo(paid - (gpu + storage) * 120, 1);
    expect(money.get().accounts[checking].balanceCents).toBe(100_000_000 - paid);
  });

  it('switches itself off after a declined card and lets the pod stop', async () => {
    const pod = await rentPod(checking, 10_00);
    calm();
    cloud.setAutoPay({ enabled: true, thresholdCents: 5_00, amountCents: 25_00 });
    money.set((s) => void (s.accounts[checking].balanceCents = 100));
    clock.advance(5 * DAY);
    advance();
    expect(cloud.autoPay().enabled).toBe(false);
    expect(cloud.payments()[0]).toMatchObject({ kind: 'auto_pay', status: 'declined' });
    expect(machineById(pod.id)?.status).toBe('stopped');
  });
});

describe('lifecycle', () => {
  it('provisions, boots and reports every change once', async () => {
    const seen: string[] = [];
    const off = bus.on('machine.status', ({ machine }) => void seen.push(machine.status));
    const pod = await rentPod(checking, 50_00);
    calm();
    expect(machineById(pod.id)?.status).toBe('provisioning');
    clock.advance(20 * MINUTE);
    advance();
    off();
    expect(seen).toEqual(['provisioning', 'starting', 'running']);
    expect(compute.logs(pod.id, 'system').some((l) => l.text.includes('pytorch'))).toBe(true);
    expect(pod.ports?.find((p) => p.port === 8888)?.url).toBe(`https://${pod.id}-8888.proxy.runpod.net`);
    expect(history.get().status[pod.id].map((c) => c.status)).toEqual(seen);
  });

  it('does not bring up a pod whose image does not exist, not even by way of an outage', async () => {
    const pod = await rentPod(checking, 50_00);
    calm();
    core.set((s) => {
      s.meta[pod.id].imageMissing = true;
      s.plans = s.plans.filter((p) => p.id !== `pod:${pod.id}`);
    });
    interrupt(pod.id, { status: 'offline', reason: 'Host unreachable', until: clock.now() + HOUR });
    clock.advance(HOUR + 2 * MINUTE);
    advance();
    expect(machineById(pod.id)?.status).toBe('provisioning');
    expect(compute.logs(pod.id, 'system').some((l) => /manifest|not found/i.test(l.text))).toBe(true);
  });
});
