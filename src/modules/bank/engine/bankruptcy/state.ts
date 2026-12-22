import type {} from '@/kernel/bus';
import { createSlice } from '@/kernel/slice';
import type { Id, Ms } from '@/contracts/common';
import type { BankruptcyCase, Debtor, Petition } from './types';

declare module '@/kernel/bus' {
  interface WorldEvents {
    /** A bankruptcy of the player or their company moved. While it runs, nobody may collect from that debtor. */
    'bank.bankruptcy': {
      case: BankruptcyCase;
      event: 'filed' | 'converted' | 'confirmed' | 'discharged' | 'dismissed' | 'closed';
    };
  }
}
export const court = createSlice('bankruptcy', () => ({
  petition: null as Petition | null,
  /** Newest first. */
  cases: [] as BankruptcyCase[]
}));

export const caseOf = (id: Id | undefined): BankruptcyCase | undefined =>
  court.get().cases.find((c) => c.id === id);
export const isRunning = (c: BankruptcyCase): boolean =>
  ['filed', 'liquidation', 'plan', 'voting'].includes(c.stage);
/** While a case is running nobody may collect from this debtor. */
export const isStayed = (debtor: Debtor): boolean =>
  court.get().cases.some((c) => c.debtor === debtor && isRunning(c));
export function shield(debtor: Debtor, since: Ms): 'stayed' | 'discharged' | undefined {
  if (isStayed(debtor)) return 'stayed';
  const over = court
    .get()
    .cases.some(
      (c) => c.debtor === debtor && ['discharged', 'completed'].includes(c.stage) && c.filedAt > since
    );
  return over ? 'discharged' : undefined;
}
export const changeCase = (id: Id, recipe: (draft: BankruptcyCase) => void): void =>
  court.set((s) => {
    const target = s.cases.find((c) => c.id === id);
    if (target) recipe(target);
  });
