import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { notifications } from '@/world/comms';
import { cloud, compute } from '..';
import { machineById } from '../machines';
import { balanceNow } from '../market/billing';
import { offersNow } from '../market/offers';
import { liveSpotCents } from '../market/spheron';
import { advance } from '../sim';
import { calm, freshWorld } from '../testing';
import type { CloudOffer, Machine, RentOptions } from '@/contracts/compute';

vi.mock('@/mirror', () => ({
  mirror: { raw: async () => null, gpuPrices: async () => [], hazards: async () => [] }
}));

const wire = (parts: string[]): string =>
  btoa(
    String.fromCharCode(...parts.flatMap((p) => [0, 0, 0, p.length, ...[...p].map((c) => c.charCodeAt(0))]))
  );
const KEY = `ssh-ed25519 ${wire(['ssh-ed25519', 'a'.repeat(32)])} me@phone`;

let checking = '';
beforeEach(() => {
  vi.useFakeTimers({ now: Date.UTC(2026, 11, 22, 12), toFake: ['Date'] });
  ({ checking } = freshWorld());
  notifications.reset();
  cloud.addSshKey({ name: 'phone', publicKey: KEY }, 'spheron');
});

const at = (operator: string, spot = false, cluster?: string) =>
  offersNow({ provider: 'spheron' }).find(
    (o) =>
      o.available > 0 &&
      o.vm?.operator === operator &&
      (o.tier === 'spot') === spot &&
      (!cluster || o.vm.cluster === cluster) &&
      o.hourlyCents < 1500
  ) as CloudOffer;
async function deploy(offer: CloudOffer, options: Partial<RentOptions> = {}): Promise<Machine> {
  cloud.topUp(200_00, { accountId: checking }, 'spheron');
  const rented = await compute.rent(offer.id, { name: 'gpu-1', image: '', diskGb: 0, ...options });
  if (!rented.ok) throw new Error(rented.message);
  calm();
  return rented.machine;
}
const wait = (ms: number): void => {
  clock.advance(ms);
  advance();
};
const state = (id: string): Machine => machineById(id) as Machine;

describe('timers', () => {
  it('stops an instance after its hours of running, once', async () => {
    const { id } = await deploy(at('spheron-ai'), { timers: { stopAfterHours: 2 } });
    expect(state(id).vm?.timers?.stopAfter?.fireAt).toBeUndefined();
    wait(6 * MINUTE);
    const { startedAt } = state(id);
    wait(3 * HOUR);
    expect(state(id)).toMatchObject({ status: 'stopped', statusSince: (startedAt as number) + 2 * HOUR });
    expect(state(id).vm?.timers?.stopAfter).toBeUndefined();
    expect(notifications.get().items.filter((n) => /will stop in 10 minutes/.test(n.title))).toHaveLength(1);
  });

  it('terminates at a set time, but never before the minimum runtime', async () => {
    const offer = at('spheron-ai');
    const { id } = await deploy(offer, { timers: { terminateAt: clock.now() + 16 * MINUTE } });
    wait(17 * MINUTE);
    expect(state(id).status).toBe('running');
    const allowed = state(id).earliestTerminateAt;
    wait(HOUR);
    expect(state(id)).toMatchObject({ status: 'terminated', statusSince: allowed });
  });

  it('needs permission to terminate a machine that cannot be stopped', async () => {
    const { id } = await deploy(at('data-crunch'));
    wait(6 * MINUTE);
    expect(cloud.setTimers(id, { stopAfterHours: 1 })).toMatchObject({
      ok: false,
      field: 'terminateIfCannotStop'
    });
    expect(cloud.setTimers(id, { stopAfterHours: 1, terminateIfCannotStop: true }).ok).toBe(true);
    wait(2 * HOUR);
    expect(state(id)).toMatchObject({
      status: 'terminated',
      statusReason: 'Terminated by its run-time timer'
    });
    expect(cloud.setTimers(id, { terminateAt: clock.now() + HOUR }).ok).toBe(false);
  });
});

describe('max price', () => {
  it('stops a live spot instance when the market goes above it, and holds it there', async () => {
    const offer = at('spheron-es', true);
    const { id } = await deploy(offer, { maxHourlyCents: offer.hourlyCents });
    let stoppedAt: number | undefined;
    for (let i = 0; i < 400 && !stoppedAt; i++) {
      wait(15 * MINUTE);
      const machine = state(id);
      if (machine.status === 'terminated') break;
      if (machine.status === 'stopped') stoppedAt = machine.statusSince;
      else expect(machine.hourlyCents).toBeLessThanOrEqual(offer.hourlyCents);
    }
    if (state(id).status === 'terminated') return;
    expect(state(id).statusReason).toMatch(/max price/);
    expect(liveSpotCents(offer.id, offer.hourlyCents, stoppedAt as number)).toBeGreaterThan(
      offer.hourlyCents
    );
    expect((await compute.start(id)).message).toMatch(/above your max price/);
    expect(cloud.setMaxPrice(id, null).ok).toBe(true);
  });

  it('exists for live prices only', async () => {
    const { id } = await deploy(at('spheron-ai'));
    expect(cloud.setMaxPrice(id, 900).ok).toBe(false);
  });
});

describe('volumes', () => {
  const input = { name: 'datasets', sizeGb: 500, operator: 'data-crunch', cluster: 'Finland 3' };

  it('is billed while it exists and survives the instance', async () => {
    expect(cloud.createVmVolume(input)).toMatchObject({
      ok: false,
      message: expect.stringMatching(/credits/)
    });
    const machine = await deploy(at('data-crunch', false, 'Finland 3'));
    expect(machine.networkVolumeId).toBeUndefined();
    const made = cloud.createVmVolume(input);
    if (!made.ok) throw new Error(made.message);
    const with_ = await deploy(at('data-crunch', false, 'Finland 3'), { vmVolumeId: made.volume.id });
    expect(with_.volume).toBe(made.volume.volume);
    expect(cloud.removeVmVolume(made.volume.id).ok).toBe(false);
    wait(HOUR);
    compute.terminate(with_.id);
    compute.terminate(machine.id);
    expect(cloud.burnRateCents('spheron')).toBeCloseTo(9.8, 6);
    expect(cloud.volumes()).toEqual([]);
    expect(
      cloud.usage({ from: 0, to: Infinity }).filter((u) => u.resourceId.startsWith('vol_'))
    ).toHaveLength(2);
    expect(cloud.removeVmVolume(made.volume.id).ok).toBe(true);
    expect(cloud.burnRateCents('spheron')).toBe(0);
  });

  it('refuses another region', async () => {
    cloud.topUp(200_00, { accountId: checking }, 'spheron');
    const made = cloud.createVmVolume(input);
    if (!made.ok) throw new Error(made.message);
    await expect(deploy(at('spheron-ai'), { vmVolumeId: made.volume.id })).rejects.toThrow(/same region/);
  });

  it('is kept for a day at zero, below zero, then deleted', async () => {
    cloud.topUp(15_00, { accountId: checking }, 'spheron');
    const made = cloud.createVmVolume({ ...input, sizeGb: 10_000 });
    expect(made.ok).toBe(true);
    wait(7.7 * HOUR);
    expect(cloud.vmVolumes()).toHaveLength(1);
    wait(20 * HOUR);
    expect(balanceNow('spheron')).toBeLessThan(-1000);
    expect(cloud.vmVolumes()).toHaveLength(1);
    wait(DAY);
    expect(cloud.vmVolumes()).toHaveLength(0);
  });
});

it('takes back a terminate that waits for the minimum runtime', async () => {
  const { id } = await deploy(at('spheron-ai'));
  wait(6 * MINUTE);
  compute.terminate(id);
  expect(state(id).terminateAt).toBeDefined();
  cloud.cancelTerminate(id);
  wait(HOUR);
  expect(state(id).status).toBe('running');
});
