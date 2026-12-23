import { DAY } from '@/kernel/clock';
import { chaos } from '@/kernel/rng';
import { getActor } from '@/world/actors';
import { currentCompany } from '@/world/company';
import { asksForProof } from '@/world/doubt';
import { fameOf, fameText, fansAmong, pullOf, stanceLine } from '@/world/fame';
import { getPlayer } from '@/world/player';
import { seats } from '@/world/seats';
import { accountById, accountOfActor, actorOfAccount, findAccount } from './accounts';
import { circleOf } from './circles';
import { castLine, inPassing, isCompatriot, peopleKnown, personOf, pickCast } from './population';
import { ancestorsOf, mentionsIn, postsBy, repliesTo, storedPost } from './posts';
import { sentiment } from './reputation';
import { isMine, life, relationsOf } from './state';
import type { Actor } from '@/contracts/actors';
import type { Id } from '@/contracts/common';
import type { Lane } from '@/brain';
import type { StoredAccount, StoredPost } from './types';

/* Who comes across one of the player's posts, and who of them may answer it. */

export interface Audience {
  /** By handle. */
  people: Map<string, Actor>;
  /** One line each, for the prompt. */
  lines: string;
  /** What everybody here knows of the author and how they stand to them, when that is a well-known name. */
  standing: string;
  /** How many of so many comments are by people who believe in them. */
  fans(count: number): string;
  mayReply(actor: Actor): boolean;
  /** Nobody asks a name everybody knows for proof, also not those who are sceptical by nature. */
  fits(text: string): boolean;
}

/** People who once came because of what the player did. They keep an eye on them for a while. */
const watching = (blocked: Record<Id, unknown>, without: Set<Id>): Id[] =>
  chaos.sample(
    Object.keys(life.get().watchers).filter((id) => !blocked[id] && !without.has(id) && getActor(id)),
    chaos.pick([0, 1, 1, 2])
  );

/** How likely somebody who has just been under one, two, three posts of an author lets the next one pass. */
const PASSES = [0, 0.45, 0.75, 0.9];
/** Nobody comments on everything somebody writes. Those who did lately leave room for others. */
function haveSaidEnough(post: StoredPost): Set<Id> {
  const times = new Map<Id, number>();
  const before = postsBy(post.authorId, post.createdAt)
    .filter(
      ({ id, replyToId, createdAt }) => id !== post.id && !replyToId && post.createdAt - createdAt < 3 * DAY
    )
    .slice(0, 5);
  for (const { id } of before)
    for (const by of new Set(repliesTo(id).map(({ authorId }) => authorId)))
      times.set(by, (times.get(by) ?? 0) + 1);
  return new Set(
    [...times]
      .filter(([, n]) => chaos.chance(PASSES[Math.min(n, PASSES.length - 1)]))
      .map(([id]) => accountById(id)?.actorId ?? id)
  );
}

/** Whoever has only thrown in a GIF the last time is not "the one with the GIFs": this time they say something. */
const onlyShowed = (accountId: Id, to: Id): boolean => {
  const last = postsBy(accountId).find(({ replyToId }) => storedPost(replyToId)?.authorId === to);
  return !!last && !last.text.trim() && last.media.some(({ kind }) => kind === 'gif');
};

/** So few follow somebody new that no neighbour has found them yet. */
const UNKNOWN = 300;

/**
 * The organisation an account speaks for. Whoever was put at the head of a well-known one is met as that on their own
 * account too, unless they have a company of their own and this is about something else.
 */
export function speaksFor(author: StoredAccount, text = ''): Actor | undefined {
  if (!author.isPlayer) return actorOfAccount(author);
  if (author.companyId) return getActor(author.companyId);
  const led = Object.values(seats.get().byId)
    .filter(({ status }) => status === 'active')
    .toSorted((a, b) => b.since - a.since);
  const named = led.find(({ name }) => text.toLowerCase().includes(name.toLowerCase()));
  return getActor((named ?? (currentCompany() ? undefined : led[0]))?.companyId ?? '');
}

export async function audienceOfPost(
  post: StoredPost,
  author: StoredAccount,
  options: { count: number; without?: Id[]; lane?: Lane }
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
  const enough = haveSaidEnough(post);
  const fans = chaos.sample(
    Object.keys(own.followers).filter((id) => !enough.has(id)),
    4
  );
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
  const [fame] = await Promise.all([fameOf(speaksFor(author, post.text), options.lane), peopleKnown()]);
  const mood = sentiment();
  const isAtHome = getPlayer()?.home.countryCode === 'US';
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
          exclude: [
            ...Object.keys(own.blocked),
            ...without,
            ...[...enough].filter((id) => !addressed.includes(id) && !inThread.includes(id))
          ],
          preferFamiliar: true,
          suits: (actor) =>
            author.followers > UNKNOWN || actor.relation.familiarity > 0 || isAtHome || !isCompatriot(actor),
          pull: fame && ((actor) => pullOf(actor, fame, mood)),
          random: chaos
        })
  ).slice(0, options.count + 2);
  const people = new Map(cast.map((actor) => [accountOfActor(actor).handle, actor]));
  const lines = [...people]
    .map(
      ([handle, actor]) =>
        `${castLine(actor, handle, { about: post.text })}${fame ? stanceLine(actor, fame, mood, post.id) : ''}${inPassing(chaos)}${onlyShowed(accountOfActor(actor).id, author.id) ? '; words this time, their last comment was only a GIF' : ''}${own.followers[actor.id] ? '; FOLLOWS the player' : ''}${addressed.includes(actor.id) ? '; ADDRESSED by this post' : ''}${mayReply(actor) ? '' : '; CAN NOT REPLY, may quote'}`
    )
    .join('\n');
  return {
    ...{ people, lines, mayReply },
    standing: fame ? fameText(fame, post.id) : '',
    fans: (count) => (fame ? fansAmong(count, cast, fame, mood) : ''),
    fits: (text) => !fame || !asksForProof(text)
  };
}

/** Whoever stepped out of the crowd with something in mind comes back for the next posts. */
export const keepWatching = (ids: Id[], at: number): void => {
  if (ids.length)
    life.set((s) => {
      for (const id of ids) s.watchers[id] = at;
    });
};
