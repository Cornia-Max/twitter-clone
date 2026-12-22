import { bus } from '@/kernel/bus';
import { HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { newId, newToken } from '@/kernel/ids';
import { clamp, hash, rng } from '@/kernel/rng';
import { vfs } from '@/kernel/vfs';
import { restrictionOf } from '@/world/accounts';
import { usd } from '@/world/money';
import { sshKeys } from '../keys';
import { burnRate, balanceNow, onEmpty, rateChanged } from '../market/billing';
import { gpuCentsIfStarted, reservedFree } from '../market/coverage';
import { findOffer, refreshPrices, scarcity } from '../market/offers';
import { POLICY, providerOf } from '../market/providers';
import { rateIfRunning, storageHourlyCents } from '../market/rates';
import { imageOfOs, loginOf, refreshSpheron, stoppedUsd } from '../market/spheron';
import { volumeProblem } from '../market/vm-volumes';
import { isImageRef, knownImageGb } from '../market/templates';
import { watchRegions } from '../hazards/engine';
import {
  addMachine,
  isDown,
  isUp,
  liveMachines,
  machineById,
  metaOf,
  patchMachine,
  setStatus
} from '../machines';
import { core } from '../state';
import { simNow, sync, unplan } from '../sim';
import { bidTooLow } from './bids';
import { beginBoot, beginPull, bootTime, endAt, freezeMinimum, inspectImage, pullTime } from './boot';
import { dispose, halt, stopLines } from './end';
import { writeLog } from './logs';
import { randomName } from './names';
import { checkMaxPrice, followSpotPrice } from './spot-price';
import { applyTimers, checkTimers } from './timers';
import { planTrouble } from './trouble';
import './recover';
import { deleteVolume } from './volumes';
import type { CloudProvider, Machine, MachinePort, RentOptions } from '@/contracts/compute';
import type { Id, Ms } from '@/contracts/common';
import type { Result } from './end';

const NOT_ENOUGH_GPUS = 'There are not enough free GPUs on the host machine to start this pod.';
const NO_CAPACITY =
  'The provider has no free GPU of this type right now. Your disk is kept; try again in a few minutes.';

/* ------------------------------------------------------ renting --------------------------------------------------- */

export function parsePorts(id: Id, ports: string, ip: string): MachinePort[] {
  const labels: Record<number, string> = {
    8888: 'Jupyter Lab',
    8188: 'ComfyUI',
    8000: 'HTTP Service',
    8080: 'File Browser',
    22: 'SSH'
  };
  return ports
    .split(',')
    .map((entry) => /^\s*(\d{1,5})(?:\/(http|tcp))?\s*$/.exec(entry))
    .filter((match): match is RegExpExecArray => !!match && Number(match[1]) > 0 && Number(match[1]) < 65536)
    .map(([, port, protocol = 'http']) => ({
      port: Number(port),
      protocol: protocol as MachinePort['protocol'],
      url:
        protocol === 'tcp'
          ? `${ip}:${10000 + (hash(`${id}:${port}`) % 50000)}`
          : `https://${id}-${port}.proxy.runpod.net`,
      label: labels[Number(port)]
    }));
}

/** From the address blocks reserved for documentation, so it can never be anybody's real server. */
const publicIp = (seed: string): string =>
  `${['203.0.113', '198.51.100', '192.0.2'][hash(seed) % 3]}.${1 + (hash(`${seed}:ip`) % 253)}`;

type Rented = { ok: true; machine: Machine } | { ok: false; message: string };
const SOLD_OUT =
  'There are no longer any instances available with the requested specifications. Please refresh and try again.';

const suspended = (provider: CloudProvider): string | null => {
  const restriction = restrictionOf(provider);
  return restriction && `Your account is ${restriction.kind}: ${restriction.reason}`;
};

/** Fixed when a machine is created; keys saved later only reach machines deployed later. */
function chosenKeys(provider: CloudProvider, ids: Id[] | undefined): string[] {
  return sshKeys(provider)
    .filter((key) => !ids || ids.includes(key.id))
    .map((key) => key.publicKey);
}

export async function rent(offerId: Id, opts: RentOptions): Promise<Rented> {
  if (offerId.startsWith('spheron:')) return rentVm(offerId, opts);
  const image = opts.image.trim();
  if (!isImageRef(image)) return { ok: false, message: 'Container image is not a valid image name.' };
  await inTime(refreshPrices());
  const { gb, missing } = await inspectImage(image);

  sync();
  const offer = findOffer(offerId);
  if (!offer) return { ok: false, message: 'This offer is no longer available.' };
  const provider = offer.provider as CloudProvider;
  const blocked = suspended(provider);
  if (blocked) return { ok: false, message: blocked };
  const reserved = reservedFree(provider, offer.skuId) >= offer.gpuCount;
  if (offer.available < 1 && !reserved) return { ok: false, message: SOLD_OUT };
  const network = opts.networkVolumeId ? core.get().volumes[opts.networkVolumeId] : undefined;
  if (opts.networkVolumeId && !network) return { ok: false, message: 'The network volume does not exist.' };
  if (network && network.regionId !== offer.regionId)
    return {
      ok: false,
      message: `The network volume is in ${network.regionId}; Pods using it must run there.`
    };

  const bid = provider === 'vast' && offer.tier === 'spot' ? { minimumCents: offer.hourlyCents } : undefined;
  const lowBid = bid && opts.bidCents !== undefined && bidTooLow(opts.bidCents, bid.minimumCents);
  if (lowBid) return { ok: false, message: lowBid };
  const gpuCents = (bid && opts.bidCents) || offer.hourlyCents;

  const diskGb = network ? network.sizeGb : clamp(Math.round(opts.diskGb), 0, 20_000);
  const containerDiskGb = clamp(Math.round(opts.containerDiskGb ?? 20), 5, 20_000);
  const storage = storageHourlyCents({
    volumeGb: network ? 0 : diskGb,
    containerGb: containerDiskGb,
    running: true
  });
  const hourly = gpuCentsIfStarted(provider, { ...offer, hourlyCents: gpuCents }) + storage;
  if (provider === 'runpod' && burnRate(provider) + hourly > core.get().spendLimitCents)
    return {
      ok: false,
      message: `This Pod would exceed your spend limit of ${usd(core.get().spendLimitCents)} per hour. Contact support to raise it.`
    };
  if (balanceNow(provider) < hourly)
    return {
      ok: false,
      message: `Your balance is too low. You need at least one hour of runtime (${usd(Math.ceil(hourly))}) to deploy this Pod.`
    };

  const id = newToken('', 14).toLowerCase();
  const at = simNow();
  const ip = publicIp(offer.host?.id ?? `${offer.regionId}:${id}`);
  const ports = parsePorts(id, opts.ports ?? '8888/http,22/tcp', ip);
  const publicKeys = [
    ...new Set([...chosenKeys(provider, opts.sshKeyIds), ...(opts.env?.PUBLIC_KEY?.split('\n') ?? [])])
  ].filter((line) => line.trim());
  const machine: Machine = {
    id,
    name: opts.name.trim() || randomName(),
    kind: 'pod',
    provider,
    skuId: offer.skuId,
    gpuCount: offer.gpuCount,
    vcpus: offer.vcpus,
    ramGb: offer.ramGb,
    diskGb,
    containerDiskGb,
    networkVolumeId: network?.id,
    regionId: offer.regionId,
    volume: network?.volume ?? `pod_${id}`,
    image,
    templateId: opts.templateId,
    env: publicKeys.length ? { PUBLIC_KEY: publicKeys.join('\n'), ...opts.env } : opts.env,
    authorizedKeys: publicKeys,
    startCommand: opts.startCommand,
    status: 'provisioning',
    statusReason: 'Pulling image',
    hourlyCents: gpuCents,
    bid,
    stoppedHourlyCents:
      Math.round(
        storageHourlyCents({ volumeGb: network ? 0 : diskGb, containerGb: 0, running: false }) * 100
      ) / 100,
    createdAt: at,
    ssh: {
      user: 'root',
      host: ip,
      port: Number(ports.find((p) => p.port === 22)?.url.split(':')[1] ?? 10000 + (hash(id) % 50000))
    },
    load: [],
    tier: offer.tier,
    ports,
    offerId,
    host: offer.host?.machine
  };
  addMachine(machine, {
    epoch: 0,
    imageGb: gb,
    imageMissing: missing || undefined,
    facility: offer.host?.id ?? offer.regionId,
    reliability: offer.reliability
  });
  beginPull(id, pullTime(image, gb, offer, id));
  planTrouble(id);
  rateChanged();
  watchRegions();
  void vfs.mkdir(machine.volume, '/').catch(() => undefined);
  return { ok: true, machine: machineById(id) as Machine };
}

/** A price list that does not answer must not hold up the button: the last known one does. */
const inTime = (work: Promise<void>): Promise<void> =>
  Promise.race([work, new Promise<void>((resolve) => setTimeout(resolve, 3000))]);

/** Spheron hands out whole virtual machines: an operating system instead of an image, and a key to log in with. */
async function rentVm(offerId: Id, opts: RentOptions): Promise<Rented> {
  await inTime(refreshSpheron());
  sync();
  const offer = findOffer(offerId);
  const held = !!offer && reservedFree('spheron', offer.skuId) >= offer.gpuCount;
  if (!offer?.vm || (offer.available < 1 && !held)) return { ok: false, message: SOLD_OUT };
  const blocked = suspended('spheron');
  if (blocked) return { ok: false, message: blocked };
  const { vm } = offer;
  const keys = chosenKeys('spheron', opts.sshKeyIds);
  if (!keys.length)
    return { ok: false, message: 'Select an SSH key. Add one in Settings if you have not saved any yet.' };
  const os = opts.os ?? vm.osOptions[0];
  if (!vm.osOptions.includes(os))
    return { ok: false, message: 'This operating system is not available for this offer.' };
  if (opts.timers) {
    const timers = checkTimers(opts.timers, vm.canStop, simNow());
    if (!timers.ok) return { ok: false, message: timers.message as string };
  }
  if (vm.liveSpotPrice && opts.maxHourlyCents !== undefined) {
    const max = checkMaxPrice(opts.maxHourlyCents, offer.hourlyCents);
    if (!max.ok) return { ok: false, message: max.message as string };
  }
  const problem = opts.vmVolumeId && volumeProblem(opts.vmVolumeId, vm.operator, vm.cluster);
  if (problem) return { ok: false, message: problem };
  const storage = core.get().vmVolumes[opts.vmVolumeId ?? ''];
  const needed = (gpuCentsIfStarted('spheron', offer) * vm.minimumMinutes) / 60;
  if (balanceNow('spheron') < needed)
    return {
      ok: false,
      message: `Insufficient balance. This instance needs at least ${usd(Math.ceil(needed))} for its minimum runtime of ${vm.minimumMinutes} minutes.`
    };

  const id = newId('dep').replace(/[^a-z0-9]/gi, '');
  const at = simNow();
  addMachine(
    {
      id,
      name: opts.name.trim() || randomName().replace('_', '-').replace('_', '-'),
      kind: 'pod',
      provider: 'spheron',
      skuId: offer.skuId,
      gpuCount: offer.gpuCount,
      vcpus: offer.vcpus,
      ramGb: offer.ramGb,
      diskGb: vm.storageGb,
      regionId: offer.regionId,
      volume: storage?.volume ?? `vm_${id}`,
      networkVolumeId: storage?.id,
      image: imageOfOs(os),
      env: opts.env,
      startCommand: opts.startCommand,
      status: 'provisioning',
      statusReason: 'Deploying',
      hourlyCents: offer.hourlyCents,
      stoppedHourlyCents: Math.round(stoppedUsd(vm.storageGb) * 10_000) / 100,
      createdAt: at,
      ssh: { user: loginOf(vm.operator, os), host: publicIp(id), port: 22 },
      load: [],
      tier: offer.tier,
      ports: [],
      offerId,
      authorizedKeys: keys,
      vm: {
        operator: vm.operator,
        cluster: vm.cluster,
        os,
        canStop: vm.canStop,
        canRestart: vm.canRestart,
        minimumMinutes: vm.minimumMinutes,
        offerId: vm.offerId,
        gpuType: vm.gpuType,
        gpuName: vm.gpuName,
        interconnect: vm.interconnect,
        noStopReason: vm.noStopReason,
        liveSpotPrice: vm.liveSpotPrice || undefined,
        maxHourlyCents: vm.liveSpotPrice ? opts.maxHourlyCents : undefined
      }
    },
    {
      epoch: 0,
      imageGb: 0,
      facility: `${vm.operator}:${vm.cluster}`,
      reliability: offer.reliability,
      unbilled: true,
      minimumLeft: vm.minimumMinutes * MINUTE
    },
    'Deploying'
  );
  const machine = machineById(id) as Machine;
  if (storage) core.set((s) => void (s.vmVolumes[storage.id].lastAttachedAt = at));
  if (opts.timers) applyTimers(id, opts.timers);
  if (vm.liveSpotPrice) followSpotPrice(id, offer.hourlyCents);
  // Planned in the same breath as the machine is saved: whatever happens to the page now, it will come up.
  beginBoot(id, bootTime('create', id));
  planTrouble(id);
  rateChanged();
  watchRegions();
  void vfs.mkdir(machine.volume, '/').catch(() => undefined);
  return { ok: true, machine };
}

/* ----------------------------------------------------- lifecycle -------------------------------------------------- */

export async function start(id: Id): Promise<Result> {
  sync();
  const machine = machineById(id);
  if (!machine || machine.status === 'terminated') return { ok: false, message: 'Pod not found.' };
  if (machine.kind !== 'pod') return { ok: false, message: 'This machine cannot be started from here.' };
  if (machine.status !== 'stopped')
    return isDown(machine.status)
      ? { ok: false, message: `The host is unavailable: ${machine.statusReason ?? machine.status}.` }
      : { ok: true };
  const provider = providerOf(machine) as CloudProvider;
  const { noun } = POLICY[provider];
  if (machine.clusterId)
    return {
      ok: false,
      message: `${machine.statusReason ?? 'Switched off'}. It starts again with the cluster.`
    };
  const blocked = suspended(provider);
  if (blocked) return { ok: false, message: blocked };
  if (core.get().providers[provider].emptySince)
    return { ok: false, message: `Your account is out of credits. Add credits to start this ${noun}.` };
  if (machine.bid?.rivalCents)
    return {
      ok: false,
      message: `Somebody bids ${usd(machine.bid.rivalCents)}/hr for this machine and your bid is ${usd(Math.round(machine.hourlyCents))}/hr. Raise your bid, or wait until it is the highest again.`
    };
  const { maxHourlyCents } = machine.vm ?? {};
  if (maxHourlyCents && machine.hourlyCents > maxHourlyCents)
    return {
      ok: false,
      message: `The live spot price is ${usd(Math.ceil(machine.hourlyCents))}/hr, above your max price of ${usd(maxHourlyCents)}/hr. Raise or remove the max price, then start it.`
    };
  const minutes = machine.vm ? 30 : 60;
  const needed = (rateIfRunning(machine) * minutes) / 60;
  if (balanceNow(provider) < needed)
    return {
      ok: false,
      message: `Your balance is too low. You need at least ${minutes === 60 ? 'one hour' : `${minutes} minutes`} of runtime (${usd(Math.ceil(needed))}).`
    };
  if (provider === 'runpod' && burnRate(provider) + rateIfRunning(machine) > core.get().spendLimitCents)
    return {
      ok: false,
      message: `This would exceed your spend limit of ${usd(core.get().spendLimitCents)} per hour.`
    };
  // Whoever rented the freed GPUs keeps them for a while: the answer changes by the half hour, not by the click.
  const now = simNow();
  const idle = now - (machine.statusSince ?? now);
  const taken = scarcity(machine.skuId, machine.regionId, now) * clamp(idle / (8 * HOUR), 0.04, 0.72);
  const held = reservedFree(provider, machine.skuId) >= machine.gpuCount;
  if (!held && rng(`${id}:free:${Math.floor(now / (30 * MINUTE))}`).chance(taken))
    return { ok: false, message: machine.vm ? NO_CAPACITY : NOT_ENOUGH_GPUS };

  if (machine.vm) {
    setStatus(id, 'starting', 'Starting', { unbilled: true });
    beginBoot(id, bootTime('start', `${id}:${now}`));
    rateChanged();
    return { ok: true };
  }
  setStatus(id, 'provisioning', 'Pulling image');
  beginPull(id, rng(`${id}:${now}`).float(3, 9) * SECOND);
  rateChanged();
  return { ok: true };
}

/** Without a `reason` the player did it, which also takes back a terminate that was still waiting. */
export function stop(id: Id, reason?: string): void {
  sync();
  const machine = machineById(id);
  if (!machine || machine.kind !== 'pod' || machine.status === 'stopped' || machine.status === 'terminated')
    return;
  if (machine.vm && (!machine.vm.canStop || machine.status === 'provisioning')) return;
  if (machine.vm) {
    if (!reason) cancelTerminate(id);
    freezeMinimum(id);
  }
  if (machine.vm?.timers?.stopAfter) applyTimers(id, { stopAfterHours: null });
  if (isDown(machine.status)) {
    // The host is gone: remember that it must not come back up by itself.
    core.set((s) => void (s.meta[id].resume = 'stopped'));
    return;
  }
  halt(id, reason ?? 'Stopped by you');
  rateChanged();
}

/** `at` is missing while the machine is stopped or still deploying: the rest of the minimum starts with its next run. */
export function canTerminate(id: Id): { now: boolean; at?: Ms; minimumMinutes: number } {
  const machine = machineById(id);
  const left = metaOf(id)?.minimumLeft;
  const at = machine?.earliestTerminateAt;
  const minimumMinutes = machine?.vm?.minimumMinutes ?? 0;
  // One that never came up, or whose host is down, is let go at once.
  const waiting = machine?.status === 'provisioning' || (machine && isDown(machine.status));
  if (!machine?.vm || waiting) return { now: true, minimumMinutes };
  if (left) return { now: false, minimumMinutes };
  return at && at > simNow() ? { now: false, at, minimumMinutes } : { now: true, minimumMinutes };
}

export function terminate(id: Id): void {
  sync();
  const machine = machineById(id);
  if (!machine || machine.kind !== 'pod' || machine.status === 'terminated') return;
  const rule = canTerminate(id);
  if (!rule.now) {
    if (rule.at === undefined) core.set((s) => void (s.meta[id].endWhenAllowed = true));
    else endAt(id, rule.at);
    return;
  }
  dispose(id, 'Terminated by you');
  rateChanged();
}

/** Takes back a terminate that was waiting for the minimum runtime. */
export function cancelTerminate(id: Id): void {
  if (!machineById(id)) return;
  unplan(`end:${id}`);
  patchMachine(id, (m) => void (m.terminateAt = undefined));
  core.set((s) => void (s.meta[id].endWhenAllowed = undefined));
}

/** What a stopped virtual machine still costs per hour. */
export function quoteStop(id: Id): { hourlyCents: number; breakdown: { label: string; cents: number }[] } {
  const machine = machineById(id);
  if (!machine?.vm) return { hourlyCents: 0, breakdown: [] };
  const hourlyCents = machine.stoppedHourlyCents ?? 0;
  const address = 0.5;
  return {
    hourlyCents,
    breakdown: [
      { label: `Root disk (${machine.diskGb.toLocaleString('en-US')} GB)`, cents: hourlyCents - address },
      { label: 'Public IP (retained)', cents: address }
    ]
  };
}

/** Restarts the container in place. On Runpod the container disk starts from the image again, the volume is untouched. */
export function restart(id: Id, from: { inside?: boolean } = {}): Result {
  sync();
  const machine = machineById(id);
  if (!machine || machine.kind !== 'pod' || !isUp(machine.status))
    return { ok: false, message: 'It is not running.' };
  if (machine.vm) {
    if (!machine.vm.canRestart && !from.inside)
      return { ok: false, message: 'This provider has no restart operation.' };
    setStatus(id, 'starting', 'Restarting');
    beginBoot(id, bootTime('reboot', `${id}:${simNow()}`));
    return { ok: true };
  }
  writeLog(id, 'system', stopLines(machine));
  setStatus(id, 'provisioning', 'Restarting container');
  beginPull(id, rng(`${id}:${simNow()}`).float(2, 6) * SECOND);
  return { ok: true };
}

export function editPod(
  id: Id,
  patch: Partial<
    Pick<Machine, 'name' | 'image' | 'env' | 'startCommand' | 'diskGb' | 'containerDiskGb'> & {
      ports: string;
    }
  >
): Result {
  sync();
  const machine = machineById(id);
  if (!machine || machine.kind !== 'pod' || machine.status === 'terminated')
    return { ok: false, message: 'Pod not found.' };
  if (machine.vm && Object.keys(patch).some((key) => key !== 'name'))
    return { ok: false, message: 'Only the name of an instance can be changed after it was deployed.' };
  if (patch.diskGb !== undefined && patch.diskGb < machine.diskGb)
    return { ok: false, message: 'Volume disk can only be increased.' };
  if (patch.image !== undefined && !isImageRef(patch.image.trim()))
    return { ok: false, message: 'Container image is not a valid image name.' };
  const { ports, ...fields } = patch;
  const image = patch.image?.trim();
  patchMachine(id, (m) => {
    Object.assign(m, fields, image ? { image } : {});
    if (ports !== undefined) m.ports = parsePorts(id, ports, m.ssh.host);
  });
  if (image && image !== machine.image)
    core.set((s) => {
      s.meta[id].imageGb = knownImageGb(image) ?? 5;
      s.meta[id].imageMissing = undefined;
    });
  rateChanged();
  const needsRestart = Object.keys(patch).some((key) => key !== 'name');
  if (needsRestart && isUp(machine.status)) {
    writeLog(id, 'system', [`stop container ${id}`, 'remove container']);
    setStatus(id, 'provisioning', 'Restarting container');
    beginPull(
      id,
      image && image !== machine.image
        ? pullTime(
            image,
            metaOf(id)?.imageGb ?? 5,
            { tier: machine.tier === 'community' ? 'community' : 'secure', provider: 'runpod' },
            `${id}:${simNow()}`
          )
        : 4 * SECOND
    );
  }
  return { ok: true };
}

/* ------------------------------------------------------ empty account --------------------------------------------- */

/** Everything rented from one provider stops, as far as it can be stopped; the rest is terminated. */
export function stopAll(provider: CloudProvider, reason: string, atZero = POLICY[provider].atZero): Id[] {
  const ended: Id[] = [];
  for (const machine of liveMachines()) {
    if (providerOf(machine) !== provider) continue;
    if (atZero === 'terminate' || (machine.vm && !machine.vm.canStop)) {
      dispose(machine.id, reason);
      ended.push(machine.id);
      continue;
    }
    if (machine.status === 'stopped') continue;
    if (isDown(machine.status)) {
      core.set((s) => void (s.meta[machine.id].resume = 'stopped'));
      continue;
    }
    if (machine.vm) freezeMinimum(machine.id);
    halt(machine.id, reason);
    ended.push(machine.id);
  }
  return ended;
}

onEmpty(stopAll, (provider) => {
  const names: string[] = [];
  for (const machine of liveMachines())
    if (providerOf(machine) === provider && machine.status === 'stopped') {
      names.push(machine.name);
      dispose(machine.id, `Terminated: ${POLICY[provider].name} account without credits`);
    }
  if (provider === 'runpod')
    for (const volume of Object.values(core.get().volumes)) {
      names.push(volume.name);
      deleteVolume(volume.id);
    }
  return names;
});

/** A suspended customer keeps the disks and loses the machines. */
export const watchSuspensions = (): (() => void) =>
  bus.on('account.restricted', ({ service, restriction }) => {
    if (!restriction || !(service in POLICY)) return;
    sync();
    stopAll(service as CloudProvider, `Stopped: account ${restriction.kind}`, 'stop');
    rateChanged();
  });
