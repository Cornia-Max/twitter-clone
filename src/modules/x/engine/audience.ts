import { chaos } from '@/kernel/rng';
import { getActor } from '@/world/actors';
import { accountById, accountOfActor, actorOfAccount, findAccount } from './accounts';
import { circleOf } from './circles';
import { castLine, inPassing, peopleKnown, personOf, pickCast } from './population';
import { ancestorsOf, mentionsIn, storedPost } from './posts';
import { isMine, life, relationsOf } from './state';
import type { Actor } from '@/contracts/actors';
import type { Id } from '@/contracts/common';
import type { StoredAccount, StoredPost } from './types';

/* Who comes across one of the player's posts, and who of them may answer it. */

export interface Audience {
  /** By handle. */
  people: Map<string, Actor>;
  /** One line each, for the prompt. */
  lines: string;
  mayReply(actor: Actor): boolean;
}

/** People who once came because of what the player did. They keep an eye on them for a while. */
const watching = (blocked: Record<Id, unknown>, without: Set<Id>): Id[] =>
  chaos.sample(
    Object.keys(life.get().watchers).filter((id) => !blocked[id] && !without.has(id) && getActor(id)),
    chaos.pick([0, 1, 1, 2])
  );

export async function audienceOfPost(
  post: StoredPost,
  author: StoredAccount,
  options: { count: number; without?: Id[] }
): Promise<Audience> {
  const own = relationsOf(author.id);
  const above = ancestorsOf(post);
  const quoted = storedPost(post.quoteId);
  const without = new Set(options.without);
  const addressed = [
    storedPost(post.replyToId)?.authorId,
    quoted?.authorId,
    ...mentionsIn(post.text).map((handle) => findAccount(handle)?.id)
  ].filter((id): id is Id => !!id && !isMine(id));
  const inThread = above.map((p) => p.authorId).filter((id) => !isMine(id));
  const fans = chaos.sample(Object.keys(own.followers), 5);
  // Real organisations and public figures answer through 'x.real', rarely; here everybody is invented.
  const invented = (id: Id): boolean => {
    const actor = actorOfAccount(accountById(id)) ?? personOf(id);
    return !!actor && !actor.real;
  };
  const mayReply = (actor: Actor): boolean => {
    if (post.whoCanReply === 'everyone') return true;
    const account = accountOfActor(actor);
    if (post.whoCanReply === 'following') return !!own.following[account.id];
    if (post.whoCanReply === 'verified') return account.verified !== 'none';
    return mentionsIn(post.text).includes(account.handle.toLowerCase());
  };
  await peopleKnown();
  // What is protected or said in a community is only read there.
  const circle = author.protected ? Object.keys(own.followers) : circleOf(post.communityId)?.ids;
  const cast = (
    circle
      ? circle.map(personOf).filter((a): a is Actor => !!a?.simulatable && !without.has(a.id))
      : pickCast({
          text: [quoted?.text, ...above.slice(-2).map((p) => p.text), post.text, post.article?.title].join(
            ' '
          ),
          count: options.count,
          include: [...addressed, ...inThread, ...fans, ...watching(own.blocked, without)].filter(
            (id) => invented(id) && !without.has(id)
          ),
          exclude: [...Object.keys(own.blocked), ...without],
          preferFamiliar: true,
          random: chaos
        })
  ).slice(0, options.count + 2);
  const people = new Map(cast.map((actor) => [accountOfActor(actor).handle, actor]));
  const lines = [...people]
    .map(
      ([handle, actor]) =>
        `${castLine(actor, handle)}${inPassing(chaos)}${own.followers[actor.id] ? '; FOLLOWS the player' : ''}${addressed.includes(actor.id) ? '; ADDRESSED by this post' : ''}${mayReply(actor) ? '' : '; CAN NOT REPLY, may quote'}`
    )
    .join('\n');
  return { people, lines, mayReply };
}

/** Whoever stepped out of the crowd with something in mind comes back for the next posts. */
export const keepWatching = (ids: Id[], at: number): void => {
  if (ids.length)
    life.set((s) => {
      for (const id of ids) s.watchers[id] = at;
    });
};
