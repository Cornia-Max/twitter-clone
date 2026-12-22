import { clock, DAY } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { bus } from '@/kernel/bus';
import { rng } from '@/kernel/rng';
import { tryService } from '@/kernel/services';
import { rememberActor } from '@/world/actors';
import { deliverEmail } from '@/world/comms';
import { currentCompany } from '@/world/company';
import { record } from '@/world/journal';
import { charge, usd } from '@/world/money';
import { playerName } from '@/world/player';
import { atHour, addBankingDays } from './calendar';
import { earliest } from './clockwork';
import { longDate } from './notice';
import { addScoreEvent } from './score';
import { professional, surnameOf } from './professional';
import { bank } from './state';
import type {} from '@/contracts/events';
import type { Due } from './clockwork';
import type { Actor } from '@/contracts/actors';
import type { Cents, Id, Ms } from '@/contracts/common';
import type { ChargeResult, PaySource } from '@/contracts/money';
import type { Debt } from './types';

const OPEN = ['collections', 'suit', 'judgment'];
export const isOpenDebt = (debt: Debt): boolean => OPEN.includes(debt.stage);
export const openDebts = (): Debt[] => Object.values(bank.get().debts).filter(isOpenDebt);

export const changeDebt = (id: Id, patch: Partial<Debt>): void =>
  bank.set((s) => {
    if (s.debts[id]) Object.assign(s.debts[id], patch);
  });

/** The person at the agency who got this file. Invented, like the agency. */
function collectorFor(debtId: Id): { actor: Actor; agency: string } {
  const person = professional(`collector:${debtId}`);
  const surname = surnameOf(person.name);
  const agency = `${surname} ${rng(debtId).pick(['Recovery Group', 'Receivables', 'Credit Services'])}`;
  const domain = `${agency.toLowerCase().replace(/[^a-z]/g, '')}.com`;
  return {
    agency,
    actor: rememberActor({
      ...person,
      occupation: `debt collector at ${agency}`,
      headline: `Works overdue accounts for ${agency}. Paid by what comes in.`,
      voice: 'polite, persistent, by the script; always steers back to a date and an amount',
      handles: { email: `accounts@${domain}`, phone: person.handles.phone }
    })
  };
}

/** Whether an agency has this household bill, and asks for the money instead of whoever sent it. */
export const isWithAgency = (billId: Id): boolean =>
  Object.values(bank.get().debts).some((debt) => debt.billId === billId);

const debtor = (owner: Debt['owner']): string =>
  owner === 'business' ? (currentCompany()?.legalName ?? playerName()) : playerName();

function letter(debt: Debt, subject: string, text: string, at: Ms): void {
  deliverEmail({
    from: {
      name: debt.collector,
      email: `accounts@${debt.collector.toLowerCase().replace(/[^a-z]/g, '')}.com`
    },
    actorId: debt.collectorId,
    subject,
    text: `${debtor(debt.owner)}\n\nReference: ${debt.id.slice(-8).toUpperCase()}\nOriginal creditor: ${debt.original}\nAccount: ${debt.reference}\nAmount due: ${usd(debt.amountCents)}\n\n${text}\n\nYou can pay through your bank's bill pay: we are listed there with this reference.\n\n${debt.collector}\nThis is an attempt to collect a debt. Any information obtained will be used for that purpose.`,
    category: 'primary',
    important: true,
    provenance: 'fictional',
    at
  });
}

export function sendToCollections(input: {
  original: string;
  reference: string;
  owner: Debt['owner'];
  amountCents: Cents;
  billId?: Id;
  at: Ms;
}): Debt {
  const id = newId('debt');
  const { actor, agency } = collectorFor(id);
  const debt: Debt = {
    id,
    original: input.original,
    reference: input.reference,
    billId: input.billId,
    owner: input.owner,
    amountCents: input.amountCents,
    collectorId: actor.id,
    collector: agency,
    since: input.at,
    stage: 'collections',
    step: 0,
    nextAt: atHour(addBankingDays(input.at, 6), 10)
  };
  bank.set((s) => void (s.debts[id] = debt));
  if (input.owner === 'personal')
    addScoreEvent({
      at: input.at,
      kind: 'collection',
      text: `${agency} reported a debt to ${input.original}`
    });
  return debt;
}

/** What a collector does with a file, step by step. What they agree to in between is their own decision. */
function work(debt: Debt, at: Ms): void {
  const call = (situation: string): void => {
    // Nobody rings about something that was due while the world was closed.
    if (clock.now() - at < DAY / 4) tryService('calls')?.ring({ actorId: debt.collectorId, situation });
  };
  const about = `${debtor(debt.owner)} owes ${usd(debt.amountCents)}, originally to ${debt.original} (${debt.reference}), since ${longDate(debt.since)}.`;
  switch (debt.step) {
    case 0:
      letter(
        debt,
        `Your account with ${debt.original}`,
        `Your account was assigned to us for collection. If you dispute the debt or any part of it in writing by ${longDate(at + 30 * DAY)}, we will send you verification. If you do not, we will assume it is valid.`,
        at
      );
      return changeDebt(debt.id, { step: 1, nextAt: atHour(at + 12 * DAY, 11) });
    case 1:
    case 2:
      call(
        `You call about a debt. ${about} You want a payment date today, or an amount they can manage every month. You may settle for less if they can pay at once; note what is agreed.`
      );
      return changeDebt(debt.id, { step: debt.step + 1, nextAt: atHour(at + 18 * DAY, 14) });
    case 3:
      letter(
        debt,
        'Final notice before legal action',
        `We have not received payment or a proposal from you. Without either by ${longDate(at + 21 * DAY)}, we will recommend that a lawsuit is filed to collect the full amount plus costs.`,
        at
      );
      return changeDebt(debt.id, { step: 4, nextAt: atHour(at + 21 * DAY, 9) });
    default: {
      const law = tryService('law');
      if (!law) return changeDebt(debt.id, { stage: 'suit', step: 5, nextAt: Infinity });
      const suit = law.open({
        kind: 'civil',
        actorId: debt.collectorId,
        cause: 'unpaid debt',
        facts: about,
        demandCents: debt.amountCents,
        playerIs: 'defendant',
        companyId: debt.owner === 'business' ? currentCompany()?.id : undefined,
        immediately: true,
        at
      });
      changeDebt(debt.id, { stage: 'suit', step: 5, nextAt: Infinity, caseId: suit.id });
      record({
        text: `${debt.collector} sued ${debtor(debt.owner)} over ${usd(debt.amountCents)} owed to ${debt.original}.`,
        who: [debt.collectorId],
        weight: 0.6,
        at
      });
    }
  }
}

export function payDebt(id: Id, source: PaySource, at?: Ms): ChargeResult {
  const debt = bank.get().debts[id];
  if (!debt || !isOpenDebt(debt))
    return { ok: false, reason: 'not_found', message: 'This debt is no longer open.' };
  const amountCents = debt.settleForCents ?? debt.amountCents;
  const result = charge({
    source,
    amountCents,
    merchant: debt.collector,
    memo: `Reference ${id.slice(-8).toUpperCase()}`,
    category: 'loan',
    ref: `debt:${id}`,
    at
  });
  if (result.ok) {
    changeDebt(id, {
      stage: debt.settleForCents ? 'settled' : 'paid',
      closedAt: result.txn.at,
      nextAt: Infinity
    });
    if (debt.billId) tryService('local')?.close(debt.billId, 'paid', result.txn.at);
    letter(
      debt,
      'Paid in full',
      `We received ${usd(amountCents)}. The account is closed and nothing more is owed.`,
      result.txn.at
    );
  }
  return result;
}

export function payPartOfDebt(id: Id, amountCents: Cents): void {
  const debt = bank.get().debts[id];
  if (!debt) return;
  const left = debt.amountCents - amountCents;
  changeDebt(id, left > 0 ? { amountCents: left } : { amountCents: 0, stage: 'paid', closedAt: clock.now() });
}

export function collectionsPart(): Due | null {
  return earliest(
    Object.values(bank.get().debts)
      .filter((d) => isOpenDebt(d) && Number.isFinite(d.nextAt) && d.nextAt > 0)
      .map((debt) => ({ at: debt.nextAt, run: () => work(debt, debt.nextAt) }))
  );
}

/** What the household did not pay goes to an agency in the end. Paying the company itself still closes the file. */
export const watchBills = (): (() => void) =>
  bus.on('bill.changed', ({ bill }) => {
    if (bill.status === 'collections' && !isWithAgency(bill.id))
      sendToCollections({
        original: bill.issuer,
        reference: `account ${bill.account}`,
        owner: 'personal',
        amountCents: bill.amountCents,
        billId: bill.id,
        at: clock.now()
      });
    const debt = bill.status === 'paid' && openDebts().find(({ billId }) => billId === bill.id);
    if (debt) changeDebt(debt.id, { stage: 'paid', closedAt: bill.paidAt ?? clock.now(), nextAt: Infinity });
  });

/** The court has spoken. Collecting the judgment is the court's and the law module's business from here on. */
export const watchSuits = (): (() => void) =>
  bus.on('case.changed', ({ case: suit, event }) => {
    if (event !== 'closed') return;
    const debt = Object.values(bank.get().debts).find((d) => d.caseId === suit.id);
    if (!debt || !isOpenDebt(debt)) return;
    const result = suit.outcome?.result;
    if (result === 'won' || result === 'dismissed')
      changeDebt(debt.id, { stage: 'settled', closedAt: clock.now() });
    else if (result === 'settled') changeDebt(debt.id, { stage: 'settled', closedAt: clock.now() });
    else {
      changeDebt(debt.id, { stage: 'judgment', amountCents: suit.outcome?.amountCents ?? debt.amountCents });
      if (debt.owner === 'personal')
        addScoreEvent({ at: clock.now(), kind: 'judgment', text: `Judgment for ${debt.collector}` });
    }
  });
