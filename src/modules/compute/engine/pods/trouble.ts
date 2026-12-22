import { DAY, HOUR, MINUTE } from '@/kernel/clock';
import { clamp, rng } from '@/kernel/rng';
import { mustSku } from '../catalog';
import { hazardRecovered, raiseHazard, strike } from '../hazards/engine';
import { inEpoch, isUp, machineById, metaOf, patchMachine, recoverNode, setStatus } from '../machines';
import { alert, mails } from '../mail';
import { rateChanged } from '../market/billing';
import { scarcity } from '../market/offers';
import { machinePath, providerOf } from '../market/providers';
import { regionById } from '../regions';
import { onPlan, plan, simNow } from '../sim';
import { core, isOwned } from '../state';
import { dispose, epochOf, halt } from './end';
import { bootLines, startLines, writeLog } from './logs';
import type { Id, Ms } from '@/contracts/common';

declare module '../sim' {
  interface Plans {
    'pod.outbid': { id: Id; epoch: number };
    'pod.hostFailure': { id: Id };
    'pod.maintenance.announce': { id: Id; round: number };
    'pod.maintenance.begin': { id: Id; hazardId: Id; round: number };
  }
}

const exponential = (seed: string, meanMs: Ms): Ms => -Math.log(1 - rng(seed).next()) * meanMs;

/** Plans the first host failure and the first maintenance window of a pod. */
export function planTrouble(id: Id): void {
  const meta = metaOf(id);
  const machine = machineById(id);
  if (!meta || !machine) return;
  const now = simNow();
  // Unreachable for (1 - reliability) of the time, in stretches of two hours on average.
  const between = (2 * HOUR) / clamp(1 - meta.reliability, 0.0006, 0.5);
  plan(
    'pod.hostFailure',
    { id },
    now + exponential(`${core.get().seed}:${id}:fail:${now}`, between),
    `fail:${id}`
  );
  if (machine.tier !== 'community') planMaintenance(id, 0);
}

function planMaintenance(id: Id, round: number): void {
  const wait = 3 * DAY + exponential(`${core.get().seed}:${id}:maint:${round}`, 110 * DAY);
  plan('pod.maintenance.announce', { id, round }, simNow() + wait, `maint:${id}`);
}

const FAILURES = [
  {
    reason: 'GPU has fallen off the bus (Xid 79)',
    detail: 'A GPU stopped responding on the PCIe bus. The host has to be power cycled.',
    weight: 3,
    hours: 1.4,
    disk: 0
  },
  {
    reason: 'Uncorrectable ECC error (Xid 48)',
    detail: 'A GPU reported a double bit error in memory. The card is being swapped.',
    weight: 2,
    hours: 4,
    disk: 0
  },
  {
    reason: 'Host unreachable',
    detail: 'The host stopped answering. An engineer is looking at it.',
    weight: 4,
    hours: 0.8,
    disk: 0
  },
  {
    reason: 'Driver crash after a firmware update (Xid 119, GSP timeout)',
    detail:
      'The GPU System Processor stopped answering after a firmware update. The update is being rolled back.',
    weight: 1.2,
    hours: 2,
    disk: 0
  },
  {
    reason: 'Network switch failure',
    detail: 'A top-of-rack switch failed and is being replaced.',
    weight: 1.2,
    hours: 1.5,
    disk: 0
  },
  {
    reason: 'NVMe drive failure',
    detail: 'The local drive holding the volumes failed.',
    weight: 0.5,
    hours: 5,
    disk: 1
  }
];

onPlan('pod.hostFailure', ({ id }, at) => {
  const machine = machineById(id);
  if (!machine || machine.status === 'terminated') return;
  const r = rng(`${core.get().seed}:${id}:failure:${at}`);
  const failure = r.weighted(FAILURES.map((item) => ({ item, weight: item.weight })));
  const durationMs = Math.max(0.2, failure.hours * Math.exp(r.gauss(0, 0.6))) * HOUR;
  // A stopped pod does not notice a short outage of its host; only the loss of its disk matters.
  if (isUp(machine.status) || failure.disk) {
    const hazard = raiseHazard({
      kind: 'hardware_failure',
      title: failure.reason,
      detail: failure.detail,
      regionId: machine.regionId,
      machineIds: [id],
      severity: failure.disk ? 'severe' : 'moderate',
      startsAt: at,
      endsAt: at + durationMs,
      source: 'simulated'
    });
    writeLog(id, 'system', [`host error: ${failure.reason}`]);
    strike(hazard.id, [id], {
      cause: 'structure',
      status: 'offline',
      delayMs: 0,
      durationMs,
      reason: failure.reason,
      damaged: !!failure.disk
    });
  }
  const meta = metaOf(id);
  const between = (2 * HOUR) / clamp(1 - (meta?.reliability ?? 0.999), 0.0006, 0.5);
  plan(
    'pod.hostFailure',
    { id },
    at + durationMs + exponential(`${core.get().seed}:${id}:fail:${at}`, between),
    `fail:${id}`
  );
});

const WORK = [
  'We are updating the GPU driver and host kernel.',
  'We are replacing a power distribution unit in the rack.',
  'We are upgrading the network switches of this row.',
  'We are updating GPU firmware to fix a stability issue.'
];
onPlan('pod.maintenance.announce', ({ id, round }, at) => {
  const machine = machineById(id);
  if (!machine || machine.status === 'terminated') return;
  const r = rng(`${core.get().seed}:${id}:window:${round}`);
  const region = regionById(machine.regionId);
  // Early morning at the site, three to seven days from now.
  const offset = Math.round((region?.lon ?? 0) / 15);
  const startsAt = (Math.floor(at / DAY) + r.int(3, 7)) * DAY + (r.pick([2, 3, 4, 5]) - offset) * HOUR;
  const endsAt = startsAt + r.pick([2, 3, 4, 6]) * HOUR;
  const note = r.pick(WORK);
  const hazard = raiseHazard({
    kind: 'maintenance',
    title: `Scheduled maintenance in ${region?.name ?? machine.regionId}`,
    detail: note,
    regionId: machine.regionId,
    machineIds: [id],
    severity: 'minor',
    startsAt,
    endsAt,
    source: 'simulated'
  });
  patchMachine(id, (m) => void (m.maintenance = { startsAt, endsAt, note }));
  const provider = providerOf(machine);
  if (provider)
    mails.maintenanceNotice(provider, machine.name, region?.name ?? machine.regionId, startsAt, endsAt, note);
  plan('pod.maintenance.begin', { id, hazardId: hazard.id, round }, startsAt, `maint:${id}`);
});
onPlan('pod.maintenance.begin', ({ id, hazardId, round }, at) => {
  const machine = machineById(id);
  if (!machine || machine.status === 'terminated') return;
  const durationMs = (machine.maintenance?.endsAt ?? at + 3 * HOUR) - at;
  strike(hazardId, [id], {
    cause: 'structure',
    status: 'offline',
    delayMs: 0,
    durationMs,
    reason: 'Scheduled maintenance',
    damaged: false
  });
  patchMachine(id, (m) => void (m.maintenance = undefined));
  planMaintenance(id, round + 1);
});

/** Spot capacity goes back to whoever pays the full price: sooner when the card is scarce. */
export function planSpotEnd(id: Id): void {
  const machine = machineById(id);
  if (!machine || machine.tier !== 'spot') return;
  const now = simNow();
  const mean = (70 - 58 * scarcity(machine.skuId, machine.regionId, now)) * HOUR;
  plan(
    'pod.outbid',
    { id, epoch: epochOf(id) },
    now + 6 * MINUTE + exponential(`${core.get().seed}:${id}:spot:${now}`, mean),
    `spot:${id}`
  );
}
onPlan('pod.outbid', ({ id, epoch }) => {
  const machine = machineById(id);
  if (!machine || !inEpoch(id, epoch)) return;
  const provider = providerOf(machine);
  const gpu = `${machine.gpuCount}x ${mustSku(machine.skuId).name}`;
  // A container goes and its volume stays; a virtual machine goes with its disk.
  if (machine.vm) dispose(id, 'Terminated: spot capacity was reclaimed');
  else {
    writeLog(id, 'container', ['Received SIGTERM']);
    halt(id, 'Interrupted: spot capacity was reclaimed');
  }
  if (provider) {
    mails.interrupted(provider, machine.name, gpu, !!machine.vm);
    alert({
      from: provider,
      title: `${machine.name} was interrupted`,
      body: `The ${gpu} spot capacity was reclaimed. ${machine.vm ? 'The instance was terminated.' : 'The volume is intact.'}`,
      path: machinePath(machine)
    });
  }
  rateChanged();
});

/** An outage is over: containers come back the way Docker brings them back, without the processes that ran in them. */
onPlan('machine.recover', ({ id, epoch }, at) => {
  const machine = machineById(id);
  const meta = metaOf(id);
  if (!machine || !meta || meta.epoch !== epoch) return;
  const downMs = at - (machine.statusSince ?? at);
  const hazardId = meta.outageHazardId;
  const wasDegraded = machine.status === 'degraded';
  const resume = meta.resume ?? 'running';
  if (isOwned(machine)) {
    if (resume === 'stopped') setStatus(id, 'stopped', 'Powered off');
    else recoverNode(id);
    if (hazardId) hazardRecovered(hazardId, machine, wasDegraded ? 0 : downMs);
    return;
  }
  setStatus(
    id,
    resume,
    resume === 'degraded' ? 'Running without a failed GPU' : resume === 'stopped' ? 'Stopped' : undefined
  );
  if (resume === 'running' && machine.kind === 'pod' && !wasDegraded) {
    if (!machine.vm) writeLog(id, 'system', startLines(machine.image));
    writeLog(id, 'container', bootLines(machine));
    planSpotEnd(id);
  }
  rateChanged();
  if (hazardId) hazardRecovered(hazardId, machine, wasDegraded ? 0 : downMs);
  const provider = providerOf(machine);
  if (provider && resume === 'running' && !wasDegraded)
    alert({
      from: provider,
      title: `${machine.name} is back online`,
      body: `The ${machine.vm ? 'machine' : 'container'} was restarted. Processes that ran before have to be started again.`,
      path: machinePath(machine),
      group: `${provider}:hazard:${hazardId ?? id}`
    });
});
