import { clock, DAY, HOUR } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { hash } from '@/kernel/rng';
import { addMachine, machineById, setStatus } from '../machines';
import { onPlan, plan, simNow, sync, unplan } from '../sim';
import { core, history } from '../state';
import type { Machine } from '@/contracts/compute';
import type { Id } from '@/contracts/common';

declare module '../sim' {
  interface Plans {
    'notebook.reclaim': { id: Id };
  }
}

export function openNotebook(opts: {
  name: string;
  provider: string;
  skuId: string;
  volume: string;
  ramGb: number;
  vcpus: number;
  diskGb: number;
  maxHours?: number;
}): Machine {
  sync();
  const id = newId('nb');
  const at = simNow();
  addMachine(
    {
      ...opts,
      id,
      kind: 'notebook',
      gpuCount: opts.skuId ? 1 : 0,
      regionId: 'us-central1',
      image: 'colab-runtime',
      status: 'running',
      hourlyCents: 0,
      createdAt: at,
      startedAt: at,
      ssh: { user: 'root', host: hash(id).toString(16).padStart(12, '0').slice(0, 12), port: 22 },
      load: [],
      tier: 'secure'
    },
    { epoch: 0, imageGb: 0, facility: 'us-central1', reliability: 0.9999 }
  );
  if (opts.maxHours) plan('notebook.reclaim', { id }, at + opts.maxHours * HOUR, `notebook:${id}`);
  return machineById(id) as Machine;
}
export function closeNotebook(id: Id, reason = 'Disconnected'): void {
  sync();
  const machine = machineById(id);
  if (machine?.kind !== 'notebook') return;
  unplan(`notebook:${id}`);
  setStatus(id, 'terminated', reason);
}
onPlan('notebook.reclaim', ({ id }) => {
  if (machineById(id)) setStatus(id, 'terminated', 'The runtime reached its maximum lifetime');
});

/** Forgets terminated machines after a while; their usage stays in the billing history. */
export function forgetTerminated(): void {
  const now = clock.now();
  const old = Object.values(core.get().machines).filter(
    (m) =>
      m.status === 'terminated' && now - (m.statusSince ?? now) > (m.kind === 'notebook' ? DAY : 14 * DAY)
  );
  if (!old.length) return;
  core.set((s) => {
    for (const { id } of old) {
      delete s.machines[id];
      delete s.meta[id];
    }
  });
  history.set((s) => {
    for (const { id } of old) {
      delete s.status[id];
      delete s.load[id];
      delete s.logs[id];
    }
  });
}
