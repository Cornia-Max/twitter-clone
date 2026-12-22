import { bus } from '@/kernel/bus';
import { core, history, isOwned } from './state';
import { plan, simNow } from './sim';
import type { Machine, MachineStatus, OwnedNode } from '@/contracts/compute';
import type { Id, Ms } from '@/contracts/common';
import type { MachineMeta } from './state';

export const isUp = (status: MachineStatus): boolean => status === 'running' || status === 'degraded';
export const isDown = (status: MachineStatus): boolean => status === 'offline' || status === 'maintenance';

export const machineById = (id: Id): Machine | OwnedNode | undefined => core.get().machines[id];
export const metaOf = (id: Id): MachineMeta | undefined => core.get().meta[id];
export const liveMachines = (): (Machine | OwnedNode)[] =>
  Object.values(core.get().machines).filter((m) => m.status !== 'terminated');
export const ownedNodes = (siteId?: Id): OwnedNode[] =>
  liveMachines().filter((m): m is OwnedNode => isOwned(m) && (!siteId || m.datacenterId === siteId));

/** True while the plan was made for the machine's current state. */
export const inEpoch = (id: Id, epoch: number): boolean => core.get().meta[id]?.epoch === epoch;

export function addMachine(machine: Machine | OwnedNode, meta: MachineMeta, reason?: string): void {
  const at = simNow();
  core.set((s) => {
    s.machines[machine.id] = { ...machine, statusSince: at };
    s.meta[machine.id] = meta;
  });
  history.set((s) => {
    s.status[machine.id] = [{ machineId: machine.id, at, status: machine.status, reason }];
    s.load[machine.id] = [{ at, util: 0, vramGb: 0 }];
  });
  bus.emit('machine.status', { machine: core.get().machines[machine.id], previous: null, reason });
}

/** The single place where a machine changes state. Going down kills whatever ran on it. */
export function setStatus(
  id: Id,
  status: MachineStatus,
  reason?: string,
  meta: Partial<MachineMeta> = {}
): void {
  const before = core.get().machines[id];
  if (!before || before.status === 'terminated') return;
  const at = simNow();
  const previous = before.status;
  core.set((s) => {
    const machine = s.machines[id];
    machine.status = status;
    machine.statusReason = reason;
    machine.statusSince = at;
    if (!isUp(status)) machine.load = [];
    if (isUp(status) && !isUp(previous)) machine.startedAt = at;
    s.meta[id] = {
      ...s.meta[id],
      derate: undefined,
      resume: undefined,
      recoverAt: undefined,
      outageHazardId: undefined,
      ...meta,
      epoch: s.meta[id].epoch + 1
    };
  });
  history.set((s) => {
    (s.status[id] ??= []).push({ machineId: id, at, status, reason });
    if (before.load.length && !isUp(status)) (s.load[id] ??= []).push({ at, util: 0, vramGb: 0 });
  });
  bus.emit('machine.status', { machine: core.get().machines[id], previous, reason });
}

export function patchMachine(id: Id, recipe: (machine: Machine) => void): void {
  core.set((s) => {
    if (s.machines[id]) recipe(s.machines[id]);
  });
}
export const patchNode = (id: Id, recipe: (node: OwnedNode) => void): void =>
  patchMachine(id, (machine) => {
    if (isOwned(machine)) recipe(machine);
  });

declare module './sim' {
  interface Plans {
    'machine.recover': { id: Id; epoch: number };
  }
}

let settleNode: (id: Id) => void = (id) => setStatus(id, 'running');
/** The data centre code knows which defects a node still has when an outage ends. */
export const handleNodeRecovery = (handler: typeof settleNode): void => void (settleNode = handler);
export const recoverNode = (id: Id): void => settleNode(id);

/** Takes a machine down (or slows it down) and plans its return to what it was doing before. */
export function interrupt(
  id: Id,
  outage: {
    status: 'offline' | 'maintenance' | 'degraded';
    reason: string;
    until: Ms;
    hazardId?: Id;
    derate?: number;
  }
): void {
  const machine = machineById(id);
  const meta = metaOf(id);
  if (!machine || !meta || machine.status === 'terminated') return;
  // Worst case wins: an outage only grows, and a slowdown never hides one.
  if (isDown(machine.status) && (outage.status === 'degraded' || (meta.recoverAt ?? 0) >= outage.until))
    return;
  const coming = machine.status === 'starting' || machine.status === 'provisioning';
  const fallback = !isUp(machine.status) ? 'stopped' : machine.deadGpus?.length ? 'degraded' : 'running';
  const resume = meta.resume ?? (coming ? 'starting' : fallback);
  if ((coming || machine.status === 'stopped') && outage.status === 'degraded') return;
  setStatus(id, outage.status, outage.reason, {
    resume,
    recoverAt: outage.until,
    outageHazardId: outage.hazardId,
    derate: outage.derate
  });
  plan(
    'machine.recover',
    { id, epoch: core.get().meta[id].epoch },
    Math.max(outage.until, simNow()),
    `recover:${id}`
  );
}
