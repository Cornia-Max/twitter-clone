import { vfs } from '@/kernel/vfs';
import { machineById, metaOf, setStatus } from '../machines';
import { unplan } from '../sim';
import { writeLog } from './logs';
import type { Machine } from '@/contracts/compute';
import type { Id } from '@/contracts/common';

export type Result = { ok: boolean; message?: string };

export const epochOf = (id: Id): number => metaOf(id)?.epoch ?? 0;

export function halt(id: Id, reason: string): void {
  if (!machineById(id)?.vm) writeLog(id, 'system', [`stop container ${id}`, 'remove container']);
  unplan(`pod:${id}`);
  setStatus(id, 'stopped', reason);
}

/** Everything that may still be planned for a machine. */
const PLANS: ((id: Id) => string)[] = [
  ...['pod', 'spot', 'recover', 'fail', 'maint', 'end', 'price'].map((kind) => (id: Id) => `${kind}:${id}`),
  ...['timer', 'timerWarn'].flatMap((kind) =>
    ['stopAfter', 'terminateAt'].map((which) => (id: Id) => `${kind}:${id}:${which}`)
  )
];

export function dispose(id: Id, reason: string): void {
  const machine = machineById(id) as Machine;
  for (const key of PLANS) unplan(key(id));
  setStatus(id, 'terminated', reason);
  if (!machine.networkVolumeId) void vfs.removeVolume(machine.volume).catch(() => undefined);
}
