import { clock, DAY } from '@/kernel/clock';
import { metricsAt } from './metrics';
import { postsBy } from './posts';
import type { Cents, Id } from '@/contracts/common';

/** What a post of this account is worth to an advertiser: the usual views, at what sponsors pay for a thousand of them. */
export function postWorth(accountId: Id, now = clock.now()): { views: number; low: Cents; high: Cents } {
  const recent = postsBy(accountId, now)
    .filter((p) => !p.repostOfId && !p.replyToId && !p.promoted && now - p.createdAt < 45 * DAY)
    // Only what has really been seen: nobody knows yet how far the newest post will get.
    .map((p) => metricsAt(p.metrics, p.waves, now).views)
    .sort((a, b) => a - b);
  // One lucky post is not the usual one: of an even number the lower of the two in the middle counts.
  const views = recent.length ? recent[Math.floor((recent.length - 1) / 2)] : 0;
  return { views, low: Math.round(views * 1.2), high: Math.round(views * 3.2) };
}
