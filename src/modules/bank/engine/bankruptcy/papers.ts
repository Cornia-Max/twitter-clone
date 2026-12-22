import { clock } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { deliverEmail } from '@/world/comms';
import { fundingAccounts, take } from '../accounts';
import { addBankingDays } from '../calendar';
import { changeDebt, sendToCollections } from '../collections';
import { COURTS } from './cast';
import { changeCase } from './state';
import type { Cents, Id, Ms } from '@/contracts/common';
import type { BankruptcyCase, Debtor, DocketEntry } from './types';

export function enter(id: Id, title: string, text?: string, at: Ms = clock.now()): void {
  changeCase(id, (c) => void c.docket.push({ number: c.docket.length + 1, at, title, text }));
}

export function courtMail(
  c: BankruptcyCase,
  entry: Pick<DocketEntry, 'title' | 'text'>,
  at: Ms = clock.now()
): void {
  const { host } = COURTS.find((k) => k.id === c.courtId)!;
  deliverEmail({
    from: {
      name: `USBC ${c.courtId.toUpperCase()}`,
      email: `BKECF_${c.courtId}@${host.replace('ecf.', '')}`
    },
    subject: `${c.number} ${entry.title}`,
    text: `U.S. Bankruptcy Court, ${c.court}\n\nCase name: ${c.name}\nCase number: ${c.number}\nChapter: ${c.chapter}\n\n${entry.text ?? entry.title}\n\nThe docket is at https://${host}/${c.number}`,
    category: 'primary',
    important: true,
    at
  });
}

/** Tells the creditors who are somebody in this world. What they do about it is up to them. */
export function tellCreditors(c: BankruptcyCase, about: string): void {
  const ids = [...new Set(c.schedules.creditors.map((k) => k.actorId).filter((id): id is Id => !!id))];
  if (ids.length) tryService('agency')?.stir({ actorIds: ids, about });
}

/** The case is thrown out: every creditor is back, and goes to a collector at once. */
export function revive(c: BankruptcyCase, at: Ms): void {
  for (const k of c.schedules.creditors) {
    const left = k.cents - k.receivedCents;
    if (left <= 0 || k.kind === 'tax' || k.kind === 'bill') continue;
    if (k.kind === 'debt')
      changeDebt(k.ref, { stage: 'collections', amountCents: left, nextAt: addBankingDays(at, 5, 10) });
    else
      sendToCollections({
        original: k.name,
        reference: k.basis,
        owner: c.debtor === 'company' ? 'business' : 'personal',
        amountCents: left,
        at
      });
  }
}

/** Takes money from the debtor's accounts as far as it is there. Returns what it got. */
export const collect = (debtor: Debtor, cents: Cents, merchant: string, at: Ms): Cents => {
  let left = cents;
  for (const account of fundingAccounts()) {
    if ((account.owner === 'business') !== (debtor === 'company') || left <= 0) continue;
    const taken = Math.min(left, Math.max(0, account.balanceCents));
    if (taken) take(account.id, { amountCents: taken, merchant, category: 'legal', at });
    left -= taken;
  }
  return cents - left;
};
