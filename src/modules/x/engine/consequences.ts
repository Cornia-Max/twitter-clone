import { clock, MINUTE, SECOND } from '@/kernel/clock';
import { chaos, clamp, rng } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { noteAbout, rememberActor, getActor } from '@/world/actors';
import { accountById, accountOfActor, audienceOf, findAccount, meet, patchAccount } from './accounts';
import { poisson } from './impact';
import { arrivalOf, followersAt, metricsAt, settleFollowers } from './metrics';
import { tellPlayer } from './notify';
import { personOf, pickCast } from './population';
import { bystanderWave, mentionsIn, putPosts, storedPost, writtenPost } from './posts';
import { emptyRelations, isOut, isSilenced, postIndex, posts, relations, relationsOf } from './state';
import type { Actor } from '@/contracts/actors';
import type { Id, MediaItem, Ms, Unsubscribe } from '@/contracts/common';
import type { Impact } from './impact';
import type { StoredPost } from './types';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'x.engage': { accountId: Id; postId: Id; kind: 'like' | 'repost'; actorIds: Id[] };
    'x.arrive': { accountId: Id; postId: Id; kind: 'reply' | 'quote' | 'mention' };
    'x.follow': { accountId: Id; byId: Id; postId?: Id };
    'x.unfollow': { accountId: Id; byId: Id; postId?: Id };
  }
}

export interface WrittenReply {
  by: string;
  kind: 'reply' | 'quote';
  /** 0 is the post, n the n-th entry of the same list. */
  to: number;
  text: string;
  appeal: number;
  minutes: number;
  feeling: number;
  media?: MediaItem;
}

/** People answering the player: written now, visible when their moment comes. */
export function addReplies(input: {
  post: StoredPost;
  replies: WrittenReply[];
  people: Map<string, Actor>;
  start: Ms;
  views: number;
  now: Ms;
}): StoredPost[] {
  const { post, people, start, views, now } = input;
  const written: (StoredPost | undefined)[] = [];
  for (const [i, entry] of input.replies.entries()) {
    const actor = people.get(entry.by);
    if (!actor || !(entry.text.trim() || entry.media)) {
      written.push(undefined);
      continue;
    }
    const known = rememberActor(getActor(actor.id) ?? actor);
    const parent =
      entry.kind === 'reply' && entry.to > 0 && entry.to <= i ? written[entry.to - 1] : undefined;
    const at = Math.max(
      start + clamp(entry.minutes, 0.3, 900) * MINUTE * chaos.float(0.6, 1.2),
      now + chaos.float(6, 40) * SECOND,
      parent ? parent.createdAt + chaos.float(40, 600) * SECOND : 0
    );
    const quote = entry.kind === 'quote';
    const reply = writtenPost({
      author: accountOfActor(known),
      text: entry.text,
      at,
      ...(entry.media && { media: [entry.media] }),
      ...(quote ? { quoteId: post.id } : { replyTo: parent ?? post })
    });
    reply.waves = [
      bystanderWave({
        actor: { reach: audienceOf(known) },
        appeal: clamp(entry.appeal / 10, 0, 1),
        at,
        crowd: quote ? 0 : views,
        seed: reply.id
      })
    ];
    written.push(reply);
    noteAbout(
      known.id,
      `${quote ? 'quoted' : 'answered'} the player's X post "${post.text.replace(/\s+/g, ' ').slice(0, 90)}" with "${reply.text.replace(/\s+/g, ' ').slice(0, 90)}"`,
      clamp(entry.feeling, -5, 5),
      3
    );
    const tagged = !quote && !!parent && mentionsPlayer(reply.text);
    if (!parent || tagged)
      schedule(
        'x.arrive',
        { accountId: post.authorId, postId: reply.id, kind: quote ? 'quote' : tagged ? 'mention' : 'reply' },
        { at }
      );
  }
  const out = written.filter((p): p is StoredPost => !!p);
  putPosts(out);
  return out;
}

export const mentionsPlayer = (text: string): boolean =>
  mentionsIn(text).some((handle) => !!findAccount(handle)?.isPlayer);

/** Likes and reposts trickle in; the notification says who, and how many altogether at that moment. */
export function announceLikes(post: StoredPost, impact: Impact, eager: Actor[]): void {
  const plan = (kind: 'like' | 'repost', count: number, first: Actor[]): void => {
    if (!count) return;
    const names = [...first];
    if (names.length < Math.min(count, 8))
      names.push(
        ...pickCast({
          text: post.text,
          count: Math.min(count, 8) - names.length,
          exclude: [...names.map(({ id }) => id), ...Object.keys(relationsOf(post.authorId).blocked)],
          preferFamiliar: true,
          random: chaos
        })
      );
    const ids = names.slice(0, count).map((actor) => accountOfActor(actor).id);
    const beats = count <= 4 ? ids.length : 5;
    for (let i = 0; i < beats; i++) {
      const actorIds = ids.filter((_, n) => n % beats === i);
      if (actorIds.length)
        schedule(
          'x.engage',
          { accountId: post.authorId, postId: post.id, kind, actorIds },
          {
            at: Math.max(
              clock.now() + 2 * SECOND,
              arrivalOf((i + chaos.float(0.2, 0.9)) / (beats + 0.2), impact.at, impact.tau)
            )
          }
        );
    }
  };
  plan('like', impact.likes, eager);
  plan('repost', impact.reposts, []);
}

export function moveFollowers(
  post: StoredPost,
  impact: Pick<Impact, 'at' | 'tau' | 'follows' | 'unfollows'>,
  people: { joining: Actor[]; leaving: Actor[] }
): void {
  const { authorId: accountId } = post;
  const own = relationsOf(accountId);
  const { at, tau } = impact;
  // Somebody Claude expects to follow sometimes does, even when the numbers say nobody would.
  const count = impact.follows || (people.joining.length && chaos.chance(0.3) ? 1 : 0);
  const joining = people.joining.filter(({ id }) => !own.followers[id]).slice(0, count);
  const named = Math.min(count, 7);
  if (joining.length < named)
    joining.push(
      ...pickCast({
        text: post.text,
        count: named - joining.length,
        exclude: [...joining.map(({ id }) => id), ...Object.keys(own.followers), ...Object.keys(own.blocked)],
        random: chaos
      })
    );
  for (const [i, actor] of joining.entries())
    schedule(
      'x.follow',
      { accountId, byId: accountOfActor(actor).id, postId: post.id },
      {
        at: Math.max(
          clock.now() + 5 * SECOND,
          arrivalOf((i + chaos.float(0.2, 0.9)) / (joining.length + 0.2), at, tau)
        )
      }
    );
  addFollowers(accountId, count - joining.length, at, tau, post.id);

  const leaving = [
    ...people.leaving.filter(({ id }) => own.followers[id]).map(({ id }) => id),
    ...chaos.sample(Object.keys(own.followers), 2)
  ].slice(0, impact.unfollows);
  for (const byId of new Set(leaving))
    schedule('x.unfollow', { accountId, byId, postId: post.id }, { at: at + chaos.float(0.2, 1.5) * tau });
  const strangers = accountById(accountId)?.followers ?? 0;
  const rest = Math.min(impact.unfollows - leaving.length, strangers - Object.keys(own.followers).length);
  if (rest > 0) addFollowers(accountId, -rest, at, tau, post.id);
}

/** People the player will never know by name. */
export function addFollowers(accountId: Id, amount: number, at: Ms, tau: Ms, postId?: Id): void {
  // Nobody follows a protected account without being let in.
  if (amount && !(amount > 0 && accountById(accountId)?.protected))
    patchAccount(accountId, (account) => {
      const settled = settleFollowers(account.followers, account.growth ?? [], clock.now());
      account.followers = settled.followers;
      account.growth = [...settled.growth, { at, tau, amount, postId }];
    });
}

/** The post is gone: whoever would have answered, quoted or followed because of it later never sees it. */
export function undoFuture(post: StoredPost): void {
  const now = clock.now();
  const { children, quotes } = postIndex();
  const after = (id: Id): Id[] =>
    [...(children.get(id) ?? []), ...(quotes.get(id) ?? [])].flatMap((next) => [next, ...after(next)]);
  const reactions = new Set(after(post.id));
  posts.set((s) => {
    for (const id of reactions) if (s.byId[id].createdAt > now) delete s.byId[id];
    const gone = s.byId[post.id];
    gone.metrics = metricsAt(gone.metrics, gone.waves, now);
    delete gone.waves;
  });
  patchAccount(post.authorId, (account) => {
    const own = (account.growth ?? []).filter(({ postId }) => postId === post.id);
    if (!own.length) return;
    account.followers = followersAt(account.followers, own, now);
    account.growth = account.growth?.filter(({ postId }) => postId !== post.id);
  });
}

/** Some of those a burst of attention reaches vote. Without `shares` they split the way people did before them. */
export function collectVotes(
  post: StoredPost,
  wave: { at: Ms; tau: Ms; views: number },
  shares?: number[]
): void {
  if (!post.poll) return;
  const earlier = post.pollWaves ?? [];
  const r = rng(`poll:${post.id}:${earlier.length}`);
  const votes = poisson(wave.views * r.float(0.02, 0.07), r);
  const weights = post.poll.options.map((_, i) =>
    shares
      ? Math.max(0, shares[i] ?? 0) + r.float(1, 8)
      : 1 + earlier.reduce((sum, one) => sum + one.votes[i], 0)
  );
  const total = weights.reduce((sum, w) => sum + w, 0);
  post.pollWaves = [
    ...earlier,
    { at: wave.at, tau: wave.tau, votes: weights.map((w) => Math.round((votes * w) / total)) }
  ];
}

export function setFollower(accountId: Id, byId: Id, at: Ms | null): void {
  relations.set((s) => {
    const own = (s.byAccount[accountId] ??= emptyRelations());
    if (at === null) delete own.followers[byId];
    else own.followers[byId] = at;
  });
}

const isGone = (postId: Id | undefined): boolean => !!postId && !isOut(storedPost(postId));

export const startConsequences = (): Unsubscribe[] => [
  onTask('x.engage', ({ accountId, postId, kind, actorIds }, task) => {
    const post = storedPost(postId);
    if (!isOut(post)) return;
    const { likes, reposts } = metricsAt(post.metrics, post.waves, task.at);
    tellPlayer({
      accountId,
      kind,
      postId,
      actorIds,
      total: Math.max(actorIds.length, kind === 'like' ? likes : reposts),
      at: task.at
    });
    for (const id of actorIds) {
      const actor = personOf(id);
      if (actor) noteAbout(rememberActor(actor).id, null, 0.5, 0.6);
    }
  }),
  onTask('x.arrive', ({ accountId, postId, kind }, task) => {
    const post = storedPost(postId);
    const answered = storedPost(post?.replyToId ?? post?.quoteId);
    if (isOut(post) && (!answered || isOut(answered)))
      tellPlayer({ accountId, kind, postId, actorIds: [post.authorId], at: task.at });
  }),
  onTask('x.follow', ({ accountId, byId, postId }, task) => {
    const own = relationsOf(accountId);
    const account = accountById(byId);
    if (!account || isSilenced(account) || own.followers[byId] || own.blocked[byId]) return;
    if (isGone(postId)) return;
    if (accountById(accountId)?.protected) {
      if (own.requests?.[byId]) return;
      relations.set(
        (s) => void (((s.byAccount[accountId] ??= emptyRelations()).requests ??= {})[byId] = task.at)
      );
      tellPlayer({ accountId, kind: 'follow', actorIds: [byId], text: 'wants to follow you', at: task.at });
      return;
    }
    setFollower(accountId, byId, task.at);
    const actor = meet(account);
    if (actor) noteAbout(actor.id, 'followed the player on X', 1, 3);
    tellPlayer({ accountId, kind: 'follow', actorIds: [byId], at: task.at });
  }),
  onTask('x.unfollow', ({ accountId, byId, postId }) => {
    if (!isGone(postId)) setFollower(accountId, byId, null);
  })
];
