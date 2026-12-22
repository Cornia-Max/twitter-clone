import { bus } from '@/kernel/bus';
import { createSlice } from '@/kernel/slice';
import type {} from '@/contracts/events';
import type { Id } from '@/contracts/common';
import type { Holding } from '@/contracts/holdings';

/** Shares and companies the player owns. Their own start-ups live in `companies` (src/world/company.ts). */
export const holdings = createSlice('holdings', () => ({ items: {} as Record<Id, Holding> }));

export const holdingOf = (companyId: Id): Holding | undefined => holdings.get().items[companyId];
export const controls = (companyId: Id): boolean => holdingOf(companyId)?.control ?? false;
export const useHoldings = (): Holding[] => Object.values(holdings.use((s) => s.items));

/** Adds, changes or (with share 0) ends a holding. Move the money first. */
export function setHolding(input: Holding): void {
  const holding = { ...input, share: Math.min(1, Math.max(0, input.share)) };
  const previous = holdingOf(holding.companyId);
  holdings.set((s) => {
    if (holding.share > 0) s.items[holding.companyId] = holding;
    else delete s.items[holding.companyId];
  });
  bus.emit('holding.changed', { holding, previousShare: previous?.share ?? 0 });
}
