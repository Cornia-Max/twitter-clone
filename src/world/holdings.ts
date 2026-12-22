import { bus } from '@/kernel/bus';
import { createSlice } from '@/kernel/slice';
import { getActor } from './actors';
import { playerName } from './player';
import type {} from '@/contracts/events';
import type { Id } from '@/contracts/common';
import type { Holding } from '@/contracts/holdings';

/** Shares and companies the player owns. Their own start-ups live in `companies` (src/world/company.ts). */
export const holdings = createSlice('holdings', () => ({ items: {} as Record<Id, Holding> }));

export const holdingOf = (companyId: Id): Holding | undefined => holdings.get().items[companyId];
export const controls = (companyId: Id): boolean => holdingOf(companyId)?.control ?? false;
export const useHoldings = (): Holding[] => Object.values(holdings.use((s) => s.items));

/** Who decides there and why, in one sentence for a prompt. Whoever was appointed by the board does not own the place. */
export function standing(companyId: Id): string {
  const holding = holdingOf(companyId);
  if (!holding?.control) return '';
  const name = getActor(companyId)?.name ?? holding.name;
  return holding.seat
    ? `${playerName()} is ${holding.seat.title} of ${name} since ${new Date(holding.seat.since).toDateString()}, appointed by its board. They run it, do not own it, and the board can remove them.`
    : `${playerName()} owns and runs ${name}.`;
}

/** Adds, changes or (with share 0) ends a holding. Move the money first. */
export function setHolding(input: Holding): void {
  const holding = { ...input, share: Math.min(1, Math.max(0, input.share)) };
  // With a majority nobody can remove them any more: from then on it is theirs.
  if (holding.share > 0.5) delete holding.seat;
  const previous = holdingOf(holding.companyId);
  holdings.set((s) => {
    // Whoever only sits in the chair runs it without a share.
    if (holding.share > 0 || (holding.seat && holding.control)) s.items[holding.companyId] = holding;
    else delete s.items[holding.companyId];
  });
  bus.emit('holding.changed', { holding, previousShare: previous?.share ?? 0 });
}
