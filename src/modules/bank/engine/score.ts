import { clock, DAY } from '@/kernel/clock';
import { clamp } from '@/kernel/rng';
import { money } from '@/world/money';
import { bank } from './state';
import { monthsLater } from './calendar';
import type { Cents, Ms } from '@/contracts/common';
import type { MoneyAccount } from '@/contracts/money';
import type { Due } from './clockwork';
import type { ScoreEvent } from './types';

const YEAR = 365 * DAY;

export interface CreditFile {
  /** Months since the oldest account was opened. */
  ageMonths: number;
  averageAgeMonths: number;
  accounts: number;
  /** 0..1 and more. */
  utilization: number;
  owedCents: Cents;
  limitCents: Cents;
  events: ScoreEvent[];
}

export interface Factor {
  id: 'payments' | 'utilization' | 'age' | 'balances' | 'inquiries' | 'available';
  name: string;
  value: string;
  impact: 'High impact' | 'Medium impact' | 'Low impact';
  rating: 'Excellent' | 'Good' | 'Fair' | 'Poor';
  /** 0..1 */
  part: number;
  about: string;
}

const HARM: Record<ScoreEvent['kind'], { points: number; years: number }> = {
  late30: { points: 0.35, years: 7 },
  late60: { points: 0.45, years: 7 },
  late90: { points: 0.55, years: 7 },
  chargeoff: { points: 0.4, years: 7 },
  collection: { points: 0.3, years: 7 },
  judgment: { points: 0.25, years: 7 },
  bankruptcy: { points: 1.1, years: 10 },
  inquiry: { points: 0, years: 2 }
};

const rate = (part: number): Factor['rating'] =>
  part >= 0.9 ? 'Excellent' : part >= 0.7 ? 'Good' : part >= 0.4 ? 'Fair' : 'Poor';

export function fileOf(now: Ms = clock.now()): CreditFile {
  const reported = Object.values(money.get().accounts).filter(
    (a) => (a.kind === 'credit' || a.kind === 'loan') && a.owner === 'personal'
  );
  const cards = reported.filter((a) => a.kind === 'credit' && a.status !== 'closed');
  const months = (a: MoneyAccount): number => Math.max(0, (now - a.openedAt) / (30.44 * DAY));
  const limitCents = cards.reduce((s, a) => s + (a.creditLimitCents ?? 0), 0);
  const owedCents = reported.reduce((s, a) => s + Math.max(0, -a.balanceCents), 0);
  const onCards = cards.reduce((s, a) => s + Math.max(0, -a.balanceCents), 0);
  return {
    ageMonths: Math.max(0, ...reported.map(months)),
    averageAgeMonths: reported.length ? reported.reduce((s, a) => s + months(a), 0) / reported.length : 0,
    accounts: reported.length,
    utilization: limitCents ? onCards / limitCents : 0,
    owedCents,
    limitCents,
    events: bank.get().scoreEvents.filter((e) => now - e.at < HARM[e.kind].years * YEAR)
  };
}

const ages = (months: number): string =>
  months < 12 ? `${Math.floor(months)} mos` : `${Math.floor(months / 12)} yrs ${Math.floor(months % 12)} mos`;

/** Six ingredients weighed like VantageScore 3.0 does, from what is really on file. */
export function rateFile(file: CreditFile, now: Ms = clock.now()): { score: number; factors: Factor[] } {
  const lates = file.events.filter((e) => e.kind !== 'inquiry');
  const inquiries = file.events.filter((e) => e.kind === 'inquiry' && now - e.at < YEAR).length;
  // Harm fades: a late payment of two years ago weighs half of a fresh one.
  const harm = lates.reduce((sum, e) => sum + HARM[e.kind].points * 0.5 ** ((now - e.at) / (2 * YEAR)), 0);
  const u = file.utilization;
  const use =
    u <= 0.001
      ? 0.9
      : u < 0.1
        ? 1
        : u < 0.3
          ? 1 - (u - 0.1)
          : u < 0.75
            ? 0.8 - (u - 0.3) * 1.3
            : Math.max(0, 0.215 - (u - 0.75) * 0.7);

  const parts = {
    // Nobody has proven much in the first months.
    payments: clamp(
      (0.75 + 0.25 * Math.min(1, file.ageMonths / 24)) * (file.accounts ? 1 : 0.7) - harm,
      0,
      1
    ),
    age: clamp(0.25 + 0.75 * Math.sqrt(file.averageAgeMonths / 120), 0, 1),
    utilization: clamp(use, 0, 1),
    balances: clamp(1 - Math.log10(1 + file.owedCents / 1_000_000) * 0.45, 0.1, 1),
    inquiries: clamp(1 - inquiries * 0.18, 0, 1),
    available: clamp(Math.log10(1 + Math.max(0, file.limitCents - file.owedCents) / 100_000) / 1.4, 0.1, 1)
  };
  const weighed =
    0.4 * parts.payments +
    0.21 * parts.age +
    0.2 * parts.utilization +
    0.11 * parts.balances +
    0.05 * parts.inquiries +
    0.03 * parts.available;
  const bankrupt = lates.filter((e) => e.kind === 'bankruptcy').at(-1);
  const scar = bankrupt ? 130 * 0.5 ** ((now - bankrupt.at) / (2.5 * YEAR)) : 0;
  const score = Math.round(clamp(300 + 550 * weighed - scar, 300, 850));

  const factor = (
    id: Factor['id'],
    name: string,
    value: string,
    impact: Factor['impact'],
    about: string
  ): Factor => ({ id, name, value, impact, about, part: parts[id], rating: rate(parts[id]) });
  const missed = lates.filter((e) => e.kind.startsWith('late')).length;
  const paid = factor(
    'payments',
    'Payment history',
    missed ? `${missed} late` : lates.length ? `${lates.length} negative` : 'No late payments',
    'High impact',
    'Whether bills on your credit report were paid on time, and anything that went to collections.'
  );
  return {
    score,
    factors: [
      // A clean file is called good even while it is too short to count for much.
      { ...paid, rating: lates.length ? paid.rating : 'Excellent' },
      factor(
        'utilization',
        'Credit usage',
        `${Math.round(u * 100)}%`,
        'High impact',
        'How much of your credit card limits you are using. Below 30% is good, below 10% is better.'
      ),
      factor(
        'age',
        'Credit age',
        ages(file.averageAgeMonths),
        'Medium impact',
        'The average age of the accounts on your report.'
      ),
      factor(
        'balances',
        'Total balances',
        `$${Math.round(file.owedCents / 100).toLocaleString('en-US')}`,
        'Medium impact',
        'Everything you owe on cards and loans.'
      ),
      factor(
        'inquiries',
        'Recent credit',
        `${inquiries} ${inquiries === 1 ? 'inquiry' : 'inquiries'}`,
        'Low impact',
        'Applications for credit in the last 12 months.'
      ),
      factor(
        'available',
        'Available credit',
        `$${Math.round(Math.max(0, file.limitCents - file.owedCents) / 100).toLocaleString('en-US')}`,
        'Low impact',
        'The credit you could still use on your cards.'
      )
    ]
  };
}

export const creditScore = (now: Ms = clock.now()): number => rateFile(fileOf(now), now).score;
export const scoreWord = (score: number): string =>
  score >= 781 ? 'GREAT' : score >= 661 ? 'GOOD' : score >= 601 ? 'FAIR' : 'POOR';

export function addScoreEvent(event: ScoreEvent): void {
  bank.set((s) => {
    s.scoreEvents.push(event);
    s.scoreEvents.sort((a, b) => a.at - b.at);
  });
}

/** The bureau updates once a month. */
export function scorePart(): Due | null {
  const { scores } = bank.get();
  const opened = Math.min(
    ...Object.values(money.get().accounts)
      .filter((a) => a.institution === 'chase')
      .map((a) => a.openedAt)
  );
  if (!Number.isFinite(opened)) return null;
  const at = scores.length ? monthsLater(scores[scores.length - 1].at, 1) : opened;
  return { at, run: () => bank.set((s) => void s.scores.push({ at, score: creditScore(at) })) };
}
