import { DAY } from '@/kernel/clock';
import { hash } from '@/kernel/rng';
import { vfs } from '@/kernel/vfs';
import { mails } from '../mail';
import { isUp, ownedNodes, patchNode, recoverNode, setStatus } from '../machines';
import { dc } from '../state';
import { plan, simNow, sync, unplan } from '../sim';
import { reinsure, siteById } from './sites';
import { cancelWork, nodeById } from './work-orders';
import type { Id, Ms } from '@/contracts/common';

const SILENT = 'No answer from the server';

/** The line to a place is dead: what stands there runs on, and nobody reaches it. `null`: it is back. */
export function reach(siteId: Id, problem: string | null): void {
  for (const node of ownedNodes(siteId)) {
    if (node.gone) continue;
    if (problem) {
      if (isUp(node.status)) setStatus(node.id, 'offline', problem, { resume: 'running' });
    } else if (
      node.status === 'offline' &&
      node.statusReason?.startsWith('Network unreachable: the internet line')
    )
      recoverNode(node.id);
  }
}

/** Somebody carried it away. The owner sees a server that no longer answers until they know better. */
export function steal(id: Id, at: Ms): boolean {
  sync();
  const node = nodeById(id);
  if (!node || node.gone || node.status === 'terminated') return false;
  for (const key of [`rent:${id}`, `recover:${id}`, `power:${id}`]) unplan(key);
  setStatus(id, 'offline', SILENT, { resume: 'stopped' });
  patchNode(id, (n) => void (n.gone = at));
  void vfs.removeVolume(node.volume).catch(() => undefined);
  return true;
}

/** Now they know. The policy for the equipment pays, when there is one. */
export function writeOff(ids: Id[]): void {
  sync();
  const bySite = new Map<Id, number>();
  for (const id of ids) {
    const node = nodeById(id);
    if (!node?.gone || node.status === 'terminated') continue;
    setStatus(id, 'terminated', 'Stolen');
    for (const order of Object.values(dc.get().work))
      if (order.machineId === id && !['done', 'canceled'].includes(order.status)) cancelWork(order.id);
    bySite.set(node.datacenterId, (bySite.get(node.datacenterId) ?? 0) + node.costCents);
  }
  for (const [siteId, lost] of bySite) {
    const site = siteById(siteId);
    const cover = site?.insurance;
    if (site && cover) {
      const amountCents = Math.max(0, Math.min(lost, cover.insuredCents) - cover.deductibleCents);
      plan(
        'insurance.pay',
        { siteId, amountCents },
        simNow() + (14 + (hash(ids.join()) % 18)) * DAY,
        `claim:theft:${siteId}:${ids[0]}`
      );
      mails.site('Commercial Property Insurance', `Claim opened: ${site.name}`, [
        `We received a report of stolen equipment at ${site.name}. Keep the number of your police report ready, the adjuster will ask for it.`
      ]);
    }
    reinsure(siteId);
  }
}
