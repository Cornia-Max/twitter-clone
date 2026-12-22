import { charge } from '@/world/money';
import { machineById } from '../machines';
import { dc, isOwned } from '../state';
import { simNow, unplan } from '../sim';
import { operatorOf } from './sites';
import type { OwnedNode, Site, WorkOrder } from '@/contracts/compute';
import type { PaySource } from '@/contracts/money';
import type { Cents, Id, Ms } from '@/contracts/common';

export interface InstallSpec {
  modelId: string;
  skuId: string;
  gpuCount: number;
  name: string;
  used: boolean;
  costCents: Cents;
  warrantyUntil: Ms;
}
declare module '../sim' {
  interface Plans {
    'work.start': { orderId: Id };
    'work.finish': { orderId: Id; install?: InstallSpec };
  }
}

export type Result = { ok: boolean; message?: string };
export const work = (id: Id): WorkOrder | undefined => dc.get().work[id];
export const patchWork = (id: Id, patch: Partial<WorkOrder>): void =>
  dc.set((s) => {
    if (s.work[id]) Object.assign(s.work[id], patch);
  });
export const nodeById = (id: Id): OwnedNode | undefined => {
  const machine = machineById(id);
  return isOwned(machine) && machine.status !== 'terminated' ? machine : undefined;
};
export const openWork = (machineId: Id): WorkOrder[] =>
  Object.values(dc.get().work).filter(
    (w) => w.machineId === machineId && w.kind === 'repair' && !['done', 'canceled'].includes(w.status)
  );

export function cancelWork(id: Id): void {
  unplan(`start:${id}`);
  unplan(`finish:${id}`);
  patchWork(id, { status: 'canceled' });
}

export function payFor(
  amountCents: Cents,
  site: Site,
  source: PaySource | undefined,
  memo: string
): { ok: true } | { ok: false; message: string } {
  if (amountCents <= 0) return { ok: true };
  const from = source ?? site.payWith;
  if (!from) return { ok: false, message: 'Choose how to pay for the work.' };
  const paid = charge({
    source: from,
    amountCents,
    merchant: site.kind === 'home' ? 'IT field service' : operatorOf(site),
    memo,
    category: 'hosting',
    ref: `site:${site.id}`,
    at: simNow()
  });
  return paid.ok ? { ok: true } : { ok: false, message: paid.message };
}
