import { clock, DAY } from '@/kernel/clock';
import { hash } from '@/kernel/rng';
import { money } from '@/world/money';
import { addBankingDays } from './calendar';
import type { Ms } from '@/contracts/common';
import type { Txn } from '@/contracts/money';

/** When a card charge becomes final: overnight, one or two banking days later. Always the same for the same charge. */
export const postsAt = (txn: Pick<Txn, 'id' | 'at'>): Ms =>
  addBankingDays(txn.at, 1 + (hash(txn.id) % 2), 4 + (hash(`${txn.id}:h`) % 3));

/** Turns pending card charges into posted ones. The money left the account when the card was used. */
export function postPending(now: Ms = clock.now()): number {
  const due = new Set<string>();
  // The list is roughly newest first; nothing stays pending for two weeks unless the world was closed.
  for (const t of money.get().txns) if (t.status === 'pending' && postsAt(t) <= now) due.add(t.id);
  if (due.size)
    money.set((s) => {
      for (const t of s.txns) if (due.has(t.id)) t.status = 'posted';
    });
  return due.size;
}

/** For the list: 'Posted' date of a transaction that is final. */
export const postedOn = (txn: Txn): Ms =>
  txn.cardId ? Math.min(postsAt(txn), Math.max(txn.at, clock.now())) : txn.at;

export const isRecent = (txn: Txn, days: number, now: Ms = clock.now()): boolean => now - txn.at < days * DAY;
