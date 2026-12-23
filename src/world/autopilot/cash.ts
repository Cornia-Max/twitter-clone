import { tryService } from '@/kernel/services';
import { companies } from '@/world/company';
import { money } from '@/world/money';
import type { Cents, Id } from '@/contracts/common';

/** What the company has. One the player only leads has its own books. */
export function cashOf(companyId: Id): Cents | null {
  if (!companies.get().items[companyId]) return tryService('hq')?.cash(companyId) ?? null;
  return Object.values(money.get().accounts).reduce(
    (sum, { owner, balanceCents }) => (owner === 'business' ? sum + balanceCents : sum),
    0
  );
}

/** What there is to pay from. A company without an account of its own lives on its owner's. */
export function purseOf(companyId: Id): Cents {
  const cash = cashOf(companyId);
  if (cash || !companies.get().items[companyId]) return Math.max(0, cash ?? 0);
  return Object.values(money.get().accounts).reduce(
    (sum, { status, kind, balanceCents }) =>
      status === 'active' && kind !== 'credit' ? sum + Math.max(0, balanceCents) : sum,
    0
  );
}
