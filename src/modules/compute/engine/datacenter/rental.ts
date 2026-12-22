import { bus } from '@/kernel/bus';
import { DAY, HOUR } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { clamp, rng } from '@/kernel/rng';
import { credit, money } from '@/world/money';
import { mustSku } from '../catalog';
import { alert } from '../mail';
import { isUp, machineById, ownedNodes, patchNode } from '../machines';
import { uptimeMs } from '../power';
import { VAST_MARKET } from '../market/prices';
import { runpodCard } from '../market/offers';
import { core, dc, isOwned } from '../state';
import { onFlow, onPlan, plan, simNow, sync, unplan } from '../sim';
import { attach, detach } from '../work';
import type { OwnedNode } from '@/contracts/compute';
import type { Cents, Id, Ms } from '@/contracts/common';

declare module '../sim' {
  interface Plans {
    'rental.begin': { id: Id };
    'rental.end': { id: Id; contractId: Id };
    'rental.payout': Record<string, never>;
  }
}

/** What the marketplace keeps of every rented hour. */
export const HOST_FEE = 0.25;
const MEAN_CONTRACT = 15 * HOUR;

export function medianCents(skuId: string): Cents {
  const known =
    VAST_MARKET[skuId]?.median ??
    (runpodCard(skuId)?.communityUsd ?? runpodCard(skuId)?.secureUsd ?? 0) * 0.75;
  return Math.round(known * 100);
}

/** Share of the time a node is rented: renters sort by price and skip hosts that dropped others before. */
export function occupancy(priceRatio: number, reliability: number): number {
  const byPrice = 0.93 / (1 + (Math.max(0.05, priceRatio) / 1.08) ** 5);
  return clamp(byPrice * clamp((reliability - 0.8) / 0.18, 0.08, 1), 0.004, 0.95);
}

const reliabilityOf = (node: OwnedNode): number => {
  const now = simNow();
  const from = Math.max(node.installedAt, now - 30 * DAY);
  // A new host starts with a modest score until it has a history.
  const days = (now - from) / DAY;
  const measured = now > from ? uptimeMs(node.id, from, now) / (now - from) : 1;
  return (measured * days + 0.93 * 5) / (days + 5);
};

/** Rental sessions form a renewal process: idle, rented, idle… with means that give the expected occupancy. */
function planNext(id: Id): void {
  const machine = machineById(id);
  if (!isOwned(machine) || !machine.rental || machine.rental.contract || !isUp(machine.status)) return;
  const { pricePerGpuCents, reliability } = machine.rental;
  const share = occupancy(pricePerGpuCents / Math.max(1, medianCents(machine.skuId)), reliability);
  const idle = (MEAN_CONTRACT * (1 - share)) / share;
  const now = simNow();
  plan(
    'rental.begin',
    { id },
    now - Math.log(1 - rng(`${core.get().seed}:${id}:idle:${now}`).next()) * idle,
    `rent:${id}`
  );
}

export function listForRent(
  machineId: Id,
  pricePerGpuCents: Cents,
  payoutTo: Id
): { ok: boolean; message?: string } {
  sync();
  const node = machineById(machineId);
  if (!isOwned(node) || node.status === 'terminated') return { ok: false, message: 'Server not found.' };
  if (!isUp(node.status)) return { ok: false, message: 'The server has to be online to pass the self-test.' };
  const price = Math.round(pricePerGpuCents);
  if (!(price >= 1 && price <= 5000)) return { ok: false, message: 'Enter a price per GPU and hour.' };
  if (money.get().accounts[payoutTo]?.status !== 'active')
    return { ok: false, message: 'Choose an account for your payouts.' };
  patchNode(machineId, (n) => {
    n.rental = {
      pricePerGpuCents: price,
      listedAt: n.rental?.listedAt ?? simNow(),
      contract: n.rental?.contract ?? null,
      earnedCents: n.rental?.earnedCents ?? 0,
      reliability: reliabilityOf(node)
    };
  });
  dc.set((s) => void (s.payoutTo = payoutTo));
  planNext(machineId);
  planPayout();
  return { ok: true };
}

/** A running contract is honoured to its end. */
export function unlist(machineId: Id): void {
  sync();
  const node = machineById(machineId);
  if (!isOwned(node) || !node.rental) return;
  const rented = !!node.rental.contract;
  // While somebody rents it, the plan of that name is the end of their contract.
  if (!rented) unplan(`rent:${machineId}`);
  patchNode(machineId, (n) => {
    if (rented && n.rental) n.rental.unlisting = true;
    else n.rental = null;
  });
}

onPlan('rental.begin', ({ id }, at) => {
  const node = machineById(id);
  if (!isOwned(node) || node.status === 'terminated' || !node.rental || node.rental.contract) return;
  // The owner's own work comes first; renters look elsewhere and come back.
  if (!isUp(node.status) || node.load.length)
    return plan('rental.begin', { id }, at + 4 * HOUR, `rent:${id}`);
  const r = rng(`${core.get().seed}:${id}:contract:${at}`);
  const duration = clamp(MEAN_CONTRACT * 0.6 * Math.exp(r.gauss(0, 1)), 0.3 * HOUR, 12 * DAY);
  const contractId = newId('rent');
  const sku = mustSku(node.skuId);
  const placed = attach(id, {
    workId: `rental:${contractId}`,
    label: 'Vast.ai rental',
    gpuUtil: r.float(0.55, 0.98),
    vramGb: Math.floor((node.gpuCount - (node.deadGpus?.length ?? 0)) * sku.vramGb * r.float(0.88, 0.95))
  });
  if (!placed.ok) return plan('rental.begin', { id }, at + 12 * HOUR, `rent:${id}`);
  patchNode(id, (n) => {
    if (n.rental)
      n.rental.contract = {
        id: contractId,
        startedAt: at,
        endsAt: at + duration,
        pricePerGpuCents: n.rental.pricePerGpuCents
      };
  });
  plan('rental.end', { id, contractId }, at + duration, `rent:${id}`);
});

function finish(id: Id): void {
  const node = machineById(id);
  if (!isOwned(node) || !node.rental?.contract) return;
  const workId = `rental:${node.rental.contract.id}`;
  patchNode(id, (n) => {
    if (!n.rental) return;
    n.rental.contract = null;
    n.rental.reliability = reliabilityOf(node);
    if (n.rental.unlisting) n.rental = null;
  });
  detach(id, workId);
  planNext(id);
}
onPlan('rental.end', ({ id, contractId }) => {
  const node = machineById(id);
  if (isOwned(node) && node.rental?.contract?.id === contractId) finish(id);
});

/** A host that goes down loses its renter and some of its reputation. */
export const watchRentals = (): (() => void) =>
  bus.on('machine.status', ({ machine, previous }) => {
    if (!isOwned(machine) || !machine.rental || previous === null) return;
    if (machine.status === 'terminated') {
      unplan(`rent:${machine.id}`);
      patchNode(machine.id, (n) => void (n.rental = null));
    } else if (!isUp(machine.status)) finish(machine.id);
    else if (!isUp(previous)) planNext(machine.id);
  });

onFlow((from, to) => {
  const earned = ownedNodes()
    .filter((n) => n.rental?.contract && isUp(n.status))
    .map((n) => {
      const gpus = n.gpuCount - (n.deadGpus?.length ?? 0);
      const hours = (to - from) / HOUR;
      return {
        id: n.id,
        hours: hours * gpus,
        cents: (n.rental?.contract?.pricePerGpuCents ?? 0) * gpus * hours * (1 - HOST_FEE)
      };
    });
  if (!earned.length) return;
  core.set((s) => {
    for (const { id, cents } of earned) {
      const node = s.machines[id];
      if ('rental' in node && node.rental) node.rental.earnedCents += cents;
    }
  });
  dc.set((s) => {
    for (const { cents, hours } of earned) {
      s.owed.cents += cents;
      s.owed.hours += hours;
    }
  });
});

/** Fridays, for everything earned until then. */
function planPayout(): void {
  const now = simNow();
  const today = Math.floor(now / DAY);
  // Day 1 of the epoch was a Friday.
  const next = today + 1 + ((1 - ((today + 1) % 7) + 7) % 7);
  plan('rental.payout', {}, next * DAY + 18 * HOUR, 'rental.payout');
}
onPlan('rental.payout', (_, at) => {
  const { owed, payoutTo } = dc.get();
  const amountCents = Math.floor(owed.cents);
  const account: Ms | undefined = payoutTo ? money.get().accounts[payoutTo]?.openedAt : undefined;
  if (amountCents >= 100 && payoutTo && account !== undefined) {
    const paid = credit({
      accountId: payoutTo,
      amountCents,
      merchant: 'VAST.AI HOST PAYOUT',
      memo: `${Math.round(owed.hours)} GPU hours`,
      category: 'payout',
      ref: 'rental',
      at
    });
    if (paid) {
      dc.set((s) => {
        s.payouts.unshift({ at, amountCents, hours: Math.round(owed.hours) });
        s.owed = { cents: owed.cents - amountCents, hours: 0 };
      });
      alert({
        from: 'datacenter',
        title: 'Marketplace payout',
        body: `${Math.round(owed.hours)} GPU hours were paid out.`,
        path: '/'
      });
    }
  }
  if (ownedNodes().some((n) => n.rental) || dc.get().owed.cents >= 100) planPayout();
});

export function rentalMarket(
  skuId: string,
  pricePerGpuCents?: Cents
): { medianCents: Cents; expectedOccupancy: number; live: boolean } {
  const median = medianCents(skuId);
  return {
    medianCents: median,
    expectedOccupancy:
      Math.round(occupancy((pricePerGpuCents ?? median) / Math.max(1, median), 0.985) * 100) / 100,
    live: false
  };
}
