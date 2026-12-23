import { tryService } from '@/kernel/services';
import { companies } from '../company';
import { availableCents, charge, credit, money, usd } from '../money';
import { ME } from './reach';
import type { Cents, Id, Ms } from '@/contracts/common';
import type { MoneyAccount } from '@/contracts/money';

/** A company the player founded, or the player alone, pays from the bank. One they only lead has books of its own. */
const fromBank = (firm: Id): boolean => firm === ME || !!companies.get().items[firm];

const accounts = (firm: Id): MoneyAccount[] =>
  Object.values(money.get().accounts)
    .filter(({ kind, status }) => status === 'active' && (kind === 'checking' || kind === 'savings'))
    .sort(
      (a, b) =>
        Number(b.owner === (firm === ME ? 'personal' : 'business')) -
          Number(a.owner === (firm === ME ? 'personal' : 'business')) || availableCents(b) - availableCents(a)
    );

/** Money that leaves (`cents` below zero) or arrives. False when it is not there, and nothing has moved then. */
export function move(firm: Id, cents: Cents, what: string, who: string, at?: Ms): boolean {
  if (!cents) return true;
  if (!fromBank(firm))
    return (
      tryService('hq')?.book({ companyId: firm, cents, what, kind: 'legal', ...(at && { at }) }) ?? false
    );
  const [first, ...others] = accounts(firm);
  if (cents > 0)
    return (
      !!first &&
      !!credit({ accountId: first.id, amountCents: cents, merchant: who, memo: what, category: 'other', at })
    );
  const payer = [first, ...others].find((one) => one && availableCents(one) >= -cents);
  return (
    !!payer &&
    charge({
      source: { accountId: payer.id },
      amountCents: -cents,
      merchant: who,
      memo: what,
      category: 'legal',
      at
    }).ok
  );
}

export const tooPoor = (firm: Id, cents: Cents): string =>
  `${firm === ME ? 'You do' : 'The company does'} not have ${usd(cents)}.`;
