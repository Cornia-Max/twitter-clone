import { clock, DAY } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { clamp } from '@/kernel/rng';
import { activeEmployees, companies } from '@/world/company';
import { belongingTo, holdings } from '@/world/holdings';
import { money, usd } from '@/world/money';
import { cashAt, cashSeries, levelsAt, rebase, runwayMonths, statement } from './business';
import { edit, getFirm, hq } from './state';
import type { Cents, Id, Ms } from '@/contracts/common';
import type { Effect, LedgerEntry, Lever, MonthClose } from '@/contracts/hq';
import type { MoneyAccount, Txn } from '@/contracts/money';
import type { Levels } from './business';
import type { Firm } from './state';

/* ------------------------------------------------- the player's own company ---------------------------------------- */

const businessAccounts = (accounts = money.get().accounts): MoneyAccount[] =>
  Object.values(accounts).filter(
    ({ owner, kind, status }) => owner === 'business' && kind !== 'loan' && status !== 'closed'
  );

/** The bank accounts of the player's start-up. Only one company at a time banks in this world. */
export const accountsOf = (firm: Firm, state = companies.get()): MoneyAccount[] =>
  firm.kind === 'own' && state.currentId === firm.id ? businessAccounts() : [];

const REVENUE: Txn['category'][] = ['sales', 'payout', 'income'];
const moved = (t: Txn): boolean => t.category !== 'transfer' && t.category !== 'investment';

/** What the bank says went in and out: a start-up of the player is never estimated. */
function bankMonth(ids: Set<Id>, txns: readonly Txn[], from: Ms, to: Ms, cash: Cents): MonthClose {
  let [revenue, variable, payroll, other, oneOff] = [0, 0, 0, 0, 0];
  for (const t of txns) {
    if (t.at < from || t.at >= to || !ids.has(t.accountId) || t.status === 'declined') continue;
    if (!moved(t)) oneOff += t.amountCents;
    else if (REVENUE.includes(t.category)) revenue += t.amountCents;
    else if (t.category === 'payroll') payroll -= t.amountCents;
    else if (t.category === 'compute' || t.category === 'hosting') variable -= t.amountCents;
    else other -= t.amountCents;
  }
  return {
    from,
    to,
    revenueCents: revenue,
    variableCents: variable,
    payrollCents: payroll,
    otherCents: other,
    oneOffCents: oneOff,
    cashCents: cash,
    customers: 0,
    headcount: activeEmployees().length,
    reputation: 0,
    mood: 0
  };
}

/* ----------------------------------------------------- any company ------------------------------------------------ */

export function levelsNow(firm: Firm, at: Ms = clock.now()): Levels | null {
  if (firm.kind === 'own') {
    const month = periodOf(firm, at - 30 * DAY, at);
    if (!month) return null;
    const team = activeEmployees();
    const profit = month.revenueCents - month.variableCents - month.payrollCents - month.otherCents;
    return {
      revenue: month.revenueCents,
      variable: month.variableCents,
      payroll: month.payrollCents,
      other: month.otherCents,
      profit,
      customers: 0,
      headcount: team.length,
      reputation: 0.5,
      mood: team.length ? team.reduce((sum, e) => sum + e.morale, 0) / team.length : 0.5
    };
  }
  return firm.business && levelsAt(firm.business, firm.effects, at);
}

export function cashOf(firm: Firm, at: Ms = clock.now()): Cents | null {
  if (firm.kind === 'own') {
    const accounts = accountsOf(firm);
    return accounts.length ? accounts.reduce((sum, a) => sum + a.balanceCents, 0) : null;
  }
  return firm.business && cashAt(firm.business, firm.effects, firm.ledger, at);
}

export function cashCurve(firm: Firm, times: Ms[]): Cents[] {
  if (firm.kind === 'own') {
    const ids = new Set(accountsOf(firm).map(({ id }) => id));
    if (!ids.size) return [];
    const txns = money.get().txns.filter((t) => ids.has(t.accountId) && t.status !== 'declined');
    const now = cashOf(firm) ?? 0;
    return times.map((at) => txns.reduce((sum, t) => (t.at > at ? sum - t.amountCents : sum), now));
  }
  return firm.business ? cashSeries(firm.business, firm.effects, firm.ledger, times) : [];
}

export function periodOf(firm: Firm, from: Ms, to: Ms): MonthClose | null {
  if (firm.kind === 'own') {
    const ids = new Set(accountsOf(firm).map(({ id }) => id));
    return ids.size ? bankMonth(ids, money.get().txns, from, to, cashCurve(firm, [to])[0]) : null;
  }
  if (!firm.business) return null;
  const start = Math.max(from, firm.business.at);
  const s = statement(firm.business, firm.effects, start, to);
  const at = levelsAt(firm.business, firm.effects, to);
  return {
    from: start,
    to,
    ...s,
    oneOffCents: firm.ledger.reduce((sum, e) => sum + (e.at > start && e.at <= to ? e.cents : 0), 0),
    cashCents: cashOf(firm, to) ?? 0,
    customers: Math.round(at.customers),
    headcount: Math.round(at.headcount),
    reputation: at.reputation,
    mood: at.mood
  };
}

/** The first days of a chair are no month: next to a whole one they look like a crash or a miracle. */
export const comparable = (a: Pick<MonthClose, 'from' | 'to'>, b: Pick<MonthClose, 'from' | 'to'>): boolean =>
  Math.min(a.to - a.from, b.to - b.from) > 0.85 * Math.max(a.to - a.from, b.to - b.from);

export const profitOf = (m: MonthClose): Cents =>
  m.revenueCents - m.variableCents - m.payrollCents - m.otherCents;

export function runwayOf(firm: Firm): number {
  const [levels, cash] = [levelsNow(firm), cashOf(firm)];
  return levels && cash !== null ? runwayMonths(cash, levels) : Infinity;
}

/**
 * Money that moves once. Paying out fails when it is not there, unless it is `owed` already (severance, a judgment).
 * For the player's own company use the bank.
 */
export function book(firmId: Id, entry: Omit<LedgerEntry, 'id' | 'at'> & { at?: Ms }, owed = false): boolean {
  const firm = getFirm(firmId);
  if (!firm?.business || !Number.isFinite(entry.cents)) return false;
  // Nothing can be booked into a month whose books are closed.
  const at = Math.max(entry.at ?? clock.now(), firm.business.at + 1);
  const cents = Math.round(entry.cents);
  if (cents < 0 && !owed && (cashOf(firm, Math.max(at, clock.now())) ?? 0) + cents < 0) return false;
  edit(firmId, (f) => void f.ledger.push({ ...entry, cents, at, id: newId('led') }));
  return true;
}

/** No single event may do more than this. */
const MOST: Record<Lever, number> = {
  revenue: 0.6,
  customers: 0.6,
  costs: 0.5,
  growth: 0.12,
  reputation: 0.45,
  mood: 0.45,
  payroll: Infinity,
  spend: Infinity,
  people: Infinity
};

const DEMAND: Lever[] = ['revenue', 'customers', 'growth'];

export function affect(firmId: Id, input: Omit<Effect, 'id' | 'at'> & { at?: Ms }): void {
  const firm = getFirm(firmId);
  const why = input.why.trim();
  if (!firm?.business || !Number.isFinite(input.by) || !input.by) return;
  if (firm.business.flat && DEMAND.includes(input.on)) return;
  const most = MOST[input.on];
  const effect: Effect = {
    ...input,
    id: newId('eff'),
    at: Math.max(input.at ?? clock.now(), firm.business.at + 1),
    by: clamp(input.by, -most, most),
    rampDays: clamp(input.rampDays, 0, 120),
    ...(input.fadeDays && { fadeDays: clamp(input.fadeDays, 1, 720) }),
    why
  };
  edit(firmId, (f) => void f.effects.push(effect));
}

/**
 * What users of a company do there. With a model as the product the demand for it stands still, from the first day of
 * the month that is not closed yet. A small business bought with its accounts sells what those say, whatever it runs on.
 */
export function setPlatform(firmId: Id, platform: Firm['platform']): void {
  edit(firmId, (f) => {
    f.platform = platform;
    const flat = platform === 'ai' && !holdings.get().items[firmId]?.business;
    if (f.kind !== 'held' || !f.business || !!f.business.flat === flat) return;
    const next = rebase(f.business, f.effects, f.ledger, Math.max(f.months.at(-1)?.to ?? 0, f.business.at));
    f.business = { ...next.business, flat };
    f.effects = flat ? next.effects.filter(({ on }) => !DEMAND.includes(on)) : next.effects;
  });
}

/** Changes the size of the staff together with what it costs. */
export const changeHeads = (firmId: Id, by: number, why: string, at?: Ms): void =>
  affect(firmId, { on: 'people', by, rampDays: 0, why, at });

/** Closes a month: its numbers are frozen, and the books go on from there when they have become long. */
export function closeMonth(firm: Firm, from: Ms, to: Ms): MonthClose | null {
  const month = periodOf(firm, from, to);
  if (!month) return null;
  edit(firm.id, (f) => {
    f.months = [...f.months.filter((m) => m.to !== to), month].slice(-60);
    if (!f.business || f.effects.length < 60) return;
    const next = rebase(f.business, f.effects, f.ledger, to);
    f.business = next.business;
    f.effects = next.effects;
  });
  return month;
}

/** First moments of the months after the one `at` lies in, in the player's calendar. */
export function nextMonth(at: Ms): Ms {
  const date = new Date(at);
  return new Date(date.getFullYear(), date.getMonth() + 1, 1).getTime();
}
export const startOfMonth = (at: Ms): Ms => {
  const date = new Date(at);
  return new Date(date.getFullYear(), date.getMonth(), 1).getTime();
};

/* ----------------------------------------------------- for prompts ------------------------------------------------ */

const round = (cents: number): string => usd(Math.round(cents / 100) * 100, { compact: true });

/** The numbers as somebody inside would know them, in a line or two. */
export function numbersLine(firm: Firm): string {
  const [levels, cash] = [levelsNow(firm), cashOf(firm)];
  if (!levels) return 'Nobody has numbers yet.';
  const runway = runwayOf(firm);
  return [
    `Per month: revenue ${round(levels.revenue)}, costs ${round(levels.variable + levels.payroll + levels.other)}, result ${round(levels.profit)}.`,
    cash !== null && `Cash ${round(cash)}${runway < 48 ? `, enough for ${runway.toFixed(0)} months` : ''}.`,
    levels.customers >= 1 &&
      `${Math.round(levels.customers).toLocaleString('en-US')} ${firm.about.unit}, ${Math.round(levels.headcount).toLocaleString('en-US')} staff.`,
    firm.business?.flat &&
      `${Math.round(levels.headcount).toLocaleString('en-US')} staff. How many people use the model and what that earns is not measured: revenue is the last known figure and does not move.`,
    firm.kind === 'held' &&
      `Reputation ${Math.round(levels.reputation * 100)}/100, mood of the staff ${Math.round(levels.mood * 100)}/100.`
  ]
    .filter(Boolean)
    .join(' ');
}

export interface GroupPart {
  firm: Firm;
  share: number;
  revenueCents: Cents;
  resultCents: Cents;
  cashCents: Cents;
}
/** What the companies that belong to this one earn and have, each by its own books. */
export function groupOf(firm: Firm): { parts: GroupPart[]; total: Omit<GroupPart, 'firm' | 'share'> } | null {
  const parts = belongingTo(firm.id).flatMap(({ companyId, parent }): GroupPart[] => {
    const one = getFirm(companyId);
    const levels = one && !one.endedAt ? levelsNow(one) : null;
    return one && levels
      ? [
          {
            firm: one,
            share: parent!.share,
            revenueCents: levels.revenue,
            resultCents: levels.profit,
            cashCents: cashOf(one) ?? 0
          }
        ]
      : [];
  });
  const own = levelsNow(firm);
  if (!parts.length || !own) return null;
  const sum = (key: 'revenueCents' | 'resultCents' | 'cashCents'): Cents =>
    parts.reduce((all, one) => all + one[key], 0);
  return {
    parts,
    total: {
      revenueCents: own.revenue + sum('revenueCents'),
      resultCents: own.profit + sum('resultCents'),
      cashCents: (cashOf(firm) ?? 0) + sum('cashCents')
    }
  };
}

/** The same for people inside, in one line. */
export function groupLine(firm: Firm): string {
  const group = groupOf(firm);
  if (!group) return '';
  return `It owns ${group.parts
    .map(
      ({ firm: one, share, revenueCents, resultCents, cashCents }) =>
        `${one.name} (${Math.round(share * 100)}%: revenue ${round(revenueCents)} a month, result ${round(resultCents)}, cash ${round(cashCents)})`
    )
    .join(
      ', '
    )}. All together: revenue ${round(group.total.revenueCents)} a month, result ${round(group.total.resultCents)}, cash ${round(group.total.cashCents)}.`;
}

/** Re-renders whoever shows numbers of a company when its books or its bank accounts change. */
export function useBooks(firm: Firm): void {
  hq.use((s) => s.firms[firm.id]);
  money.use((s) => (firm.kind === 'own' ? s.txns : null));
}
