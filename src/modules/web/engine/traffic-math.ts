import { DAY, HOUR } from '@/kernel/clock';
import { clamp } from '@/kernel/rng';
import type { Rng } from '@/kernel/rng';
import type { Burst, Judgement, SiteFacts, TrafficBucket } from './state';
import type { Cents, Ms } from '@/contracts/common';

/** Closed-form traffic: how many people come between two moments, and what they do. No state, no clock. */

/** People who stumble in without any reason: a mistyped address, a friend, an old bookmark. */
export const STRAY_PER_DAY = 0.4;

/** Activity over the day for a mostly American and European audience, averaging 1. */
export function rhythm(at: Ms): number {
  const hour = (at % DAY) / HOUR;
  const weekday = new Date(at).getUTCDay();
  const day = 1 + 0.55 * Math.cos(((hour - 17) / 24) * 2 * Math.PI);
  return day * (weekday === 0 || weekday === 6 ? 0.8 : 1.08);
}

/** People from one wave arriving between two moments. */
export function burstBetween(
  { at, visitors, tau }: Pick<Burst, 'at' | 'visitors' | 'tau'>,
  from: Ms,
  to: Ms
): number {
  const left = (t: Ms): number => (t <= at ? 1 : Math.exp(-(t - at) / tau));
  return visitors * (left(from) - left(to));
}

/**
 * Visits a day from search engines. A new site ranks for nothing; months of age, useful text and trust move it up, and
 * even then a small site gets a few percent of the searches for its topic.
 */
export function searchPerDay(
  ageMs: Ms,
  facts: Pick<SiteFacts, 'words'>,
  judged: Judgement | undefined
): number {
  if (!judged || ageMs < 3 * DAY) return 0;
  const age = 1 - Math.exp(-ageMs / (150 * DAY));
  const content = Math.min(1, facts.words / 900);
  const quality = 0.5 * judged.usefulness + 0.25 * judged.clarity + 0.25 * judged.trust;
  const share = 0.04 * age ** 2 * quality ** 2 * content;
  return (judged.monthlySearches / 30) * share;
}

export interface Behaviour {
  /** Share leaving without doing anything. */
  bounce: number;
  pagesPerStay: number;
  /** Per visitor. */
  signup: number;
  /** Per visitor, before the price is considered. */
  purchase: number;
}

export function behaviour(facts: SiteFacts, judged: Judgement | undefined): Behaviour {
  const broken = facts.words < 5 || facts.errors.length > 0;
  const { clarity, trust, design, usefulness, desire } = judged ?? {
    clarity: 0.4,
    trust: 0.35,
    design: 0.4,
    usefulness: 0.3,
    desire: 0
  };
  const appeal = 0.4 * clarity + 0.25 * design + 0.2 * usefulness + 0.15 * trust;
  const bounce = clamp(0.95 - 0.6 * appeal + (broken ? 0.25 : 0), 0.28, facts.words < 5 ? 0.99 : 0.96);
  const stay = 1 - bounce;
  return {
    bounce,
    pagesPerStay: 1 + Math.min(4, facts.paths.length) * (0.35 + 0.5 * usefulness),
    signup: facts.canSignUp && !facts.formBroken ? stay * desire * trust * 0.25 : 0,
    purchase: stay * desire * trust ** 1.5 * 0.09
  };
}

/** How a price feels against what people think it is worth: 1 when fair, a little more when cheap, quickly less above. */
export const priceFit = (price: Cents, fair: Cents): number =>
  fair <= 0 ? 0 : clamp(2 / (1 + (price / fair) ** 2.2), 0, 1.4);

/** Readers of a story about the player who open their site. A first LoRA by an unknown brings a couple dozen people. */
export const newsVisitors = (importance: number, linked: boolean): number =>
  importance ** 2 * (linked ? 60_000 : 5_000);

/** Share of the people who see a post on X and open the link in it. */
export const POST_CLICKS = 0.006;

/** Share of all visitors who write to the owner of a site: few do, more when something does not work. */
export const writesIn = (trouble: boolean): number => (trouble ? 1 / 110 : 1 / 450);

/** Random count with the given mean. */
export function poisson(r: Rng, mean: number): number {
  if (mean <= 0) return 0;
  if (mean > 40) return Math.max(0, Math.round(r.gauss(mean, Math.sqrt(mean))));
  const limit = Math.exp(-mean);
  let count = 0;
  for (let product = r.next(); product > limit; product *= r.next()) count++;
  return count;
}

export function binomial(r: Rng, n: number, p: number): number {
  if (p <= 0 || n <= 0) return 0;
  if (p >= 1) return n;
  if (n > 60) return clamp(Math.round(r.gauss(n * p, Math.sqrt(n * p * (1 - p)))), 0, n);
  let hits = 0;
  for (let i = 0; i < n; i++) if (r.chance(p)) hits++;
  return hits;
}

/** Splits a count over weighted keys. */
export function spread(r: Rng, count: number, weights: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  const entries = Object.entries(weights).filter(([, weight]) => weight > 0);
  let left = count;
  let total = entries.reduce((sum, [, weight]) => sum + weight, 0);
  for (const [key, weight] of entries) {
    const share = binomial(r, left, weight / total);
    if (share) out[key] = share;
    left -= share;
    total -= weight;
    if (!left) break;
  }
  return out;
}

const COUNTRIES = {
  US: 36,
  IN: 11,
  GB: 7,
  DE: 6,
  CA: 5,
  BR: 4.5,
  FR: 4,
  NL: 2.5,
  AU: 2.5,
  ES: 2.4,
  NG: 2,
  PL: 2,
  JP: 2,
  ID: 1.8,
  IT: 1.7,
  SG: 1.4,
  SE: 1.3,
  MX: 1.3,
  TR: 1.2,
  KR: 1.1,
  PK: 1,
  VN: 0.9,
  UA: 0.8,
  KE: 0.7,
  AR: 0.7,
  CH: 0.7
};

export const emptyBucket = (): TrafficBucket => ({
  visitors: 0,
  pageviews: 0,
  bounces: 0,
  signups: 0,
  referrers: {},
  countries: {},
  pages: {}
});

const addMap = (into: Record<string, number>, from: Record<string, number>): void => {
  for (const [key, count] of Object.entries(from)) into[key] = (into[key] ?? 0) + count;
};

export function addBucket(into: TrafficBucket, from: TrafficBucket): void {
  for (const key of ['visitors', 'pageviews', 'bounces', 'signups'] as const) into[key] += from[key];
  for (const key of ['bots', 'denied', 'filtered'] as const)
    if (from[key]) into[key] = (into[key] ?? 0) + from[key];
  addMap(into.referrers, from.referrers);
  addMap(into.countries, from.countries);
  addMap(into.pages, from.pages);
}

/** Counts as they can only be: worlds saved with wrong ones below zero get rid of them here. */
export function healed(bucket: TrafficBucket): TrafficBucket {
  const up = (map: Record<string, number>): Record<string, number> =>
    Object.fromEntries(Object.entries(map).filter(([, count]) => count > 0));
  return {
    ...bucket,
    visitors: Math.max(0, bucket.visitors),
    pageviews: Math.max(0, bucket.pageviews),
    bounces: Math.max(0, bucket.bounces),
    signups: Math.max(0, bucket.signups),
    referrers: up(bucket.referrers),
    countries: up(bucket.countries),
    pages: up(bucket.pages)
  };
}

/** Everything that happens on a site in one short window, given who is expected from where. */
export function simulateWindow(
  r: Rng,
  expected: Record<string, number>,
  facts: SiteFacts,
  judged: Judgement | undefined
): TrafficBucket {
  const bucket = emptyBucket();
  for (const [source, mean] of Object.entries(expected)) {
    const count = poisson(r, mean);
    if (count) bucket.referrers[source] = count;
    bucket.visitors += count;
  }
  if (!bucket.visitors) return bucket;
  const act = behaviour(facts, judged);
  bucket.bounces = binomial(r, bucket.visitors, act.bounce);
  const staying = bucket.visitors - bucket.bounces;
  bucket.pageviews = bucket.visitors + poisson(r, staying * Math.max(0, act.pagesPerStay - 1));
  bucket.signups = Math.min(staying, binomial(r, bucket.visitors, act.signup));
  bucket.countries = spread(r, bucket.visitors, COUNTRIES);
  const inner = facts.paths.filter((path) => path !== '/').slice(0, 8);
  bucket.pages = spread(
    r,
    bucket.pageviews - bucket.visitors,
    Object.fromEntries(inner.map((path, i) => [path, 1 / (i + 1)]))
  );
  const elsewhere = Object.values(bucket.pages).reduce((sum, n) => sum + n, 0);
  bucket.pages['/'] = bucket.pageviews - elsewhere;
  return bucket;
}

/** Hourly buckets for two months, then one per day, for at most two years. */
export function compactBuckets(
  buckets: Record<number, TrafficBucket>,
  now: Ms
): Record<number, TrafficBucket> {
  const out: Record<number, TrafficBucket> = {};
  for (const [key, bucket] of Object.entries(buckets)) {
    const at = Number(key);
    if (now - at > 730 * DAY) continue;
    const slot = now - at > 60 * DAY ? Math.floor(at / DAY) * DAY : at;
    addBucket((out[slot] ??= emptyBucket()), bucket);
  }
  return out;
}
