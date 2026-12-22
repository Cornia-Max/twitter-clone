import { clamp, rng } from '@/kernel/rng';
import { HOUR } from '@/kernel/clock';
import { noMetrics } from './metrics';
import type { Ms } from '@/contracts/common';
import type { Rng } from '@/kernel/rng';
import type { Wave } from './types';

/** How good a post is, as judged by Claude. Everything 0..1. */
export interface Judgement {
  quality: number;
  hook: number;
  controversy: number;
  usefulness: number;
  spam: number;
}

export interface Standing {
  followers: number;
  verified: boolean;
  /** 0..1, how much people talk about the player already. */
  buzz: number;
  /** What a subscription does for reach; without it the checkmark alone counts. */
  boost?: number;
  /** Protected posts: only followers ever see them. */
  closed?: boolean;
}

const liftOf = ({ boost, verified }: Standing): number => boost ?? (verified ? 1.6 : 1);

/** Where a reply is read: under somebody else's post. */
export interface Stage {
  parentViews: number;
}

export interface Impact extends Wave {
  follows: number;
  unfollows: number;
}

/** Fate of a post: 1 is ordinary, one in a hundred gets about 25, one in ten thousand several hundred. */
export const luckOf = (seed: string): number => rng(`luck:${seed}`).pareto(0.6, 1.35);

/** Small expected numbers become whole likes the way they do in life: mostly zero, sometimes three. */
export function poisson(mean: number, r: Rng): number {
  if (mean <= 0) return 0;
  if (mean > 40) return Math.max(0, Math.round(r.gauss(mean, Math.sqrt(mean))));
  const limit = Math.exp(-mean);
  let k = 0;
  for (let p = r.next(); p > limit; p *= r.next()) k++;
  return k;
}

/**
 * From judgement to numbers. The first audience is a slice of the followers plus a few strangers the algorithm tries it
 * on; appeal to a high power times luck decides whether it leaves that circle.
 */
export function impactOf(input: {
  seed: string;
  at: Ms;
  judgement: Judgement;
  standing: Standing;
  stage?: Stage;
  luck?: number;
}): Impact {
  const { judgement: j, standing, stage, seed, at } = input;
  const r = rng(`impact:${seed}`);
  const luck = input.luck ?? luckOf(seed);
  const honest = (1 - clamp(j.spam, 0, 1)) ** 2;
  const appeal = clamp(0.45 * j.quality + 0.55 * j.hook, 0, 1) * honest;

  const followers = standing.followers * r.float(0.06, 0.16) * (0.4 + 0.6 * appeal);
  const strangers = standing.closed
    ? 0
    : stage
      ? Math.min(stage.parentViews * 0.0012, 6000) * (0.2 + 2 * appeal) + 6
      : 14 + 30 * appeal;
  const boost = liftOf(standing) * (1 + standing.buzz);
  const escape = standing.closed
    ? 1
    : 1 + 13 * appeal ** 4 * (1 + 1.2 * j.controversy) * luck ** 1.12 * (stage ? 0.35 : 1);
  const views = Math.min(
    9e7,
    Math.round((followers * (stage ? 0.35 : 1) + strangers * boost * Math.sqrt(luck)) * escape)
  );

  const friendly = views < 600 ? 0.012 * honest : 0;
  const likeRate = (0.003 + 0.045 * j.quality ** 1.3 * (1 - 0.4 * j.controversy)) * honest + friendly;
  const likes = poisson(views * likeRate, r);
  const follows = poisson(
    views * 0.0007 * j.quality ** 1.5 * honest * (standing.verified ? 1.2 : 1) * (stage ? 0.5 : 1),
    r
  );
  const annoyance = 0.0002 + 0.006 * j.spam + 0.003 * j.controversy * (1 - j.quality);
  return {
    ...noMetrics(),
    at,
    tau: HOUR * (stage ? 1.6 : 1.8 + Math.log10(views + 1) * 0.7) * r.float(0.7, 1.3),
    views,
    likes,
    reposts: poisson(likes * (0.05 + 0.16 * j.hook), r),
    quotes: poisson(likes * (0.005 + 0.06 * j.controversy), r),
    bookmarks: poisson(likes * (0.03 + 0.3 * j.usefulness), r),
    replies: poisson(views * (0.0004 + 0.004 * j.controversy + 0.0012 * j.hook) * honest, r),
    follows,
    unfollows: poisson(followers * annoyance, r)
  };
}

/** How many people may answer in the first hours. When nobody knows you, two or three who happened to see it. */
export function roomForReplies(standing: Standing, luck: number, stage?: Stage): number {
  const known = Math.log10(standing.followers + 1) * 1.5 + standing.buzz * 4;
  const seen = stage ? Math.log10(stage.parentViews + 1) * 0.35 : 0;
  return clamp(Math.round((2.6 + known * 1.4 + seen) * Math.min(3, luck ** 0.45)), 2, 16);
}

/** Before anybody judged it (or when Claude is away) a post is merely shown to a few people. */
export function plainViews(seed: string, standing: Standing, stage?: Stage): number {
  const r = rng(`plain:${seed}`);
  return Math.round(
    standing.followers * r.float(0.03, 0.07) +
      (standing.closed ? 0 : (stage ? r.float(2, 9) : r.float(4, 16)) * liftOf(standing))
  );
}

/** Paid reach: what the auction gives for the money, and how a mostly uninterested audience reacts to it. */
export function promotedWave(input: {
  seed: string;
  at: Ms;
  budgetCents: number;
  days: number;
  quality: number;
}): Wave & { follows: number } {
  const r = rng(`ad:${input.seed}`);
  const cpmCents = r.float(480, 1150) * (1.35 - 0.5 * input.quality);
  const views = Math.round((input.budgetCents / cpmCents) * 1000);
  const likes = poisson(views * (0.0008 + 0.006 * input.quality), r);
  return {
    ...noMetrics(),
    at: input.at,
    // Most of the budget is spent when the campaign ends.
    tau: (input.days * 24 * HOUR) / 3,
    views,
    likes,
    reposts: poisson(likes * 0.05, r),
    replies: poisson(likes * 0.04, r),
    bookmarks: poisson(likes * 0.05, r),
    follows: poisson(views * 0.00025 * (0.3 + input.quality), r)
  };
}
