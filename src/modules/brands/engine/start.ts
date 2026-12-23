import { brainAvailable, BrainError } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { chaos } from '@/kernel/rng';
import { onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { provide, tryService } from '@/kernel/services';
import { officialOf } from '@/world/governments';
import { objectWith } from '@/world/partners';
import { grantPowers } from '@/world/powers';
import { arrive, giftPowers, presents, unsent } from './gifts';
import { hear } from './hear';
import { companiesNamed } from './list';
import { lapse } from './offers';
import { brands } from './state';
import type { Id, Unsubscribe } from '@/contracts/common';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** Real companies and well-known people have a post of the player in front of them. */
    'brands.hear': { postId: Id };
  }
}

export function startBrands(): Unsubscribe[] {
  provide('brands', {
    hears: (handle) => !officialOf(handle),
    named: companiesNamed,
    presents,
    gifts: (accountId) =>
      brands
        .get()
        .gifts.filter((one) => one.accountId === accountId)
        .sort((a, b) => b.at - a.at)
        .map((one) => ({
          ...one,
          waitsAt: one.sentAt && one.provider ? tryService('deals')?.creditsWaitAt(one.provider) : undefined
        }))
  });
  return [
    bus.on('x.posted', ({ id, createdAt, repostOfId }) => {
      if (!repostOfId && createdAt <= clock.now() + MINUTE)
        schedule(
          'brands.hear',
          { postId: id },
          { in: chaos.float(8, 40) * SECOND, key: `brands.hear:${id}` }
        );
    }),
    onTask('brands.hear', async ({ postId }, task) => {
      if (!brainAvailable('react')) return waitedFor(task) < DAY ? { retryIn: 10 * MINUTE } : undefined;
      try {
        // X is sometimes busy; the company is still there a minute later.
        const heard = await hear(postId, task.at, waitedFor(task));
        return heard ? undefined : { retryIn: MINUTE };
      } catch (error) {
        if (!(error instanceof BrainError)) throw error;
        // What Claude will not write is not asked for again.
        if (error.problem === 'refused' || waitedFor(task) > DAY) return undefined;
        return { retryIn: error.problem === 'budget' ? HOUR : 5 * MINUTE };
      }
    }),
    onTask('brands.lapse', ({ actorId, at }, task) => lapse(actorId, at, task.at)),
    onTask('brands.arrives', ({ giftId }, task) => arrive(giftId, task.at)),
    // Whoever offered something hands it over themselves, in the middle of the conversation.
    grantPowers('brands', giftPowers, { always: true }),
    objectWith(unsent)
  ];
}
