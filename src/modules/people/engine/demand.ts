import { DAY } from '@/kernel/clock';
import { clamp, rng } from '@/kernel/rng';
import { goingRate, skillOf } from './pay';
import type { Cents, Ms } from '@/contracts/common';

export interface Posting {
  title: string;
  department: string;
  workplace: 'On-site' | 'Hybrid' | 'Remote';
  /** Pay is good or bad only for a place. */
  location?: string;
  /** 0 when the posting does not say. */
  salaryMinCents: Cents;
  salaryMaxCents: Cents;
  description: string;
  dailyBudgetCents: Cents;
}
export interface Climate {
  /** What people say about working there, 0..1. 0.5 when nobody knows. */
  reputation: number;
  /** Talk about the company, 0..1. */
  buzz: number;
  /** How good the posting reads, 0..1, judged by somebody who looks for such a job. */
  appeal: number;
}

/** Applications on the first day for a decent posting of a company nobody knows, on site, without advertising. */
const FIRST_DAY: Record<string, number> = {
  'ml-research': 5,
  data: 8,
  infra: 4,
  backend: 7,
  frontend: 9,
  design: 9,
  sales: 7,
  marketing: 11,
  support: 13,
  legal: 3,
  finance: 6,
  people: 8,
  operations: 10
};
/** A posting is new for some days, then only the rest finds it. */
const FRESH_DAYS = 7;
const LONG_TAIL = 0.08;

/** Applications a day while the posting is new. */
export function pull(job: Posting, { reputation, buzz, appeal }: Climate): number {
  const mid = (job.salaryMinCents + job.salaryMaxCents) / 2;
  const pay = mid ? clamp((mid / goingRate(job.title, job.department, job.location)) ** 2.4, 0.03, 3.2) : 0.7;
  const place = job.workplace === 'Remote' ? 2.3 : job.workplace === 'Hybrid' ? 1 : 0.8;
  const ads = 1 + 2.6 * (1 - Math.exp(-job.dailyBudgetCents / 4000));
  const words = clamp(job.description.trim().length / 500, 0.35, 1);
  return (
    FIRST_DAY[skillOf(job.title, job.department)] *
    pay *
    place *
    ads *
    words *
    (0.4 + 1.2 * clamp(reputation, 0, 1)) *
    (1 + 4 * clamp(buzz, 0, 1)) *
    (0.5 + clamp(appeal, 0, 1))
  );
}

/** Applications expected between two ages of the posting, in closed form. */
export function expectedBetween(perDay: number, from: Ms, to: Ms): number {
  const [a, b] = [Math.max(0, from) / DAY, Math.max(0, to) / DAY];
  if (b <= a) return 0;
  const fresh = FRESH_DAYS * (Math.exp(-a / FRESH_DAYS) - Math.exp(-b / FRESH_DAYS));
  return perDay * (fresh * (1 - LONG_TAIL) + LONG_TAIL * (b - a));
}

/** How many it really were: chance, but the same after a reload. */
export function countOf(expected: number, seed: string): number {
  const r = rng(seed);
  if (expected > 30) return Math.max(0, Math.round(r.gauss(expected, Math.sqrt(expected))));
  const limit = Math.exp(-expected);
  let product = r.next();
  let n = 0;
  while (product > limit) {
    product *= r.next();
    n++;
  }
  return n;
}

/** People look at far more postings than they apply to; better ones convert better. */
export const viewsFor = (applications: number, appeal: number): number =>
  Math.round(applications * (14 - 8 * clamp(appeal, 0, 1)));

/**
 * How well an applicant fits, 0..1. Most applications are a stretch; good money and a good name bring better people.
 */
export function drawFit(seed: string, job: Posting, reputation: number): number {
  const r = rng(seed);
  const mid = (job.salaryMinCents + job.salaryMaxCents) / 2;
  const pay = mid ? clamp(mid / goingRate(job.title, job.department, job.location), 0.3, 1.8) : 0.9;
  return clamp(r.gauss(0.18 + 0.26 * pay + 0.18 * reputation, 0.21), 0.03, 0.97);
}
