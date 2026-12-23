import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { onTask, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import { cancelSubscription, subscribe } from '@/world/money';
import { crime } from './state';
import type { Id, Unsubscribe } from '@/contracts/common';
import type { OwnedNode } from '@/contracts/compute';
import type { PaySource } from '@/contracts/money';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'crime.copy': { machineId: Id };
  }
}

/* A copy somewhere else, every night. Really the files of the server, so really back when it is gone. */

export const COPY_CENTS = 900;
const volumeOf = (machineId: Id): string => `crime_copy_${machineId}`;
const nodeOf = (id: Id): OwnedNode | undefined =>
  tryService('datacenter')
    ?.nodes()
    .find((node) => node.id === id);
const answers = (node: OwnedNode): boolean => !node.gone && ['running', 'degraded'].includes(node.status);

async function copyNow(machineId: Id, at = clock.now()): Promise<boolean> {
  const node = nodeOf(machineId);
  if (!node || !answers(node)) return false;
  await vfs.removeVolume(volumeOf(machineId));
  await vfs.copy(node.volume, '/', volumeOf(machineId), '/');
  const bytes = await vfs.usage(volumeOf(machineId));
  crime.set((s) => {
    const copy = s.copies[machineId];
    if (copy) Object.assign(copy, { at, bytes, name: node.name });
  });
  return true;
}

const nightly = (machineId: Id): void =>
  void schedule('crime.copy', { machineId }, { in: DAY, key: `crime:copy:${machineId}` });

export function keepCopies(node: OwnedNode, source: PaySource): { ok: boolean; message?: string } {
  const paid = subscribe({
    merchant: 'Backblaze',
    plan: `Computer Backup, ${node.name}`,
    amountCents: COPY_CENTS,
    interval: 'month',
    source,
    category: 'software',
    ref: `copy:${node.id}`
  });
  if (!paid.ok) return paid;
  crime.set(
    (s) =>
      void (s.copies[node.id] = {
        ...s.copies[node.id],
        on: true,
        name: node.name,
        subscriptionId: paid.subscription.id
      })
  );
  schedule('crime.copy', { machineId: node.id }, { in: 2 * MINUTE, key: `crime:copy:${node.id}` });
  return { ok: true };
}
/** The last copy stays until something else is put in its place. */
export function stopCopies(machineId: Id): void {
  const { subscriptionId } = crime.get().copies[machineId] ?? {};
  if (subscriptionId) cancelSubscription(subscriptionId);
  crime.set((s) => {
    const copy = s.copies[machineId];
    if (copy) Object.assign(copy, { on: false, subscriptionId: undefined });
  });
}
/** Puts what was on one server onto another one. What is there already stays, unless it has the same name. */
export async function restore(from: Id, node: OwnedNode): Promise<{ ok: boolean; message?: string }> {
  if (!answers(node)) return { ok: false, message: 'The server does not answer.' };
  if (!crime.get().copies[from]?.at) return { ok: false, message: 'There is no copy.' };
  const names = await vfs.list(volumeOf(from), '/');
  for (const { path } of names) await vfs.copy(volumeOf(from), path, node.volume, path);
  return { ok: true };
}

export function followCopies(): Unsubscribe[] {
  onTask('crime.copy', async ({ machineId }, { at }) => {
    const copy = crime.get().copies[machineId];
    const node = nodeOf(machineId);
    if (!copy?.on || !node || node.gone || node.status === 'terminated') return;
    if (!(await copyNow(machineId, Math.max(at, node.statusSince ?? at)))) return { retryIn: HOUR };
    nightly(machineId);
  });
  return [
    // Nobody pays for the copies of a server that does not exist any more. The last one can still be fetched.
    bus.on('machine.status', ({ machine }) => {
      if (machine.status === 'terminated' && crime.get().copies[machine.id]?.on) stopCopies(machine.id);
    })
  ];
}
