import { clock } from '@/kernel/clock';
import { receivingAccount } from '@/world/agreements';
import { charge, credit, debit, money } from '@/world/money';
import { opponentOf, other } from './docket';
import { courtOf } from './state';
import type { Cents, Id, Ms } from '@/contracts/common';
import type { LegalCase, Side } from '@/contracts/law';
import type { ChargeResult, MoneyAccount, PaySource } from '@/contracts/money';
import type { FilingType } from './state';

export const refOf = (file: LegalCase): string => `case:${file.id}`;

/** Who pays after the judgment: the amount goes to the winner, and so do the costs. */
export const debtorOf = (file: LegalCase): Side | null =>
  file.judgment ? other(file.judgment.winner) : null;

export const outstanding = (file: LegalCase): Cents =>
  file.judgment
    ? Math.max(0, file.judgment.amountCents + file.judgment.costsCents - file.judgment.paidCents)
    : 0;

/** Accounts a creditor of this party can reach. The company's debts stop at the company. */
export const reachable = (file: Pick<LegalCase, 'companyId'>): MoneyAccount[] =>
  Object.values(money.get().accounts)
    .filter(
      ({ kind, status, owner, balanceCents }) =>
        (kind === 'checking' || kind === 'savings') &&
        status !== 'closed' &&
        status !== 'pending' &&
        owner === (file.companyId ? 'business' : 'personal') &&
        balanceCents > 0
    )
    .sort((a, b) => b.balanceCents - a.balanceCents);

/** Takes what is there, account by account. Returns what was taken. */
export function levy(file: LegalCase, amountCents: Cents, at: Ms): Cents {
  let left = amountCents;
  for (const account of reachable(file)) {
    if (left <= 0) break;
    const take = Math.min(left, account.balanceCents);
    const txn = debit({
      accountId: account.id,
      amountCents: take,
      merchant: `Legal order ${file.docket}`.trim(),
      memo: `Levy under the judgment in ${file.title}`,
      category: 'legal',
      ref: refOf(file),
      at
    });
    if (txn) left -= take;
  }
  return amountCents - left;
}

/** Money for the player or their company. False when there is no account it could go to. */
export function creditPlayer(
  input: { companyId?: Id; amountCents: Cents; from: string; memo: string; ref: string },
  at: Ms
): boolean {
  const { companyId, amountCents, from, memo, ref } = input;
  const account = receivingAccount({ companyId });
  if (!account || amountCents <= 0) return false;
  return !!credit({ accountId: account.id, amountCents, merchant: from, memo, category: 'legal', ref, at });
}

/** The other side of a case pays. */
export const receive = (file: LegalCase, amountCents: Cents, memo: string, at: Ms): boolean =>
  creditPlayer(
    { companyId: file.companyId, amountCents, from: opponentOf(file).name, memo, ref: refOf(file) },
    at
  );

export const payCourt = (
  file: Pick<LegalCase, 'id' | 'title'>,
  court: string,
  amountCents: Cents,
  source: PaySource,
  memo: string,
  at: Ms = clock.now()
): ChargeResult =>
  charge({ source, amountCents, merchant: court, memo, category: 'legal', ref: `case:${file.id}`, at });

/** Courts charge for beginning something, not for answering. */
export function feeOf(file: LegalCase, type: FilingType): Cents {
  if (type !== 'appeal' || file.track === 'authority' || file.kind === 'criminal') return 0;
  const court = courtOf(file);
  return court.system === 'ecf' ? 60_500 : court.small ? 7500 : Math.max(court.feeCents, 15_000);
}
