import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { receivingAccount } from '@/world/agreements';
import { noteAbout } from '@/world/actors';
import { record } from '@/world/journal';
import { charge, credit, usd } from '@/world/money';
import { playerName } from '@/world/player';
import { affect, book, cashOf, levelsNow, runwayOf } from './books';
import { giveOrder, titleOf } from './talk';
import { edit, FINANCE, getFirm, logged, ownersPart, parentFor, runs, whoLeads } from './state';
import type { Cents, Id } from '@/contracts/common';
import type { MoneyAccount, PaySource } from '@/contracts/money';
import type { Firm } from './state';

export type Moved = { ok: true } | { ok: false; message: string };
const no = (message: string): Moved => ({ ok: false, message });

/** The owner puts money into the company. What belongs to another company gets it from there, never from the player. */
export function payIn(firmId: Id, source: PaySource | null, cents: Cents): Moved {
  const firm = getFirm(firmId);
  if (!firm?.business || !runs(firmId)) return no('You no longer decide there.');
  if (!Number.isFinite(cents) || cents < 100) return no('Enter an amount.');
  const parent = parentFor(firm);
  if (parent) {
    if (
      !book(parent.companyId, { cents: -Math.round(cents), what: `Money for ${firm.name}`, kind: 'capital' })
    )
      return no(`${parent.name} does not have that much.`);
  } else if (!source) return no('Choose where it comes from.');
  const paid =
    parent || !source
      ? ({ ok: true } as const)
      : charge({
          source,
          amountCents: cents,
          merchant: firm.name,
          memo: 'Capital contribution',
          category: 'investment',
          ref: `hq:${firmId}`
        });
  if (!paid.ok) return no(paid.message);
  book(firmId, {
    cents: Math.round(cents),
    what: `Paid in by ${parent?.name ?? playerName()}`,
    kind: 'capital'
  });
  const weeks = weight(firm, cents);
  if (weeks > 2)
    affect(firmId, {
      on: 'mood',
      by: Math.min(0.06, weeks / 200),
      rampDays: 3,
      fadeDays: 90,
      why: 'The owner put money in'
    });
  logged(firmId, playerName(), `Paid in ${usd(cents)}${parent ? ` from ${parent.name}` : ''}`);
  record({
    text: `${parent?.name ?? playerName()} put ${usd(cents)} into ${firm.name}.`,
    who: [firmId],
    weight: 0.3,
    mine: true
  });
  return { ok: true };
}

/** How many weeks of the company's spending an amount is. */
const weight = (firm: Firm, cents: Cents): number => {
  const levels = levelsNow(firm);
  const month = levels ? levels.variable + levels.payroll + levels.other : 0;
  return month ? (cents / month) * 4.3 : 0;
};

/** What a dividend would mean, before anybody signs it. */
export function dividendPreview(
  firm: Firm,
  cents: Cents
): { mine: Cents; others: Cents; monthsLeft: number } {
  const mine = Math.round(cents * ownersPart(firm));
  const levels = levelsNow(firm);
  const costs = levels ? levels.variable + levels.payroll + levels.other : 0;
  return { mine, others: cents - mine, monthsLeft: costs ? ((cashOf(firm) ?? 0) - cents) / costs : Infinity };
}

/** Money leaves the company for its owners, everybody by their part. */
export function payOut(firmId: Id, cents: Cents, account?: MoneyAccount): Moved {
  const firm = getFirm(firmId);
  if (!firm?.business || !runs(firmId)) return no('You no longer decide there.');
  if (!Number.isFinite(cents) || cents < 100) return no('Enter an amount.');
  const parent = parentFor(firm);
  const to = parent ? undefined : (account ?? receivingAccount({}));
  if (!parent && to?.status !== 'active')
    return no('Open a bank account first. There is nowhere to send it.');
  const { mine, others, monthsLeft } = dividendPreview(firm, Math.round(cents));
  if (!book(firmId, { cents: -Math.round(cents), what: 'Dividend', kind: 'dividend' }))
    return no(`${firm.name} has ${usd(cashOf(firm) ?? 0)}.`);
  if (parent) book(parent.companyId, { cents: mine, what: `Dividend from ${firm.name}`, kind: 'dividend' });
  if (to)
    credit({
      accountId: to.id,
      amountCents: mine,
      merchant: firm.name,
      memo: others ? `Dividend, ${(ownersPart(firm) * 100).toFixed(1)}%` : 'Dividend',
      category: 'income',
      ref: `hq:${firmId}`
    });
  logged(firmId, playerName(), `Paid out ${usd(cents)}`);
  const thin = monthsLeft < 3;
  record({
    text: `${parent?.name ?? playerName()} took ${usd(cents)} out of ${firm.name} as a dividend${thin ? `, which leaves it with money for ${Math.max(0, monthsLeft).toFixed(1)} months of costs` : ''}.`,
    who: [firmId, ...(whoLeads(firm, FINANCE) ? [whoLeads(firm, FINANCE)!.id] : [])],
    weight: thin ? 0.5 : 0.25,
    mine: true
  });
  if (thin) {
    affect(firmId, {
      on: 'mood',
      by: -0.12,
      rampDays: 6,
      fadeDays: 120,
      why: 'The owner took out money the company needs'
    });
    const lead = whoLeads(firm, FINANCE);
    if (lead) noteAbout(lead.id, `The owner took ${usd(cents)} out and left us short.`, -15);
  }
  return { ok: true };
}

/** A monthly budget by department or purpose. The difference to the last one is what changes the costs. */
export function setBudget(firmId: Id, name: string, cents: Cents): void {
  const firm = getFirm(firmId);
  if (!firm || !runs(firmId) || !name.trim() || !Number.isFinite(cents)) return;
  const next = Math.max(0, Math.round(cents));
  const before = firm.budgets.find((b) => b.name === name)?.cents;
  if (before === next) return;
  edit(firmId, (f) => {
    f.budgets = [...f.budgets.filter((b) => b.name !== name), ...(next ? [{ name, cents: next }] : [])];
  });
  const change = next - (before ?? 0);
  if (firm.kind === 'held')
    affect(firmId, {
      on: 'spend',
      by: change,
      rampDays: 14,
      why: `${name} budget set to ${usd(next)} a month`
    });
  logged(firmId, playerName(), `${name} budget: ${usd(next)} a month${before ? `, was ${usd(before)}` : ''}`);
  // What the money does is up to the people who spend it: they say so, and it takes effect as a piece of work.
  if (firm.kind === 'held' && Math.abs(change) > 0)
    giveOrder(
      firmId,
      `The ${name} budget is ${usd(next)} a month from now on${before ? ` instead of ${usd(before)}` : ''}. Tell me what you will do with it, or without it.`,
      { title: `${name} budget` }
    );
}

/** Closing or settling an incident. What to do about it is an order like any other. */
export function handleIncident(firmId: Id, incidentId: Id, text: string): void {
  const firm = getFirm(firmId);
  const incident = firm?.incidents.find(({ id }) => id === incidentId);
  if (!firm || !incident || !runs(firmId)) return;
  const thread = giveOrder(firmId, `About the incident "${incident.title}": ${text}`, {
    title: titleOf(incident.title)
  });
  edit(firmId, (f) => {
    const i = f.incidents.find(({ id }) => id === incidentId);
    if (i && thread) i.threadId = thread.id;
  });
}
export function resolveIncident(firmId: Id, incidentId: Id): void {
  if (!runs(firmId)) return;
  edit(firmId, (f) => {
    const i = f.incidents.find(({ id }) => id === incidentId);
    if (!i) return;
    i.status = 'resolved';
    f.log.unshift({
      id: newId('log'),
      at: clock.now(),
      by: playerName(),
      what: `Closed incident: ${i.title}`
    });
  });
}

export const isShort = (firm: Firm): boolean => runwayOf(firm) < 3 || (cashOf(firm) ?? 1) < 0;
