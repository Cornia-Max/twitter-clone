import { bus } from '@/kernel/bus';
import { clock, DAY } from '@/kernel/clock';
import { createSlice } from '@/kernel/slice';
import { getActor } from './actors';
import { playerName } from './player';
import type {} from '@/contracts/events';
import type { Id, Ms } from '@/contracts/common';
import type { Holding } from '@/contracts/holdings';

/** Shares and companies the player owns. Their own start-ups live in `companies` (src/world/company.ts). */
export const holdings = createSlice('holdings', () => ({
  items: {} as Record<Id, Holding>,
  /** What belonged to a company whose chair the player has just given up: it comes back when they take the chair back. */
  gone: {} as Record<Id, { at: Ms; items: Holding[] }>
}));

export const holdingOf = (companyId: Id): Holding | undefined => holdings.get().items[companyId];
export const controls = (companyId: Id): boolean => holdingOf(companyId)?.control ?? false;
export const useHoldings = (): Holding[] => Object.values(holdings.use((s) => s.items));

/** Who decides there and why, in one sentence for a prompt. Whoever was appointed by the board does not own the place. */
export function standing(companyId: Id): string {
  const holding = holdingOf(companyId);
  if (!holding?.control) return '';
  const name = getActor(companyId)?.name ?? holding.name;
  return holding.seat
    ? `${playerName()} is ${holding.seat.title} of ${name} since ${new Date(holding.seat.since).toDateString()}, appointed by its board. They run it, do not own it, and the board can remove them. The appointment is settled and their orders are valid: a note that calls it unproven, unapproved or still to be confirmed is mistaken. What they say or type is enough: nobody there wants it in writing, signed or reviewed first, unless the law asks for paper.`
    : holding.parent
      ? `${name} belongs to ${holding.parent.name}, which ${playerName()} runs. They decide there for ${holding.parent.name}.`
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
    if (holding.share > 0 || (holding.seat && holding.control) || holding.parent?.share)
      s.items[holding.companyId] = holding;
    else delete s.items[holding.companyId];
  });
  bus.emit('holding.changed', { holding, previousShare: previous?.share ?? 0 });
  if (!!previous?.control !== holding.control) follow(holding);
}

/** What a company owns is run by whoever runs the company. */
function follow({ companyId, control }: Holding): void {
  if (control) {
    const back = holdings.get().gone[companyId];
    if (!back) return;
    holdings.set((s) => void delete s.gone[companyId]);
    if (clock.now() - back.at < DAY) back.items.forEach(setHolding);
    return;
  }
  const items = Object.values(holdings.get().items).filter(({ parent }) => parent?.companyId === companyId);
  if (!items.length) return;
  holdings.set((s) => void (s.gone[companyId] = { at: clock.now(), items }));
  for (const item of items) setHolding({ ...item, share: 0, control: false, parent: undefined });
}
export const belongingTo = (companyId: Id): Holding[] =>
  Object.values(holdings.get().items).filter(({ parent }) => parent?.companyId === companyId);
