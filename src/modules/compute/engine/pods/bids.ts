import { HOUR, MINUTE } from '@/kernel/clock';
import { clamp, rng } from '@/kernel/rng';
import { usd } from '@/world/money';
import { machineById, isUp, patchMachine } from '../machines';
import { rateChanged } from '../market/billing';
import { core } from '../state';
import { onPlan, plan, simNow, sync, unplan } from '../sim';
import { start } from './pods';
import { planSpotEnd } from './trouble';
import type { Id } from '@/contracts/common';
import type { Machine } from '@/contracts/compute';
import type { Result } from './end';

declare module '../sim' {
  interface Plans {
    'pod.bidWon': { id: Id };
  }
}

/** The least that wins is what everybody bids, and rarely holds for a day; twice as much holds for weeks. */
export const staying = ({ bid, hourlyCents }: Machine): number =>
  bid ? 0.3 + 6 * clamp(hourlyCents / bid.minimumCents - 1, 0, 2) : 1;

export const bidTooLow = (cents: number, minimumCents: number): string | null =>
  Number.isFinite(cents) && cents >= Math.round(minimumCents) && cents <= 100_000
    ? null
    : `Your bid must be at least ${usd(Math.ceil(minimumCents))}/hr.`;

/** Somebody else pays more now. When they leave, the highest bid gets the GPUs again, which is this one. */
export function loseBid(id: Id): number | null {
  const machine = machineById(id);
  if (!machine?.bid) return null;
  const now = simNow();
  const r = rng(`${core.get().seed}:${id}:rival:${now}`);
  const rivalCents = Math.ceil(machine.hourlyCents * r.float(1.04, 1.4)) + 1;
  patchMachine(id, (m) => {
    if (m.bid) m.bid.rivalCents = rivalCents;
  });
  plan('pod.bidWon', { id }, now + 20 * MINUTE - Math.log(1 - r.next()) * 5 * HOUR, `bid:${id}`);
  return rivalCents;
}

function winBid(id: Id): void {
  unplan(`bid:${id}`);
  patchMachine(id, (m) => {
    if (m.bid) delete m.bid.rivalCents;
  });
}

onPlan('pod.bidWon', ({ id }) => {
  const machine = machineById(id);
  if (!machine?.bid?.rivalCents || machine.status !== 'stopped') return;
  winBid(id);
  void start(id);
});

export function setBid(id: Id, cents: number): Result {
  sync();
  const machine = machineById(id);
  if (!machine?.bid || machine.status === 'terminated')
    return { ok: false, message: 'Only interruptible instances have a bid.' };
  const problem = bidTooLow(cents, machine.bid.minimumCents);
  if (problem) return { ok: false, message: problem };
  patchMachine(id, (m) => void (m.hourlyCents = cents));
  const { rivalCents } = machine.bid;
  if (rivalCents && cents > rivalCents) {
    winBid(id);
    void start(id);
  } else if (isUp(machine.status)) planSpotEnd(id);
  rateChanged();
  return { ok: true };
}
