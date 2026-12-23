import { clock, SECOND } from '@/kernel/clock';
import { cancelTask, pendingTasks, schedule, squeeze } from '@/kernel/scheduler';
import { patchAccount, playerAccounts } from './accounts';
import { finalMetrics, followersAt, METRIC_KEYS, metricsAt } from './metrics';
import { accounts, posts } from './state';
import type { Id, Ms } from '@/contracts/common';
import type { Metrics, StoredPost, Wave } from './types';

/**
 * How long the numbers climb when everybody answers at once: half a minute for a post few people see, a minute and a half
 * for one that millions do. A million views five seconds after somebody tapped Post are a number nobody believes.
 */
const climbOf = (views: number, within: Ms): Ms =>
  Math.max(within, (20 + 12 * Math.log10(1 + views)) * SECOND);

/** Whole people, in the way attention comes: a few who see it first, then more and more, then the last ones. */
function climb(rest: Metrics, at: Ms, span: Ms): Wave[] {
  const left = { ...rest };
  return [
    { share: 0.08, after: 0, tau: 0.09 },
    { share: 0.35, after: 0.12, tau: 0.15 },
    { share: 1, after: 0.3, tau: 0.25 }
  ].map(({ share, after, tau }) => {
    const part = { ...rest };
    for (const key of METRIC_KEYS) {
      part[key] = share === 1 ? left[key] : Math.round(rest[key] * share);
      left[key] -= part[key];
    }
    return { at: at + after * span, tau: tau * span, ...part };
  });
}

/** Written because of something the player posted. */
function followsPlayer(post: StoredPost, byId: Record<Id, StoredPost>): boolean {
  let above: StoredPost | undefined = post;
  for (let step = 0; step < 8; step++) {
    above = byId[above.replyToId ?? above.quoteId ?? ''];
    if (!above) return false;
    if (accounts.get().byId[above.authorId]?.isPlayer) return true;
  }
  return false;
}

/**
 * What people make of the player's posts is written ahead and becomes visible over hours. When the player wants quick
 * answers it comes within that time: the replies, the views and likes, the followers.
 */
export function hastenReactions(within: Ms): void {
  const now = clock.now();
  const { byId } = posts.get();
  const later = Object.values(byId).filter((post) => post.createdAt > now && followsPlayer(post, byId));
  const moments = squeeze(
    later.map(({ createdAt }) => createdAt),
    within,
    now
  );
  if (moments) {
    const moved = new Map(later.map(({ id }, i) => [id, moments[i]]));
    posts.set((s) => {
      for (const [id, at] of moved) {
        const post = s.byId[id];
        const sooner = post.createdAt - at;
        post.createdAt = at;
        for (const wave of post.waves ?? []) wave.at -= sooner;
      }
    });
    for (const { id, payload, at: planned } of pendingTasks('x.arrive')) {
      const at = moved.get(payload.postId);
      if (at === undefined || at === planned) continue;
      cancelTask(id);
      schedule('x.arrive', payload, { at });
    }
  }

  const slow = (wave: { at: Ms; tau: Ms }, span: Ms): boolean =>
    wave.tau > span * 0.4 && wave.at + 6 * wave.tau > now;
  const spanOf = (post: StoredPost): Ms => climbOf(finalMetrics(post).views, within);
  const soonest = climbOf(0, within);
  const mine = new Set(playerAccounts().map(({ id }) => id));
  // What stands under a post is read by the same people, and at the same time.
  const lively = Object.values(posts.get().byId).filter(
    (post) =>
      post.waves?.some((wave) => slow(wave, soonest)) &&
      (mine.has(post.authorId) || followsPlayer(post, byId)) &&
      post.waves.some((wave) => slow(wave, spanOf(post)))
  );
  if (lively.length)
    posts.set((s) => {
      for (const { id } of lively) {
        const post = s.byId[id];
        const span = spanOf(post);
        const settled = metricsAt(post.metrics, post.waves, now);
        const rest = finalMetrics(post);
        for (const key of METRIC_KEYS) rest[key] = Math.max(0, rest[key] - settled[key]);
        post.metrics = settled;
        post.waves = climb(rest, Math.max(now, post.createdAt), span);
        for (const wave of post.pollWaves ?? []) if (slow(wave, span)) wave.tau = span / 4;
      }
    });
  const span = Math.max(within, 80 * SECOND);
  for (const account of playerAccounts()) {
    if (!account.growth?.some((wave) => !wave.placeId && slow(wave, span))) continue;
    patchAccount(account.id, (own) => {
      const [lasting, waves] = [true, false].map((of) =>
        (own.growth ?? []).filter((w) => !!w.placeId === of)
      );
      const settled = followersAt(own.followers, waves, now);
      const rest = followersAt(own.followers, waves, Number.POSITIVE_INFINITY) - settled;
      own.followers = settled;
      own.growth = [...lasting, { at: now, tau: span / 4, amount: rest }];
    });
  }
}
