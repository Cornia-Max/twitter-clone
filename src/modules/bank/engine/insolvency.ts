import { clock, DAY } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { activeEmployees } from '@/world/company';
import { agreements, isOpen } from '@/world/agreements';
import { deliverEmail } from '@/world/comms';
import { record } from '@/world/journal';
import { liquidCents, money, owedCents, usd } from '@/world/money';
import { playerName } from '@/world/player';
import { openDebts } from './collections';
import { amountDue, isCreditCard } from './credit-card';
import { longDate, secureMessage } from './notice';
import { bank } from './state';
import { taxEntities, taxPosition } from './taxes';
import { dayOf } from './calendar';
import type { Cents, Ms } from '@/contracts/common';

export interface Obligation {
  name: string;
  cents: Cents;
  dueAt: Ms;
}
export interface Position {
  liquidCents: Cents;
  owedCents: Cents;
  /** Average net outflow per 30 days; 0 when more comes in than goes out. */
  burnCents: Cents;
  /** How long the money lasts at this pace. Infinity when nothing is lost. */
  runwayDays: number;
  overdue: Obligation[];
  /** Within the next 30 days. */
  upcoming: Obligation[];
}

const PER_MONTH = { day: 30.44, week: 4.35, month: 1, year: 1 / 12 };

/** Everything that has to be paid, from the places where it is really recorded. */
export function obligations(now: Ms = clock.now()): Obligation[] {
  const state = money.get();
  const list: Obligation[] = [];
  for (const account of Object.values(state.accounts))
    if (isCreditCard(account)) {
      const { minimumCents, dueAt } = amountDue(account, now);
      if (minimumCents && dueAt)
        list.push({ name: `${account.name} minimum payment`, cents: minimumCents, dueAt });
    }
  for (const loan of Object.values(bank.get().loans)) {
    if (loan.missed)
      list.push({
        name: `${loan.name}, missed payments`,
        cents: loan.missed * loan.paymentCents,
        dueAt: loan.firstMissedAt ?? now
      });
    if (loan.status === 'called')
      list.push({
        name: `${loan.name}, called in`,
        cents: -(state.accounts[loan.accountId]?.balanceCents ?? 0),
        dueAt: loan.calledAt! + 10 * DAY
      });
    else if (['current', 'late'].includes(loan.status) && loan.paymentCents)
      list.push({ name: loan.name, cents: loan.paymentCents, dueAt: loan.nextDueAt });
  }
  for (const debt of openDebts())
    list.push({ name: debt.collector, cents: debt.amountCents, dueAt: debt.since });
  for (const bill of tryService('local')?.bills() ?? [])
    if (bill.status !== 'paid') list.push({ name: bill.issuer, cents: bill.amountCents, dueAt: bill.dueAt });
  for (const a of Object.values(agreements.get().items))
    if (a.claim && isOpen(a.claim))
      list.push({ name: a.counterpartyName, cents: a.claim.amountCents, dueAt: a.claim.dueAt });
  for (const sub of Object.values(state.subscriptions))
    if (sub.status !== 'canceled')
      list.push({ name: sub.merchant, cents: sub.amountCents, dueAt: sub.nextAt });
  const payroll = activeEmployees().reduce((s, e) => s + e.salaryCents, 0) / 12;
  if (payroll) {
    const { year, month } = dayOf(now);
    list.push({ name: 'Payroll', cents: Math.round(payroll), dueAt: Date.UTC(year, month + 1, 0, 14) });
  }
  const { year } = dayOf(now);
  for (const entity of taxEntities()) {
    const last = taxPosition(entity, year - 1, now);
    if (last.owedCents > 0)
      list.push({ name: `Taxes ${year - 1}`, cents: last.owedCents, dueAt: last.dueAt });
  }
  return list.sort((a, b) => a.dueAt - b.dueAt);
}

export function financialPosition(now: Ms = clock.now()): Position {
  const { txns, accounts, subscriptions } = money.get();
  const due = obligations(now);
  const cash = liquidCents();
  // Real moves of the last 30 days, or of as long as there is anything to look at.
  const first = Math.max(
    now - 30 * DAY,
    Math.min(...Object.values(accounts).map((a) => a.openedAt), now - DAY)
  );
  let net = 0;
  for (const t of txns)
    if (
      t.at >= first &&
      t.status !== 'declined' &&
      t.category !== 'transfer' &&
      t.category !== 'loan' &&
      t.category !== 'investment'
    )
      net += t.amountCents;
  const perMonth = (-net / Math.max(DAY * 3, now - first)) * 30 * DAY;
  const fixed = Object.values(subscriptions)
    .filter((s) => s.status !== 'canceled')
    .reduce((sum, s) => sum + s.amountCents * PER_MONTH[s.interval], 0);
  const burnCents = Math.max(0, Math.round(net < 0 ? Math.max(perMonth, fixed) : 0));
  return {
    liquidCents: cash,
    owedCents: owedCents() + openDebts().reduce((s, d) => s + d.amountCents, 0),
    burnCents,
    runwayDays: burnCents ? Math.max(0, (cash / burnCents) * 30) : Infinity,
    overdue: due.filter((o) => o.dueAt < now),
    upcoming: due.filter((o) => o.dueAt >= now && o.dueAt < now + 30 * DAY)
  };
}

const sum = (list: Obligation[]): Cents => list.reduce((s, o) => s + o.cents, 0);

/**
 * 0 fine, 1 the money lasts less than two months, 2 less than two weeks or the bills of this month are not covered,
 * 3 insolvent: what is overdue cannot be paid.
 */
export function distress(p: Position): 0 | 1 | 2 | 3 {
  const overdue = sum(p.overdue);
  if (overdue > 0 && overdue > p.liquidCents) return 3;
  if (sum(p.upcoming) + overdue > p.liquidCents || p.runwayDays < 14) return 2;
  if (p.runwayDays < 60) return 1;
  return 0;
}

const list = (items: Obligation[]): string =>
  items
    .slice(0, 8)
    .map((o) => `${o.name}: ${usd(o.cents)}, due ${longDate(o.dueAt)}`)
    .join('\n');

/** Says early and plainly where this is going. Each level once, and again only after it had got better. */
export function watchSolvency(now: Ms = clock.now()): void {
  const position = financialPosition(now);
  const level = distress(position);
  const { warned } = bank.get();
  if (level < warned.level) return bank.set((s) => void (s.warned = { level, at: now }));
  if (level === warned.level) return;
  bank.set((s) => void (s.warned = { level, at: now }));
  const days = Math.floor(position.runwayDays);
  if (level === 1)
    return secureMessage({
      subject: `At this pace your money lasts ${days} more days`,
      text: `Over the last 30 days ${usd(position.burnCents)} more left your accounts than came in. You have ${usd(position.liquidCents)}. If nothing changes, that is enough for about ${days} days.\n\nWe can look at a line of credit with you while your finances still support one.`,
      at: now,
      mail: true
    });
  if (level === 2)
    return secureMessage({
      subject: 'Your upcoming payments are more than your balance',
      text: `You have ${usd(position.liquidCents)} and these payments are coming up:\n\n${list([...position.overdue, ...position.upcoming]) || `about ${usd(position.burnCents)} of regular spending a month`}\n\nPayments without cover are declined. Overdraft and returned item fees may apply.`,
      at: now,
      mail: true,
      important: true
    });
  record({
    text: `${playerName()} could no longer pay what was due: ${usd(sum(position.overdue))} overdue against ${usd(position.liquidCents)} in cash.`,
    weight: 0.6
  });
  deliverEmail({
    from: { name: 'Chase', email: 'no.reply.alerts@chase.com' },
    brand: 'chase',
    subject: 'You are past due on more than you have',
    text: `These payments are overdue and your balance of ${usd(position.liquidCents)} does not cover them:\n\n${list(position.overdue)}\n\nTalk to the people you owe before they act; most prefer a plan to a lawsuit. If you cannot see a way to pay, federal courts explain your options at https://www.uscourts.gov/bankruptcy.`,
    category: 'primary',
    important: true,
    at: now
  });
}
