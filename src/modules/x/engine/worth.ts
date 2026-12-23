import { clock, DAY } from '@/kernel/clock';
import { postsBy } from './posts';
import type { Cents, Id } from '@/contracts/common';

/** What a post of this account is worth to an advertiser: the usual views, at what sponsors pay for a thousand of them. */
export function postWorth(accountId: Id, now = clock.now()): { views: number; low: Cents; high: Cents } {
  const recent = postsBy(accountId, now)
    .filter((p) => !p.repostOfId && !p.replyToId && !p.promoted && now - p.createdAt < 45 * DAY)
    .map((p) => p.metrics.views + (p.waves ?? []).reduce((sum, w) => sum + w.views, 0))
    .sort((a, b) => a - b);
  const views = recent.length ? recent[Math.floor(recent.length / 2)] : 0;
  return { views, low: Math.round(views * 1.2), high: Math.round(views * 3.2) };
}
