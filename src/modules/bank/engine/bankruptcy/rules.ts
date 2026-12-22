import { clamp } from '@/kernel/rng';
import type { Cents } from '@/contracts/common';
import type { Creditor, Plan, Schedules, Vote } from './types';

/* The law as arithmetic. Nothing in here knows about this world. */

export const FILING_FEE = { 7: 33_800, 11: 173_800 } as const;
export const COUNSELING_FEE: Cents = 2_500;
/** Federal wildcard exemption with the unused part of the homestead exemption. */
export const EXEMPTION: Cents = 1_747_500;
/** Yearly median for one earner; above it chapter 7 is presumed to be an abuse if something is left every month. */
export const MEDIAN_INCOME: Cents = 6_900_000;
/** For how long nobody can get a second chapter 7 discharge. */
export const YEARS_BETWEEN_DISCHARGES = 8;

/** 150% of the yearly poverty guideline for one person: below it a court may do without the chapter 7 fee. */
export const WAIVER_INCOME: Cents = 2_394_000;

export type MeansTest = { passed: true } | { passed: false; leftCents: Cents };
export function meansTest(
  schedules: Pick<Schedules, 'incomeCents' | 'expensesCents' | 'creditors'>
): MeansTest {
  if (schedules.incomeCents * 12 <= MEDIAN_INCOME) return { passed: true };
  const left = Math.max(0, schedules.incomeCents - schedules.expensesCents);
  const unsecured = schedules.creditors
    .filter((c) => c.rank === 'unsecured')
    .reduce((s, c) => s + c.cents, 0);
  // What five years of the surplus would pay: the threshold of the federal form, simplified to its main rule.
  return left * 60 < Math.max(1_000_000, unsecured * 0.25)
    ? { passed: true }
    : { passed: false, leftCents: left };
}

/** What a trustee may keep: 25% of the first $5,000, 10% up to $50,000, 5% up to $1,000,000, 3% above. */
export function trusteeFee(estate: Cents): Cents {
  const steps: [Cents, number][] = [
    [500_000, 0.25],
    [5_000_000, 0.1],
    [100_000_000, 0.05],
    [Infinity, 0.03]
  ];
  let fee = 0;
  let from = 0;
  for (const [upTo, rate] of steps) {
    if (estate <= from) break;
    fee += (Math.min(estate, upTo) - from) * rate;
    from = upTo;
  }
  return Math.round(fee);
}

/** Pays class after class; within one class everybody gets the same share. */
export function distribute(
  estate: Cents,
  creditors: Creditor[]
): { feeCents: Cents; paid: Map<string, Cents>; leftCents: Cents } {
  const feeCents = trusteeFee(estate);
  let left = estate - feeCents;
  const paid = new Map<string, Cents>();
  for (const rank of ['secured', 'priority', 'unsecured'] as const) {
    const group = creditors.filter((c) => c.rank === rank);
    const owed = group.reduce((s, c) => s + c.cents, 0);
    if (!owed) continue;
    const share = Math.min(1, left / owed);
    for (const c of group) {
      const cents = Math.floor(c.cents * share);
      paid.set(c.id, cents);
      left -= cents;
    }
  }
  return { feeCents, paid, leftCents: Math.max(0, left) };
}

export const nonExempt = (schedules: Schedules): Cents =>
  schedules.assets.reduce((s, a) => s + Math.max(0, a.cents - a.exemptCents), 0);

/** What unsecured creditors would get if everything was sold today, in percent. A plan has to offer at least that. */
export function liquidationPercent(schedules: Schedules): number {
  const { paid } = distribute(nonExempt(schedules), schedules.creditors);
  const unsecured = schedules.creditors.filter((c) => c.rank === 'unsecured');
  const owed = unsecured.reduce((s, c) => s + c.cents, 0);
  if (!owed) return 100;
  return clamp((unsecured.reduce((s, c) => s + (paid.get(c.id) ?? 0), 0) / owed) * 100, 0, 100);
}

/** Secured and priority claims in full, the rest at the promised percentage, in equal months. */
export function monthlyPlanPayment(creditors: Creditor[], percent: number, months: number): Cents {
  const total = creditors.reduce(
    (s, c) => s + (c.rank === 'unsecured' ? c.cents * (percent / 100) : c.cents),
    0
  );
  return Math.ceil(total / Math.max(1, months));
}

export type PlanProblem = 'too_little' | 'not_feasible' | 'rejected';
/** Accepted by two thirds of the money and more than half of the heads; fair; and possible to pay. */
export function confirmation(input: {
  votes: Vote[];
  plan: Plan;
  schedules: Schedules;
  freeCashCents: Cents;
}): PlanProblem | null {
  const { votes, plan, schedules, freeCashCents } = input;
  if (plan.percent + 0.5 < liquidationPercent(schedules)) return 'too_little';
  if (plan.monthlyCents > freeCashCents) return 'not_feasible';
  const total = votes.reduce((s, v) => s + v.cents, 0);
  const yes = votes.filter((v) => v.accepts);
  if (
    votes.length &&
    (yes.reduce((s, v) => s + v.cents, 0) * 3 < total * 2 || yes.length * 2 <= votes.length)
  )
    return 'rejected';
  return null;
}
