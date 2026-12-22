import { bus } from '@/kernel/bus';
import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { tryService } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import { balance, refusal, settle } from './limits';
import { accelerator, limitsOf } from './plans';
import { SAMPLE_DATA } from './sample-data';
import { colab } from './store';
import type { Machine } from '@/contracts/compute';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Lease, Refusal } from './limits';
import type { AcceleratorId } from './plans';
import type { Loss, Runtime } from './store';

export interface RuntimeType {
  accelerator: AcceleratorId;
  highRam: boolean;
}

/** What "Change runtime type" writes into the notebook, in the words of the real one. */
const GPU_TYPES: Record<Exclude<AcceleratorId, 'cpu'>, string> = {
  t4: 'T4',
  l4: 'L4',
  a100: 'A100',
  h100: 'H100',
  g4: 'G4',
  v5e: 'V5E1',
  v6e: 'V6E1'
};
export function runtimeTypeOf(metadata: Record<string, unknown>): RuntimeType {
  const shape = (metadata.colab ?? {}) as { gpuType?: string; machine_shape?: string };
  const known = Object.entries(GPU_TYPES).find(([, name]) => name === shape.gpuType)?.[0] as
    AcceleratorId | undefined;
  const kind = metadata.accelerator;
  return {
    accelerator: known ?? (kind === 'GPU' ? 't4' : kind === 'TPU' ? 'v5e' : 'cpu'),
    highRam: shape.machine_shape === 'hm'
  };
}
export function withRuntimeType(
  metadata: Record<string, unknown>,
  { accelerator: id, highRam }: RuntimeType
): Record<string, unknown> {
  const { accelerator: _old, ...rest } = metadata;
  const {
    gpuType: _type,
    machine_shape: _shape,
    ...shape
  } = (metadata.colab ?? {}) as Record<string, unknown>;
  return {
    ...rest,
    ...(id !== 'cpu' && { accelerator: id.startsWith('v') ? 'TPU' : 'GPU' }),
    colab: {
      ...shape,
      ...(id !== 'cpu' && { gpuType: GPU_TYPES[id] }),
      ...(highRam && { machine_shape: 'hm' })
    }
  };
}

/* ------------------------------------------------------ settling --------------------------------------------------- */

/** Units spent and runtimes ended up to now. Cheap, and right after any absence. */
export function settleColab(now = clock.now()): void {
  const { ledger } = colab.get();
  if (!ledger.leases.length || now <= ledger.settledAt) return;
  const result = settle(ledger, now);
  colab.set((s) => void (s.ledger = result.ledger));
  for (const { lease, at, reason } of result.ended) lose(lease.id, reason, at);
}

export const unitsLeft = (now = clock.now()): number => balance(colab.get().ledger.grants, now);
export const leaseOf = (id: Id): Lease | undefined =>
  colab.get().ledger.leases.find((lease) => lease.id === id);

/** Something happened in the notebook, so it is not idle. */
export function markActive(id: Id, now = clock.now()): void {
  const lease = leaseOf(id);
  if (lease && now - lease.lastActiveAt > 15_000)
    colab.set((s) => {
      const target = s.ledger.leases.find((item) => item.id === id);
      if (target) target.lastActiveAt = now;
    });
}

/* ------------------------------------------------------ lifecycle -------------------------------------------------- */

const endings = new Set<(runtime: Runtime, reason: Loss | 'deleted') => void>();
/** A runtime is gone; its kernel has to go too. */
export function onRuntimeEnd(listener: (runtime: Runtime, reason: Loss | 'deleted') => void): Unsubscribe {
  endings.add(listener);
  return () => void endings.delete(listener);
}

function remove(id: Id, reason: Loss | 'deleted', note: string): void {
  const runtime = colab.get().runtimes[id];
  if (!runtime) return;
  colab.set((s) => {
    delete s.runtimes[id];
    s.ledger.leases = s.ledger.leases.filter((lease) => lease.id !== id);
  });
  for (const listener of [...endings]) listener(runtime, reason);
  if (runtime.custom) return;
  tryService('compute')?.closeNotebook(runtime.machineId, note);
  void vfs.removeVolume(runtime.volume).catch(() => undefined);
}

function lose(id: Id, reason: Loss, at: Ms): void {
  const runtime = colab.get().runtimes[id];
  if (!runtime) return;
  colab.set((s) => void (s.lost[runtime.doc] = { reason, at }));
  remove(id, reason, `Runtime disconnected (${reason})`);
}

export function deleteRuntime(id: Id): void {
  settleColab();
  remove(id, 'deleted', 'Disconnected and deleted by the user');
}

export type StartProblem = Refusal | 'unavailable';

export function startRuntime(
  doc: string,
  title: string,
  want: RuntimeType
): { ok: true; runtime: Runtime; machine: Machine } | { ok: false; reason: StartProblem } {
  settleColab();
  const now = clock.now();
  const { ledger } = colab.get();
  const reason = refusal(ledger, want, now);
  if (reason) return { ok: false, reason };
  const compute = tryService('compute');
  if (!compute) return { ok: false, reason: 'unavailable' };
  const kind = accelerator(want.accelerator);
  const metered = balance(ledger.grants, now) > 0;
  const id = newId('colab');
  const machine = compute.openNotebook({
    name: `Colab: ${title}`,
    provider: 'Google Colab',
    skuId: want.highRam ? (kind.highRamSku ?? kind.sku) : kind.sku,
    volume: id,
    ramGb: want.highRam ? kind.highRamGb : kind.ramGb,
    vcpus: want.highRam ? kind.highRamVcpus : kind.vcpus,
    diskGb: kind.diskGb,
    maxHours: limitsOf(ledger.tier, metered).longest / 3_600_000
  });
  const runtime: Runtime = { id, doc, title, machineId: machine.id, volume: id, startedAt: now };
  colab.set((s) => {
    delete s.lost[doc];
    s.runtimes[id] = runtime;
    if (!s.ledger.leases.length) s.ledger.settledAt = now;
    s.ledger.leases.push({
      id,
      accelerator: want.accelerator,
      highRam: want.highRam,
      startedAt: now,
      lastActiveAt: now,
      metered,
      spentUnits: 0
    });
  });
  return { ok: true, runtime, machine };
}

/** "Connect to a custom GPU VM": a machine the player rents or owns. */
export function attachMachine(doc: string, title: string, machine: Machine): Runtime {
  const id = newId('colab');
  const runtime: Runtime = {
    id,
    doc,
    title,
    machineId: machine.id,
    volume: machine.volume,
    custom: true,
    startedAt: clock.now()
  };
  colab.set((s) => {
    delete s.lost[doc];
    s.runtimes[id] = runtime;
  });
  return runtime;
}

export const runtimeFor = (doc: string): Runtime | undefined =>
  Object.values(colab.get().runtimes).find((runtime) => runtime.doc === doc);

/** /content/sample_data, as on every Colab machine. */
export async function fillSampleData(volume: string): Promise<void> {
  if (await vfs.exists(volume, '/sample_data')) return;
  for (const [name, text] of Object.entries(SAMPLE_DATA))
    await vfs.write(volume, `/sample_data/${name}`, text);
}

export function startRuntimes(): Unsubscribe[] {
  // First what the plan ended, so that a machine that closed after it does not hide the reason.
  settleColab();
  for (const runtime of Object.values(colab.get().runtimes)) {
    const machine = tryService('compute')?.machine(runtime.machineId);
    if (tryService('compute') && machine?.status !== 'running') lose(runtime.id, 'machine', clock.now());
  }
  return [
    bus.on('machine.status', ({ machine }) => {
      if (machine.status === 'running') return;
      settleColab();
      const runtime = Object.values(colab.get().runtimes).find((item) => item.machineId === machine.id);
      if (runtime) lose(runtime.id, 'machine', machine.statusSince ?? clock.now());
    })
  ];
}
