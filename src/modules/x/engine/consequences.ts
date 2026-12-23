import { clock, DAY, MINUTE, SECOND } from '@/kernel/clock';
import { chaos, clamp, rng } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { noteAbout, rememberActor, getActor } from '@/world/actors';
import { inWords } from '@/world/pictures/look';
import { accountById, accountOfActor, audienceOf, findAccount, meet, patchAccount } from './accounts';
import { momentOf, votesOn } from './crowd';
import { poisson } from './impact';
import { arrivalOf, followersAt, metricsAt, settleFollowers } from './metrics';
import { tellPlayer } from './notify';
import { makePiece } from './pictures';
import { personOf, pickCast } from './population';
import { bystanderWave, mentionsIn, putPosts, storedPost, writtenPost } from './posts';
import { emptyRelations, isMine, isOut, isSilenced, postIndex, posts, relations, relationsOf } from './state';
import type { Actor } from '@/contracts/actors';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Extras, Said } from './crowd';
import type { Impact } from './impact';
import type { FollowerWave, StoredPost } from './types';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'x.engage': { accountId: Id; postId: Id; kind: 'like' | 'repost'; actorIds: Id[] };
    'x.arrive': { accountId: Id; postId: Id; kind: 'reply' | 'quote' | 'mention' };
    /** `more`: how many without a name came since the last one who has one. */
    'x.follow': { accountId: Id; byId: Id; postId?: Id; more?: number };
    'x.unfollow': { accountId: Id; byId: Id; postId?: Id };
  }
}

export interface WrittenReply extends Said, Extras {
  kind: 'reply' | 'quote';
  /** -5 to 5: how they feel about the player afterwards. */
  feeling: number;
  /** Pasted everywhere by somebody who sells something: X puts it behind "Show probable spam". */
  spam?: boolean;
}

/**
 * People answering the player: written now, visible when their moment comes. `existing` is what stood there before and
 * has the numbers below the new ones. What comes back has the places of `replies`.
 */
export function addReplies(input: {
  post: StoredPost;
  existing?: StoredPost[];
  replies: (WrittenReply | undefined)[];
  people: Map<string, Actor>;
  start: Ms;
  tau: Ms;
  /** The first of them comes within a minute. */
  soon?: boolean;
  /** They stood there before the player came: nobody announces them now. */
  quiet?: boolean;
  views: number;
  now: Ms;
}): StoredPost[] {
  const { post, existing = [], people, start, tau, views, now, quiet } = input;
  const written: (StoredPost | undefined)[] = [...existing];
  const count = input.replies.filter(Boolean).length;
  let place = 0;
  for (const entry of input.replies) {
    const actor = entry && people.get(entry.by);
    if (!entry || !actor || !(entry.text.trim() || entry.media || entry.picture || entry.shot || entry.gif)) {
      written.push(undefined);
      continue;
    }
    const known = rememberActor(getActor(actor.id) ?? actor);
    const quote = entry.kind === 'quote';
    const parent = !quote && entry.to > 0 ? written[Math.round(entry.to) - 1] : undefined;
    const planned = momentOf(place++, count, start, tau, input.soon);
    const at = quiet
      ? Math.max(Math.min(planned, now - MINUTE), (parent ?? post).createdAt + 30 * SECOND)
      : Math.max(
          planned,
          now + chaos.float(3, 14) * SECOND,
          parent ? parent.createdAt + chaos.float(40, 600) * SECOND : 0
        );
    const reply = writtenPost({
      author: accountOfActor(known),
      text: entry.text,
      at,
      ...(entry.media && { media: [entry.media] }),
      ...(quote ? { quoteId: post.id } : { replyTo: parent ?? post, quoteId: entry.quoteId })
    });
    if (entry.point) reply.point = entry.point;
    Object.assign(reply, votesOn(entry.poll, at, Math.max(20, views * 0.03)));
    if (entry.spam) reply.status = 'limited';
    if (entry.picture || entry.shot || entry.gif) reply.making = true;
    reply.waves = [
      bystanderWave({
        actor: { reach: audienceOf(known) },
        appeal: entry.spam ? 0 : clamp(entry.appeal / 10, 0, 1),
        at,
        crowd: quote ? 0 : views,
        seed: reply.id
      })
    ];
    written.push(reply);
    if (entry.spam) continue;
    noteAbout(
      known.id,
      `${quote ? 'quoted' : 'answered'} the player's X post "${inWords(post.text, post.media).replace(/\s+/g, ' ').slice(0, 120)}" with "${reply.text.replace(/\s+/g, ' ').slice(0, 90)}"`,
      clamp(entry.feeling, -5, 5),
      3
    );
    const tagged = !quote && !!parent && mentionsPlayer(reply.text);
    // Whoever answers the player's own comment in the thread answers the player.
    const own = !!parent && isMine(parent.authorId);
    if (!quiet && (!parent || tagged || own))
      schedule(
        'x.arrive',
        {
          accountId: own ? parent.authorId : post.authorId,
          postId: reply.id,
          kind: quote ? 'quote' : tagged ? 'mention' : 'reply'
        },
        { at }
      );
  }
  const fresh = written.slice(existing.length);
  putPosts(fresh.filter((p): p is StoredPost => !!p));
  for (const [i, reply] of fresh.entries()) {
    const { picture, shot, gif } = input.replies[i] ?? {};
    if (reply && (picture || shot || gif)) makePiece(reply.id, { picture, shot, gif });
  }
  return fresh.filter((p): p is StoredPost => !!p);
}

export const mentionsPlayer = (text: string): boolean =>
  mentionsIn(text).some((handle) => !!findAccount(handle)?.isPlayer);

/** The first like is told at once, then fewer and fewer times: the 4th, the 15th, the 60th ... */
export function beatsOf(count: number): number[] {
  if (count <= 4) return Array.from({ length: count }, (_, i) => i + 1);
  const out: number[] = [];
  for (let n = 1; n < count * 0.9; n *= 3.9) out.push(Math.round(n));
  return out;
}

/** Likes and reposts trickle in; the notification says who, and how many altogether at that moment. */
export function announceLikes(post: StoredPost, impact: Impact, eager: Actor[]): void {
  const plan = (kind: 'like' | 'repost', count: number, first: Actor[]): void => {
    if (!count) return;
    const names = [...first];
    const beats = beatsOf(count);
    const known = Math.min(count, Math.max(8, beats.length));
    if (names.length < known)
      names.push(
        ...pickCast({
          text: post.text,
          count: known - names.length,
          exclude: [...names.map(({ id }) => id), ...Object.keys(relationsOf(post.authorId).blocked)],
          preferFamiliar: true,
          random: chaos
        })
      );
    const ids = names.slice(0, count).map((actor) => accountOfActor(actor).id);
    for (const [i, nth] of beats.entries()) {
      const actorIds = ids.filter((_, n) => n % beats.length === i);
      if (actorIds.length)
        schedule(
          'x.engage',
          { accountId: post.authorId, postId: post.id, kind, actorIds },
          {
            at: Math.max(
              clock.now() + (2 + 7 * i) * SECOND,
              arrivalOf((nth - chaos.float(0.1, 0.8)) / (count + 0.2), impact.at, impact.tau)
            )
          }
        );
    }
  };
  plan('like', impact.likes, eager);
  plan('repost', impact.reposts, []);
}

/** New followers: some with a name, each with a notification that counts who came since the last one, the rest a number. */
export function welcome(
  accountId: Id,
  input: { count: number; joining: Actor[]; text: string; at: Ms; tau: Ms; postId?: Id }
): void {
  const { at, tau, postId, text } = input;
  const own = relationsOf(accountId);
  const joining = input.joining.filter(({ id }) => !own.followers[id] && !own.blocked[id]);
  const count = Math.max(input.count, joining.length);
  const named = Math.min(count, 7);
  if (joining.length < named)
    joining.push(
      ...pickCast({
        text,
        count: named - joining.length,
        exclude: [...joining.map(({ id }) => id), ...Object.keys(own.followers), ...Object.keys(own.blocked)],
        random: chaos
      })
    );
  const nameless = count - joining.length;
  const closed = !!accountById(accountId)?.protected;
  let told = 0;
  for (const [i, actor] of joining.entries()) {
    const share = Math.min(
      0.97,
      nameless ? ((i + 1) / joining.length) ** 2.2 : (i + chaos.float(0.2, 0.9)) / (joining.length + 0.2)
    );
    const more = closed ? 0 : Math.round(nameless * share) - told;
    told += more;
    schedule(
      'x.follow',
      { accountId, byId: accountOfActor(actor).id, postId, ...(more && { more }) },
      { at: Math.max(clock.now() + (5 + 9 * i) * SECOND, arrivalOf(share, at, tau)) }
    );
  }
  addFollowers(accountId, nameless, at, tau, { postId });
}

export function moveFollowers(
  post: StoredPost,
  impact: Pick<Impact, 'at' | 'tau' | 'follows' | 'unfollows'>,
  people: { joining: Actor[]; leaving: Actor[] }
): void {
  const { authorId: accountId } = post;
  const own = relationsOf(accountId);
  const { at, tau } = impact;
  welcome(accountId, {
    ...{ at, tau, postId: post.id, text: post.text },
    count: impact.follows,
    joining: people.joining
  });

  const annoyed = people.leaving.filter(({ id }) => own.followers[id]).map(({ id }) => id);
  const leaving = [...annoyed, ...chaos.sample(Object.keys(own.followers), 2)].slice(
    0,
    Math.max(annoyed.length, impact.unfollows)
  );
  for (const byId of new Set(leaving))
    schedule('x.unfollow', { accountId, byId, postId: post.id }, { at: at + chaos.float(0.2, 1.5) * tau });
  const strangers = accountById(accountId)?.followers ?? 0;
  const rest = Math.min(impact.unfollows - leaving.length, strangers - Object.keys(own.followers).length);
  if (rest > 0) addFollowers(accountId, -rest, at, tau, { postId: post.id });
}

/** People the player will never know by name. */
export function addFollowers(
  accountId: Id,
  amount: number,
  at: Ms,
  tau: Ms,
  because: Pick<FollowerWave, 'postId' | 'placeId'> = {}
): void {
  // Nobody follows a protected account without being let in.
  if (amount && !(amount > 0 && accountById(accountId)?.protected))
    patchAccount(accountId, (account) => {
      const settled = settleFollowers(account.followers, account.growth ?? [], clock.now());
      account.followers = settled.followers;
      account.growth = [...settled.growth, { at, tau, amount, ...because }];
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
    // Its picture is not finished yet. A notification stands for something that can be opened.
    if (post && (post.making || post.createdAt > task.at))
      return clock.now() - post.createdAt < DAY
        ? { retryIn: Math.max(5 * SECOND, post.createdAt - clock.now()) }
        : undefined;
    const answered = storedPost(post?.replyToId ?? post?.quoteId);
    if (isOut(post) && (!answered || isOut(answered)))
      tellPlayer({
        accountId,
        kind,
        postId,
        actorIds: [post.authorId],
        at: Math.max(task.at, post.createdAt)
      });
    return undefined;
  }),
  onTask('x.follow', ({ accountId, byId, postId, more }, task) => {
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
    tellPlayer({ accountId, kind: 'follow', actorIds: [byId], more, at: task.at });
  }),
  onTask('x.unfollow', ({ accountId, byId, postId }) => {
    if (!isGone(postId)) setFollower(accountId, byId, null);
  })
];
