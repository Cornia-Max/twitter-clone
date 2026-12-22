import { MINUTE, SECOND } from '@/kernel/clock';
import { clamp, hash, rng } from '@/kernel/rng';
import { mirror } from '@/mirror';
import { hurried } from '@/world/pace';
import { inEpoch, liveMachines, machineById, metaOf, patchMachine, setStatus } from '../machines';
import { rateChanged } from '../market/billing';
import { isCached, knownImageGb } from '../market/templates';
import { onPlan, plan, planned, simNow, unplan } from '../sim';
import { core, isOwned } from '../state';
import { dispose, epochOf } from './end';
import { bootLines, missingLines, pulledLines, pullLines, startLines, writeLog } from './logs';
import { planSpotEnd } from './trouble';
import type { CloudOffer, Machine } from '@/contracts/compute';
import type { Id, Ms } from '@/contracts/common';

declare module '../sim' {
  interface Plans {
    'pod.starting': { id: Id; epoch: number };
    'pod.running': { id: Id; epoch: number };
    'pod.pullRetry': { id: Id; epoch: number };
    'vm.running': { id: Id; epoch: number };
    'vm.end': { id: Id };
  }
}

/** Asks Docker Hub whether an unfamiliar image exists and how big it is; unknown registries get the benefit of the doubt. */
export async function inspectImage(image: string): Promise<{ gb: number; missing: boolean }> {
  const known = knownImageGb(image);
  if (known !== undefined) return { gb: known, missing: false };
  const guess = 2 + (hash(image) % 60) / 10;
  if (/^[a-z0-9-]+\.[a-z0-9.-]+\//.test(image) || image.includes('@')) return { gb: guess, missing: false };
  const colon = image.lastIndexOf(':');
  const name = colon > 0 ? image.slice(0, colon) : image;
  const tag = colon > 0 ? image.slice(colon + 1) : 'latest';
  const repo = name.includes('/') ? name : `library/${name}`;
  const answer = await Promise.race([
    mirror.raw(`https://hub.docker.com/v2/repositories/${repo}/tags/${tag}`).catch(() => null),
    new Promise<null>((resolve) => setTimeout(resolve, 4000, null))
  ]);
  if (!answer) return { gb: guess, missing: false };
  if (answer.status === 404) return { gb: 0, missing: true };
  try {
    const size = (JSON.parse(answer.body) as { full_size?: number }).full_size;
    return { gb: size ? size / 1e9 : guess, missing: false };
  } catch {
    return { gb: guess, missing: false };
  }
}

/** Whoever does not want to wait for others does not wait for machines either. */
const wait = (ms: Ms): Ms => (hurried() ? Math.max(1.5 * SECOND, ms / 4) : ms);

const BOOT_SECONDS: Record<'create' | 'start' | 'reboot', [least: number, most: number]> = {
  create: [11, 24],
  start: [6, 13],
  reboot: [5, 11]
};
/** How long a virtual machine takes until it answers. The player sits in front of it, so it is seconds, not minutes. */
export const bootTime = (kind: keyof typeof BOOT_SECONDS, seed: string): Ms =>
  wait(rng(`boot:${seed}`).float(...BOOT_SECONDS[kind]) * SECOND);

/**
 * Download and unpacking, which take about the same time, on the host's line. Large images take longer than small ones, but
 * nobody has to watch them for minutes.
 */
export function pullTime(
  image: string,
  gb: number,
  offer: Pick<CloudOffer, 'tier' | 'provider' | 'host'>,
  seed: string
): Ms {
  const r = rng(`pull:${seed}`);
  const kept = offer.provider === 'vast' ? 0.7 : offer.tier === 'community' ? 0.6 : 0.88;
  if (isCached(image) && r.chance(kept)) return wait(r.float(4, 13) * SECOND);
  const mbs = offer.host
    ? clamp((offer.host.inetDownMbps / 8) * 0.6, 8, 160)
    : offer.tier === 'community'
      ? r.float(28, 70)
      : r.float(70, 150);
  const really = ((gb * 1000) / mbs) * SECOND + r.float(3, 9) * SECOND;
  return wait(Math.min(really, 14 * SECOND + really / 9));
}

export function beginPull(id: Id, pullMs: Ms): void {
  const machine = machineById(id) as Machine;
  const meta = metaOf(id);
  if (!meta) return;
  const cached = pullMs < 15 * SECOND;
  writeLog(id, 'system', pullLines(machine.image, cached));
  if (meta.imageMissing) plan('pod.pullRetry', { id, epoch: meta.epoch }, simNow() + 6 * SECOND, `pod:${id}`);
  else plan('pod.starting', { id, epoch: meta.epoch }, simNow() + pullMs, `pod:${id}`);
  patchMachine(id, (m) => void (m.readyAt = simNow() + pullMs));
}
/** Like the real thing: it keeps trying, with growing pauses, and the pod keeps costing money. */
onPlan('pod.pullRetry', ({ id, epoch }, at) => {
  const machine = machineById(id);
  if (!machine || !inEpoch(id, epoch)) return;
  writeLog(id, 'system', missingLines(machine.image));
  const waited = at - (machine.statusSince ?? at);
  plan('pod.pullRetry', { id, epoch }, at + clamp(waited, 15 * SECOND, 30 * MINUTE), `pod:${id}`);
});

onPlan('pod.starting', ({ id, epoch }, at) => {
  const machine = machineById(id);
  if (!machine || !inEpoch(id, epoch)) return;
  if (at - (machine.statusSince ?? at) > 15 * SECOND) writeLog(id, 'system', pulledLines(machine.image));
  writeLog(id, 'system', startLines(machine.image));
  setStatus(id, 'starting', 'Starting container');
  const readyAt = at + wait(rng(`${id}:${at}`).float(3, 8) * SECOND);
  patchMachine(id, (m) => void (m.readyAt = readyAt));
  plan('pod.running', { id, epoch: epochOf(id) }, readyAt, `pod:${id}`);
});
onPlan('pod.running', ({ id, epoch }) => {
  if (!inEpoch(id, epoch)) return;
  setStatus(id, 'running');
  writeLog(id, 'container', bootLines(machineById(id) as Machine));
  planSpotEnd(id);
});

const running = new Set<(id: Id, at: Ms) => void>();
export const onVmRunning = (hook: (id: Id, at: Ms) => void): void => void running.add(hook);

/* -------------------------------------------------- virtual machines ---------------------------------------------- */

/** Nothing is billed before it runs. */
export function beginBoot(id: Id, ms: Ms): void {
  const readyAt = simNow() + ms;
  patchMachine(id, (m) => void (m.readyAt = readyAt));
  plan('vm.running', { id, epoch: epochOf(id) }, readyAt, `pod:${id}`);
}

/** Longer than any machine takes to come up. */
const TOO_LONG: Ms = 3 * MINUTE;
/**
 * No machine may hang on its way up. Its plan can be missing (the page was closed at the very moment it was rented) or far
 * away (made when this still took minutes, or before the clock was put back): then it comes up from here.
 */
export function tendBoots(): void {
  const now = simNow();
  for (const machine of liveMachines()) {
    const { id, kind, status, vm } = machine;
    if (isOwned(machine) || kind !== 'pod' || (status !== 'provisioning' && status !== 'starting')) continue;
    const due = planned(`pod:${id}`);
    if (due !== undefined && (due - now < TOO_LONG || metaOf(id)?.imageMissing)) continue;
    if (vm) beginBoot(id, bootTime('start', `${id}:${now}`));
    else beginPull(id, wait(6 * SECOND));
  }
}
onPlan('vm.running', ({ id, epoch }, at) => {
  if (!inEpoch(id, epoch)) return;
  setStatus(id, 'running', undefined, { unbilled: undefined });
  const left = metaOf(id)?.minimumLeft;
  if (left) {
    patchMachine(id, (m) => void (m.earliestTerminateAt = at + left));
    core.set((s) => void (s.meta[id].minimumLeft = undefined));
    if (metaOf(id)?.endWhenAllowed) endAt(id, at + left);
  }
  writeLog(id, 'container', bootLines(machineById(id) as Machine));
  planSpotEnd(id);
  for (const hook of running) hook(id, at);
  rateChanged();
});

export function endAt(id: Id, at: Ms): void {
  patchMachine(id, (m) => void (m.terminateAt = at));
  plan('vm.end', { id }, at, `end:${id}`);
}
onPlan('vm.end', ({ id }) => {
  if (!machineById(id) || machineById(id)?.status === 'terminated') return;
  dispose(id, 'Terminated by you, once the minimum runtime was met');
  rateChanged();
});

/** The part of the minimum runtime still owed only counts down while the machine runs; so a terminate waits with it. */
export function freezeMinimum(id: Id): void {
  const machine = machineById(id);
  if (!machine) return;
  const left = (machine.earliestTerminateAt ?? 0) - simNow();
  if (machine.terminateAt) core.set((s) => void (s.meta[id].endWhenAllowed = true));
  unplan(`end:${id}`);
  patchMachine(id, (m) => {
    m.earliestTerminateAt = undefined;
    m.terminateAt = undefined;
  });
  if (left > 0) core.set((s) => void (s.meta[id].minimumLeft = left));
}
