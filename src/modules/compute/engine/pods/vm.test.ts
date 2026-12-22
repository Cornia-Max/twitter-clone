import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clock, HOUR, MINUTE } from '@/kernel/clock';
import { notifications } from '@/world/comms';
import { cloud, compute } from '..';
import { acceptsKey, keyProblem, wholeKey } from '../keys';
import { machineById, patchMachine } from '../machines';
import { balanceNow, runsOutAt } from '../market/billing';
import { offersNow } from '../market/offers';
import { imageOfOs, readOffers } from '../market/spheron';
import { beginBoot, tendBoots } from './boot';
import { restart, stop } from './pods';
import { strike, raiseHazard } from '../hazards/engine';
import { advance, unplan } from '../sim';
import { calm, freshWorld } from '../testing';
import type { CloudOffer, Machine } from '@/contracts/compute';

vi.mock('@/mirror', () => ({
  mirror: { raw: async () => null, gpuPrices: async () => [], hazards: async () => [] }
}));

const wire = (parts: string[]): string => {
  const bytes = parts.flatMap((part) => [0, 0, 0, part.length, ...[...part].map((c) => c.charCodeAt(0))]);
  return btoa(String.fromCharCode(...bytes));
};
const KEY = `ssh-ed25519 ${wire(['ssh-ed25519', 'a'.repeat(32)])} me@phone`;
const OTHER = `ssh-ed25519 ${wire(['ssh-ed25519', 'b'.repeat(32)])}`;

let checking = '';
beforeEach(() => {
  vi.useFakeTimers({ now: Date.UTC(2026, 11, 22, 12), toFake: ['Date'] });
  ({ checking } = freshWorld());
  notifications.reset();
});

const pick = (wanted: (offer: CloudOffer) => boolean): CloudOffer => {
  const offer = offersNow({ provider: 'spheron' }).find((o) => o.available > 0 && wanted(o));
  if (!offer) throw new Error('no such offer');
  return offer;
};
async function deploy(credits: number, wanted: (offer: CloudOffer) => boolean): Promise<Machine> {
  cloud.addSshKey({ name: 'phone', publicKey: KEY }, 'spheron');
  const paid = cloud.topUp(credits, { accountId: checking }, 'spheron');
  if (!paid.ok) throw new Error(paid.message);
  const rented = await compute.rent(pick(wanted).id, { name: 'gpu-1', image: '', diskGb: 0 });
  if (!rented.ok) throw new Error(rented.message);
  calm();
  return rented.machine;
}
const wait = (ms: number): void => {
  clock.advance(ms);
  advance();
};
function outage(id: string): void {
  const hazard = raiseHazard({
    kind: 'grid_failure',
    title: 'Power failure',
    detail: 'The utility feed failed.',
    machineIds: [id],
    severity: 'severe',
    startsAt: clock.now(),
    source: 'simulated'
  });
  strike(hazard.id, [id], {
    cause: 'power',
    status: 'offline',
    delayMs: 0,
    durationMs: HOUR,
    reason: 'Utility power failure',
    damaged: false
  });
}
const dedicated = (o: CloudOffer): boolean => o.tier === 'secure' && o.hourlyCents < 200 && !!o.vm?.canStop;

describe('public keys', () => {
  it('takes complete public keys only', () => {
    expect(keyProblem(KEY)).toBeNull();
    expect(keyProblem(KEY.slice(0, 40))).toMatch(/incomplete/);
    expect(keyProblem('-----BEGIN OPENSSH PRIVATE KEY-----')).toMatch(/private key/);
    expect(keyProblem('SHA256:UzQg2z9YWyZIvAknQ7jaPZadRmkh4ZzNQZXiJZmh3cg')).toMatch(/fingerprint/);
    expect(wholeKey(`${KEY.slice(0, 30)}\n${KEY.slice(30, 60)}\r\n${KEY.slice(60)}`)).toBe(KEY);
    expect(keyProblem('hello')).toMatch(/Invalid/);
  });
});

describe('Spheron instances', () => {
  it('needs a key and enough credits for the minimum runtime', async () => {
    const { id } = pick(dedicated);
    const input = { name: '', image: '', diskGb: 0 };
    expect(await compute.rent(id, input)).toMatchObject({
      ok: false,
      message: expect.stringMatching(/SSH key/)
    });
    cloud.addSshKey({ name: 'phone', publicKey: KEY }, 'spheron');
    expect(await compute.rent(id, input)).toMatchObject({
      ok: false,
      message: expect.stringMatching(/minimum runtime/)
    });
    expect(cloud.topUp(1000, { accountId: checking }, 'spheron')).toMatchObject({
      ok: false,
      message: expect.stringMatching(/\$15/)
    });
  });

  it('costs nothing until it runs, and lets in only the key it was deployed with', async () => {
    const { id } = await deploy(50_00, dedicated);
    expect(cloud.burnRateCents('spheron')).toBe(0);
    wait(6 * MINUTE);
    const machine = machineById(id) as Machine;
    expect(machine.status).toBe('running');
    expect(cloud.burnRateCents('spheron')).toBeCloseTo(machine.hourlyCents, 6);
    expect(acceptsKey(id, KEY.replace('me@phone', 'elsewhere'))).toBe(true);
    expect(acceptsKey(id, OTHER)).toBe(false);
    cloud.addSshKey({ name: 'late', publicKey: OTHER }, 'spheron');
    expect(acceptsKey(id, OTHER)).toBe(false);
  });

  it('is up within half a minute, and says when', async () => {
    const { id } = await deploy(50_00, dedicated);
    const { readyAt = 0, status } = machineById(id) as Machine;
    expect(status).toBe('provisioning');
    expect(readyAt - clock.now()).toBeGreaterThan(5_000);
    wait(30_000);
    expect(machineById(id)).toMatchObject({ status: 'running', statusSince: readyAt });
  });

  it('comes up although its plan got lost, was made for later, or the clock was put back', async () => {
    const { id } = await deploy(50_00, dedicated);
    unplan(`pod:${id}`);
    wait(HOUR);
    expect(machineById(id)?.status).toBe('provisioning');
    tendBoots();
    wait(30_000);
    expect(machineById(id)?.status).toBe('running');

    restart(id);
    beginBoot(id, 5 * MINUTE);
    tendBoots();
    wait(30_000);
    expect(machineById(id)?.status).toBe('running');

    restart(id);
    wait(-3 * HOUR);
    tendBoots();
    wait(30_000);
    expect(machineById(id)?.status).toBe('running');
  });

  it('restarts from inside where the provider has no button for it', async () => {
    const { id } = await deploy(50_00, dedicated);
    wait(30_000);
    patchMachine(id, (m) => void (m.vm = { ...m.vm!, canRestart: false }));
    expect(restart(id)).toMatchObject({ ok: false });
    expect(restart(id, { inside: true })).toEqual({ ok: true });
    expect(machineById(id)?.status).toBe('starting');
    wait(10 * MINUTE);
    expect(machineById(id)?.status).toBe('running');
  });

  it('has the driver its image brings', async () => {
    const { id } = await deploy(50_00, dedicated);
    const boots = (os: string): string => {
      patchMachine(id, (m) => void (m.vm = { ...m.vm!, os }));
      return compute.nvidiaSmi(id);
    };
    wait(MINUTE);
    expect(boots('Ubuntu Server 22.04 LTS R570 CUDA 12.8')).toMatch(
      /Driver Version: 570\.195\.03\s+CUDA Version: 12\.8/
    );
    expect(boots('Ubuntu Server 22.04 LTS R580 CUDA 13.0 with Docker')).toMatch(
      /Driver Version: 580\.95\.05\s+CUDA Version: 13\.0/
    );
  });

  it('holds an early terminate until the minimum runtime is met; stopping does not count', async () => {
    const { id } = await deploy(50_00, dedicated);
    wait(6 * MINUTE);
    compute.stop(id);
    expect(machineById(id)?.status).toBe('stopped');
    const idle = cloud.burnRateCents('spheron');
    expect(idle).toBeGreaterThan(0);
    expect(idle).toBeLessThan(20);
    wait(3 * HOUR);
    expect(cloud.canTerminate(id).now).toBe(false);
    for (let i = 0; i < 20 && machineById(id)?.status === 'stopped'; i++) {
      await compute.start(id);
      wait(31 * MINUTE);
    }
    expect(machineById(id)?.status).toBe('running');
    expect(cloud.canTerminate(id).now).toBe(true);
    compute.terminate(id);
    expect(machineById(id)?.status).toBe('terminated');
  });

  it('ends by itself when a terminate was asked for too early', async () => {
    const { id } = await deploy(50_00, dedicated);
    wait(6 * MINUTE);
    const { at } = cloud.canTerminate(id);
    compute.terminate(id);
    expect(machineById(id)).toMatchObject({ status: 'running', terminateAt: at });
    wait(HOUR);
    expect(machineById(id)).toMatchObject({ status: 'terminated', statusSince: at });
  });

  it('lets a stop take back a terminate that still waits for the minimum runtime', async () => {
    const { id } = await deploy(50_00, dedicated);
    wait(6 * MINUTE);
    compute.terminate(id);
    wait(2 * MINUTE);
    compute.stop(id);
    expect(machineById(id)).toMatchObject({ status: 'stopped', terminateAt: undefined });
    wait(5 * HOUR);
    expect(machineById(id)?.status).toBe('stopped');
    for (let i = 0; i < 40 && machineById(id)?.status === 'stopped'; i++) {
      await compute.start(id);
      wait(31 * MINUTE);
    }
    wait(HOUR);
    expect(machineById(id)?.status).toBe('running');
  });

  it('keeps a pending terminate when something else stops it', async () => {
    const { id } = await deploy(50_00, dedicated);
    wait(6 * MINUTE);
    compute.terminate(id);
    stop(id, 'Stopped by its run-time timer');
    wait(5 * HOUR);
    for (let i = 0; i < 40 && machineById(id)?.status === 'stopped'; i++) {
      await compute.start(id);
      wait(31 * MINUTE);
    }
    wait(HOUR);
    expect(machineById(id)?.status).toBe('terminated');
  });

  it('goes on deploying after an outage, and is billed from the moment it runs', async () => {
    const { id } = await deploy(50_00, dedicated);
    wait(4_000);
    outage(id);
    wait(30 * MINUTE);
    expect(machineById(id)?.status).toBe('offline');
    wait(30 * MINUTE + 1000);
    expect(machineById(id)).toMatchObject({ status: 'provisioning', statusReason: 'Deploying' });
    expect(cloud.burnRateCents('spheron')).toBe(0);
    wait(6 * MINUTE);
    const machine = machineById(id) as Machine;
    expect(machine.status).toBe('running');
    expect(cloud.burnRateCents('spheron')).toBeCloseTo(machine.hourlyCents, 6);
    const { now, at } = cloud.canTerminate(id);
    expect(now).toBe(false);
    compute.terminate(id);
    wait((at as number) - clock.now() + 1000);
    expect(machineById(id)?.status).toBe('terminated');
  });

  it('starts again after an outage in the middle of a start', async () => {
    const { id } = await deploy(50_00, dedicated);
    wait(HOUR);
    compute.stop(id);
    for (let i = 0; i < 40 && machineById(id)?.status === 'stopped'; i++) {
      await compute.start(id);
      if (machineById(id)?.status === 'stopped') wait(31 * MINUTE);
    }
    expect(machineById(id)?.status).toBe('starting');
    outage(id);
    wait(HOUR + 1000);
    expect(machineById(id)?.status).toBe('starting');
    // How long a start takes is drawn anew each time.
    for (let i = 0; i < 30 && machineById(id)?.status === 'starting'; i++) wait(MINUTE);
    expect(machineById(id)?.status).toBe('running');
    expect(cloud.burnRateCents('spheron')).toBeCloseTo(machineById(id)?.hourlyCents ?? 0, 6);
  });

  it('warns on the way down and terminates everything at zero', async () => {
    const { id } = await deploy(15_00, dedicated);
    wait(6 * MINUTE);
    const due = runsOutAt('spheron') as number;
    wait(due - clock.now() + 5 * HOUR);
    expect(machineById(id)?.status).toBe('terminated');
    expect(Math.abs((machineById(id)?.statusSince ?? 0) - due)).toBeLessThan(5);
    expect(balanceNow('spheron')).toBeCloseTo(0, 1);
    const notes = notifications.get().items.filter((n) => n.appId === 'spheron');
    // $15 last about eight hours here: the warnings at 6 h, 3 h, 1 h, 30, 15 and 5 minutes, then the end.
    expect(notes.length).toBeGreaterThanOrEqual(6);
    expect(notes[0]).toMatchObject({ title: 'Out of credits', body: 'We terminated your instance gpu-1.' });
  });

  it('reads the public offer list and names images after the operating system', () => {
    const body = JSON.stringify({
      data: [
        {
          gpuType: 'H100_SXM5',
          offers: [
            {
              provider: 'spheron-ai',
              gpuCount: 1,
              price: 2.5,
              vcpus: 26,
              memory: 200,
              storage: 1000,
              available: true,
              clusters: ['CANADA-1'],
              os_options: ['Ubuntu 24.04 LTS (CUDA 12.8)'],
              instanceType: 'DEDICATED',
              pauseUnsupportedReason: null
            },
            { provider: 'x', gpuCount: 3, price: 1, clusters: ['nowhere'], os_options: [] }
          ]
        }
      ]
    });
    expect(readOffers(body)).toMatchObject([{ skuId: 'h100-sxm', regionId: 'montreal', usd: 2.5 }]);
    expect(readOffers('<html>')).toEqual([]);
    expect(imageOfOs('Ubuntu 24.04 LTS (CUDA 12.8)')).toBe('ubuntu-24.04-cuda-12.8');
  });
});
