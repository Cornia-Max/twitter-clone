import { clock, SECOND } from '@/kernel/clock';
import { cancelTask, pendingTasks, schedule, squeeze } from '@/kernel/scheduler';
import { patchAccount, playerAccounts } from './accounts';
import { finalMetrics, followersAt, metricsAt } from './metrics';
import { accounts, posts } from './state';
import type { Id, Ms } from '@/contracts/common';
import type { StoredPost } from './types';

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

  const tau = Math.max(within / 4, 5 * SECOND);
  const slow = (wave: { at: Ms; tau: Ms }): boolean => wave.tau > tau * 1.5 && wave.at + 6 * wave.tau > now;
  const mine = new Set(playerAccounts().map(({ id }) => id));
  // What stands under a post is read by the same people, and at the same time.
  const lively = Object.values(posts.get().byId).filter(
    (post) => post.waves?.some(slow) && (mine.has(post.authorId) || followsPlayer(post, byId))
  );
  if (lively.length)
    posts.set((s) => {
      for (const { id } of lively) {
        const post = s.byId[id];
        const settled = metricsAt(post.metrics, post.waves, now);
        const end = finalMetrics(post);
        const rest = { ...end };
        for (const key of Object.keys(rest) as (keyof typeof rest)[])
          rest[key] = Math.max(0, end[key] - settled[key]);
        post.metrics = settled;
        post.waves = [{ at: Math.max(now, post.createdAt), tau, ...rest }];
        for (const wave of post.pollWaves ?? []) if (slow(wave)) wave.tau = tau;
      }
    });
  for (const account of playerAccounts()) {
    if (!account.growth?.some((wave) => !wave.placeId && slow(wave))) continue;
    patchAccount(account.id, (own) => {
      const [lasting, waves] = [true, false].map((of) =>
        (own.growth ?? []).filter((w) => !!w.placeId === of)
      );
      const settled = followersAt(own.followers, waves, now);
      const rest = followersAt(own.followers, waves, Number.POSITIVE_INFINITY) - settled;
      own.followers = settled;
      own.growth = [...lasting, { at: now, tau, amount: rest }];
    });
  }
}
