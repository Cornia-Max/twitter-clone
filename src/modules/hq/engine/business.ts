import { DAY } from '@/kernel/clock';
import { clamp } from '@/kernel/rng';
import type { Business, Effect, LedgerEntry, Lever } from '@/contracts/hq';
import type { Cents, Ms } from '@/contracts/common';

/**
 * A company as a function of time. Levels are closed form; only cash is a sum, over days that start at the same moment
 * for every reader, so that looking often, rarely or after a year away gives the same money.
 */

const MONTH_DAYS = 365.25 / 12;
/** Where the growth of any grown-up company settles, per month, and how many months that takes. */
const LONG_RUN = 0.003;
const SETTLES = 14;
/** What a full point of reputation or mood does to growth per month. */
const PULL: Partial<Record<Lever, number>> = { growth: 1, reputation: 0.25, mood: 0.05 };
export const NEUTRAL = 0.6;

export function weightAt({ at, rampDays, fadeDays }: Effect, t: Ms): number {
  const d = (t - at) / DAY;
  if (d <= 0) return 0;
  if (d < rampDays) return d / rampDays;
  return fadeDays ? 0.5 ** ((d - rampDays) / fadeDays) : 1;
}

/** Days of full effect so far. */
function felt({ at, rampDays, fadeDays }: Effect, t: Ms): number {
  const d = (t - at) / DAY;
  if (d <= 0) return 0;
  if (d < rampDays) return (d * d) / (2 * rampDays);
  const after = d - rampDays;
  return rampDays / 2 + (fadeDays ? (fadeDays / Math.LN2) * (1 - 0.5 ** (after / fadeDays)) : after);
}

function trend(b: Business, t: Ms): number {
  const months = (t - b.growthFrom) / DAY / MONTH_DAYS;
  return LONG_RUN * months + (b.growth - LONG_RUN) * SETTLES * (1 - Math.exp(-months / SETTLES));
}

export interface Levels {
  /** All per month. */
  revenue: number;
  variable: number;
  payroll: number;
  other: number;
  profit: number;
  customers: number;
  headcount: number;
  reputation: number;
  mood: number;
}

export function levelsAt(b: Business, effects: readonly Effect[], t: Ms): Levels {
  let log = trend(b, t) - trend(b, b.at);
  const off = NEUTRAL * ((PULL.reputation ?? 0) + (PULL.mood ?? 0));
  log +=
    ((b.reputation * (PULL.reputation ?? 0) + b.mood * (PULL.mood ?? 0) - off) * (t - b.at)) /
    DAY /
    MONTH_DAYS;
  const factor = { revenue: 1, customers: 1, costs: 1 };
  const sum = { reputation: b.reputation, mood: b.mood, payroll: 0, spend: 0, people: 0 };
  for (const e of effects) {
    const w = weightAt(e, t);
    const pull = PULL[e.on];
    if (pull) log += (pull * e.by * (felt(e, t) - felt(e, b.at))) / MONTH_DAYS;
    if (!w) continue;
    if (e.on === 'revenue' || e.on === 'customers' || e.on === 'costs')
      factor[e.on] *= Math.max(0.01, 1 + e.by * w);
    else if (e.on !== 'growth') sum[e.on] += e.by * w;
  }
  const growth = b.flat ? 1 : Math.exp(log);
  if (b.flat) factor.revenue = factor.customers = 1;
  const revenue = b.revenueCents * growth * factor.customers * factor.revenue;
  const headcount = Math.max(0, b.headcount + sum.people);
  const variable = revenue * b.variable * factor.costs;
  const pay = Math.max(0, b.payrollCents + sum.payroll);
  const payroll = b.headcount ? (pay * headcount) / b.headcount : pay;
  const other = Math.max(0, b.fixedCents * factor.costs + sum.spend);
  return {
    revenue,
    variable,
    payroll,
    other,
    profit: revenue - variable - payroll - other,
    customers: b.flat ? 0 : b.customers * growth * factor.customers,
    headcount,
    reputation: clamp(sum.reputation, 0, 1),
    mood: clamp(sum.mood, 0, 1)
  };
}

export interface Statement {
  revenueCents: Cents;
  variableCents: Cents;
  payrollCents: Cents;
  otherCents: Cents;
}
const EMPTY = { revenue: 0, variable: 0, payroll: 0, other: 0 };

/** Sums from the start of the books to `t`. Whole days are cut at the same places whoever asks. */
function sums(b: Business, effects: readonly Effect[], t: Ms, stops: Ms[] = []): (typeof EMPTY)[] {
  const ends = [...stops, t].map((at) => Math.max(at, b.at));
  const out: (typeof EMPTY)[] = [];
  const run = { ...EMPTY };
  const part = (from: Ms, to: Ms): typeof EMPTY => {
    const l = levelsAt(b, effects, (from + to) / 2);
    const share = (to - from) / DAY / MONTH_DAYS;
    return {
      revenue: l.revenue * share,
      variable: l.variable * share,
      payroll: l.payroll * share,
      other: l.other * share
    };
  };
  let day = b.at;
  for (const end of ends) {
    while (day + DAY <= end) {
      const p = part(day, day + DAY);
      for (const key of Object.keys(run) as (keyof typeof run)[]) run[key] += p[key];
      day += DAY;
    }
    const rest = end > day ? part(day, end) : EMPTY;
    out.push({
      revenue: run.revenue + rest.revenue,
      variable: run.variable + rest.variable,
      payroll: run.payroll + rest.payroll,
      other: run.other + rest.other
    });
  }
  return out;
}

/** What came in and went out between two moments, one-off entries aside. */
export function statement(b: Business, effects: readonly Effect[], from: Ms, to: Ms): Statement {
  const [a, z] = sums(b, effects, to, [from]);
  return {
    revenueCents: Math.round(z.revenue - a.revenue),
    variableCents: Math.round(z.variable - a.variable),
    payrollCents: Math.round(z.payroll - a.payroll),
    otherCents: Math.round(z.other - a.other)
  };
}

/** Money in the company's accounts at each of these moments, oldest first. */
export function cashSeries(
  b: Business,
  effects: readonly Effect[],
  ledger: readonly LedgerEntry[],
  times: Ms[]
): Cents[] {
  if (!times.length) return [];
  const all = sums(b, effects, times[times.length - 1], times.slice(0, -1));
  return times.map((t, i) => {
    const { revenue, variable, payroll, other } = all[i];
    const booked = ledger.reduce((sum, e) => sum + (e.at > b.at && e.at <= t ? e.cents : 0), 0);
    return Math.round(b.cashCents + revenue - variable - payroll - other) + booked;
  });
}
export const cashAt = (
  b: Business,
  effects: readonly Effect[],
  ledger: readonly LedgerEntry[],
  t: Ms
): Cents => cashSeries(b, effects, ledger, [t])[0];

/** How long the money lasts at today's pace. Infinity while it makes money. */
export function runwayMonths(cash: Cents, { profit }: Levels): number {
  return profit >= 0 ? Infinity : Math.max(0, cash / -profit);
}

const isOver = (e: Effect, t: Ms): boolean => !!e.fadeDays && t > e.at && weightAt(e, t) < 0.004;
const hasLanded = (e: Effect, t: Ms): boolean => !e.fadeDays && (t - e.at) / DAY >= e.rampDays;

/**
 * The same company with its books opened at `t` instead: what has come to an end or to stay is folded into the opening
 * numbers, and nothing after `t` changes.
 */
export function rebase(
  b: Business,
  effects: readonly Effect[],
  ledger: readonly LedgerEntry[],
  t: Ms
): { business: Business; effects: Effect[] } {
  const rest = effects.filter((e) => !isOver(e, t) && !hasLanded(e, t));
  const landed = effects.filter((e) => hasLanded(e, t));
  const now = levelsAt(b, effects, t);
  const still = { revenue: 1, customers: 1, costs: 1 };
  for (const e of rest)
    if (e.on === 'costs' || (!b.flat && (e.on === 'revenue' || e.on === 'customers')))
      still[e.on] *= Math.max(0.01, 1 + e.by * weightAt(e, t));
  const total = (on: Lever): number => landed.reduce((sum, e) => sum + (e.on === on ? e.by : 0), 0);
  const costs = landed.reduce((f, e) => (e.on === 'costs' ? f * Math.max(0.01, 1 + e.by) : f), 1);
  const headcount = b.headcount + total('people');
  const pay = Math.max(0, b.payrollCents + total('payroll'));
  // Lasting changes of growth stay effects: what they add does not settle down with the rest of the trend.
  const lasting = landed.filter(({ on }) => on === 'growth');
  return {
    business: {
      ...b,
      at: t,
      revenueCents: now.revenue / still.revenue / still.customers,
      customers: b.flat ? b.customers : now.customers / still.customers,
      headcount,
      payrollCents: b.headcount ? (pay * headcount) / b.headcount : pay,
      variable: b.variable * costs,
      fixedCents: b.fixedCents * costs + total('spend'),
      cashCents: cashAt(b, effects, ledger, t),
      reputation: b.reputation + total('reputation'),
      mood: b.mood + total('mood')
    },
    effects: [...lasting, ...rest]
  };
}
