import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { chaos, clamp } from '@/kernel/rng';
import { onTask, schedule, cancelTask } from '@/kernel/scheduler';
import { isOnline } from '@/os/connection';
import { charge } from '@/world/money';
import { methodOnFile } from '@/world/methods';
import { noteAbout } from '@/world/actors';
import { noticeWallets } from '@/world/pay';
import { accountById, actorOfAccount, meet, patchAccount, wordsOf } from './accounts';
import { addFollowers, collectVotes, setFollower, undoFuture } from './consequences';
import { learnTaste, prependOwn } from './feed';
import { poisson, promotedWave } from './impact';
import { addWave, noMetrics } from './metrics';
import { fileReport, postingBlock } from './moderation';
import { clearGone, systemNote } from './notify';
import { mentionsIn, patchPost, postsBy, putPosts, storedPost, viewPost } from './posts';
import { launchPost } from './react';
import {
  actions,
  drafts,
  emptyActions,
  emptyRelations,
  isMine,
  isOut,
  myId,
  posts,
  relations,
  relationsOf,
  statusId
} from './state';
import { topicOf } from './topics';
import type { Cents, Id, Ms, Unsubscribe } from '@/contracts/common';
import type { PaySource } from '@/contracts/money';
import type { NewXPost, ReportReason, XPost } from '@/contracts/social';
import type { ActResult, Actions, Relations, StoredPost, XDraft } from './types';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'x.publish': { draftId: Id };
  }
}

/** Refused by X, with the words X uses. */
export class XError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'XError';
  }
}

/** What the app says when the phone has no line. */
export const OFFLINE = 'Something went wrong. Check your connection and try again.';

const MAX_MEDIA = 4;
/** X counts links as 23 characters and most CJK characters and emoji as two. */
export function postLength(text: string): number {
  const withoutLinks = text.replace(/https?:\/\/\S+/g, 'x'.repeat(23));
  const segments = [...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(withoutLinks)];
  return segments.reduce((sum, { segment }) => {
    const code = segment.codePointAt(0) ?? 0;
    const light =
      code <= 4351 ||
      (code >= 8192 && code <= 8205) ||
      (code >= 8208 && code <= 8223) ||
      (code >= 8242 && code <= 8247);
    return sum + (light && !/\p{Extended_Pictographic}/u.test(segment) ? [...segment].length : 2);
  }, 0);
}
/** Subscribers and verified organisations write and edit more freely. */
export const isSubscriber = (accountId = myId()): boolean => {
  const account = accountById(accountId);
  return !!account && (!!account.plan || account.verified !== 'none');
};
export const lengthLimit = (accountId = myId()): number => (isSubscriber(accountId) ? 25_000 : 280);
/** 2 minutes 20 seconds, or three hours for subscribers. */
export const videoLimit = (accountId = myId()): Ms => (isSubscriber(accountId) ? 3 * HOUR : 140 * SECOND);

/** Everything X checks before it accepts a post. */
export function checkPost(input: NewXPost, accountId = myId(), now = clock.now()): ActResult {
  const refuse = (message: string): ActResult => ({ ok: false, message });
  if (!accountId || !accountById(accountId)) return refuse('Log in to X to post.');
  const block = postingBlock(accountId);
  if (block) return refuse(block.message);
  if (!input.text.trim() && !input.media?.length && !input.quoteId && !input.article)
    return refuse('Your post is empty.');
  if (postLength(input.text) > lengthLimit(accountId))
    return refuse('Your post is over the character limit. You’ll need to shorten it.');
  if ((input.media?.length ?? 0) > MAX_MEDIA) return refuse('Please choose either 1 GIF or up to 4 photos.');
  if (input.media?.some(({ durationMs }) => (durationMs ?? 0) > videoLimit(accountId)))
    return refuse(
      isSubscriber(accountId)
        ? 'Videos can be up to 3 hours long.'
        : 'Your video is longer than 2 minutes and 20 seconds. Subscribe to Premium to post longer videos.'
    );
  if (input.poll && input.poll.options.filter((o) => o.trim()).length < 2)
    return refuse('A poll needs at least two choices.');
  const parent = storedPost(input.replyToId);
  if (input.replyToId && parent && parent.status !== 'live' && parent.status !== 'limited')
    return refuse('Something went wrong: this post was deleted.');
  const target = parent ? accountById(parent.authorId) : undefined;
  if (target && actorOfAccount(target)?.relation.blockedPlayer)
    return refuse(`You can’t reply to @${target.handle}: they blocked you.`);
  if (input.scheduledFor && input.scheduledFor < now)
    return refuse('You can’t schedule a post to send in the past.');
  const mine = postsBy(accountId, now).filter((p) => !p.repostOfId);
  if (
    !input.media?.length &&
    mine.some(
      (p) =>
        now - p.createdAt < 12 * HOUR &&
        p.text === input.text.trim() &&
        p.replyToId === input.replyToId &&
        p.quoteId === input.quoteId &&
        !p.article
    )
  )
    return refuse('Whoops! You already said that.');
  if (mine.filter((p) => now - p.createdAt < DAY).length >= 2400)
    return refuse('You are over the daily limit for sending posts.');
  return { ok: true };
}

/** Publishes as the current player account. Throws `XError` with X's message when X would refuse. */
export function createPost(input: NewXPost, accountId = myId(), at = clock.now()): XPost {
  const allowed = checkPost(input, accountId, at);
  if (!allowed.ok || !accountId) throw new XError(allowed.ok ? 'Log in to X to post.' : allowed.message);
  const parent = storedPost(input.replyToId);
  const id = statusId(input.scheduledFor ?? at);
  const text = input.text.trim();
  const post: StoredPost = {
    id,
    authorId: accountId,
    text,
    createdAt: input.scheduledFor ?? at,
    media: input.media ?? [],
    replyToId: input.replyToId,
    rootId: parent?.rootId ?? input.replyToId ?? id,
    quoteId: input.quoteId,
    article: input.article,
    poll: input.poll && {
      options: input.poll.options
        .map((label) => label.trim())
        .filter(Boolean)
        .slice(0, 4)
        .map((label) => ({ label, votes: 0 })),
      endsAt: at + clamp(input.poll.durationMs, 5 * MINUTE, 7 * DAY)
    },
    metrics: noMetrics(),
    provenance: wordsOf(accountById(accountId)!),
    viewer: {},
    whoCanReply: input.whoCanReply ?? 'everyone',
    status: 'live',
    communityId: input.communityId,
    topic: topicOf(`${text} ${input.article?.title ?? ''}`) ?? parent?.topic
  };
  if (input.scheduledFor) {
    schedulePost(input, accountId, input.scheduledFor);
    return post;
  }
  noticeWallets(text, { where: 'X, for everybody', public: true, actorIds: [] });
  putPosts([post]);
  if (!post.replyToId) prependOwn(id, accountId);
  learnTaste(parent ?? storedPost(input.quoteId) ?? post, 2, accountId);
  launchPost(post);
  const shown = viewPost(post);
  bus.emit('x.posted', shown);
  return shown;
}

/** A thread: every post answers the one before. */
export function createThread(inputs: NewXPost[], accountId = myId()): XPost[] {
  const out: XPost[] = [];
  for (const input of inputs)
    out.push(createPost({ ...input, replyToId: out.at(-1)?.id ?? input.replyToId }, accountId));
  return out;
}

/** Within an hour of posting, a few times, like X allows its subscribers. */
export function editPost(id: Id, text: string): ActResult {
  const post = storedPost(id);
  if (!post || !isMine(post.authorId)) return { ok: false, message: 'You can only edit your own posts.' };
  // Written by the real company, on the real X.
  if (post.provenance === 'mirrored') return { ok: false, message: 'This post can no longer be edited.' };
  if (!isSubscriber(post.authorId)) return { ok: false, message: 'Subscribe to Premium to edit posts.' };
  if (clock.now() - post.createdAt > HOUR)
    return { ok: false, message: 'Posts can only be edited within an hour of posting.' };
  if (!text.trim() || postLength(text) > lengthLimit(post.authorId))
    return { ok: false, message: 'Your post is over the character limit. You’ll need to shorten it.' };
  patchPost(id, (p) => {
    p.text = text.trim();
    p.editedAt = clock.now();
  });
  return { ok: true };
}

/** "Hide reply" in the player's own conversation, and back. X tells nobody, but whoever wrote it comes to look. */
export function hideReply(id: Id): void {
  requireMe();
  const post = storedPost(id);
  const root = storedPost(post?.rootId);
  if (!post || !root || !isMine(root.authorId) || isMine(post.authorId)) return;
  const hide = !post.hiddenAt;
  patchPost(id, (p) => {
    if (hide) p.hiddenAt = clock.now();
    else delete p.hiddenAt;
  });
  const account = accountById(post.authorId);
  const actor = account && actorOfAccount(account);
  if (!hide || !account || !actor || actor.real) return;
  const known = meet(account);
  if (known && post.status === 'live')
    noteAbout(known.id, `the player hid their reply "${post.text.slice(0, 80)}" on X`, -6, 1);
}

/** Who may answer from now on. What is there stays; whoever is not let in any more has nothing to say later either. */
export function setWhoCanReply(id: Id, who: XPost['whoCanReply']): void {
  requireMe();
  const post = storedPost(id);
  if (!post || !isMine(post.authorId)) return;
  patchPost(id, (p) => void (p.whoCanReply = who));
  if (who === 'everyone') return;
  const { following } = relationsOf(post.authorId);
  unsay((reply) => {
    if (!reply.replyToId || reply.rootId !== post.rootId) return false;
    const account = accountById(reply.authorId);
    if (who === 'following') return !following[reply.authorId];
    if (who === 'verified') return (account?.verified ?? 'none') === 'none';
    return !mentionsIn(post.text).includes(account?.handle.toLowerCase() ?? '');
  });
}

/** Words that are written for later and that nobody has seen are never said. */
function unsay(which: (post: StoredPost) => boolean): void {
  const now = clock.now();
  const gone = Object.values(posts.get().byId).filter(
    (post) => post.createdAt > now && !isMine(post.authorId) && which(post)
  );
  if (!gone.length) return;
  const ids = new Set(gone.map(({ id }) => id));
  posts.set((s) => {
    for (const id of ids) delete s.byId[id];
  });
}

export function deletePost(id: Id): void {
  const post = storedPost(id);
  if (!post || !isMine(post.authorId)) return;
  cancelTask(`x.judge:${id}`);
  undoFuture(post);
  patchPost(id, (p) => {
    p.status = 'deleted';
    p.statusReason = 'This Post was deleted by the Post author.';
  });
  if (accountById(post.authorId)?.pinnedPostId === id)
    patchAccount(post.authorId, (a) => void delete a.pinnedPostId);
  clearGone();
}

/* ------------------------------------------------------- toggles -------------------------------------------------- */

/** `accountId`: somebody else of the player's accounts acts, for example the one of a company its staff looks after. */
const requireMe = (accountId?: Id): Id => {
  const id = accountId ?? myId();
  if (!id) throw new XError('Log in to X first.');
  const block = postingBlock(id);
  if (block) throw new XError(block.message);
  // The staff of a company sit at computers of their own.
  if (!accountId && !isOnline()) throw new XError(OFFLINE);
  return id;
};

/** Returns whether the action is now on. */
function toggle(kind: keyof Actions, postId: Id, as?: Id): boolean {
  const accountId = requireMe(as);
  let on = false;
  actions.set((s) => {
    const mine = (s.byAccount[accountId] ??= emptyActions());
    on = !mine[kind][postId];
    if (on) mine[kind][postId] = clock.now();
    else delete mine[kind][postId];
  });
  return on;
}

/** Bystanders of this world notice kindness; real people are never told anything. */
function touchAuthor(post: StoredPost | undefined, sentiment: number, familiarity: number): void {
  const account = accountById(post?.authorId);
  const actor = account && actorOfAccount(account);
  if (!account || !actor || (actor.real && actor.kind === 'public_figure')) return;
  const known = meet(account);
  if (known) noteAbout(known.id, null, sentiment, familiarity);
  if (!actor.real) maybeFollowBack(account.id, 0.03);
}

export function like(id: Id, as?: Id): void {
  const post = storedPost(id);
  if (toggle('liked', id, as)) {
    learnTaste(post, 1, as);
    touchAuthor(post, 0.6, 0.5);
  } else learnTaste(post, -0.8, as);
}

/** The small "not for me" arrow on replies: private, but it sinks the reply and sours the mood a little. */
export function dislike(id: Id): void {
  const post = storedPost(id);
  if (toggle('disliked', id)) {
    learnTaste(post, -1);
    touchAuthor(post, -0.8, 0);
  }
}

export function bookmark(id: Id): void {
  if (toggle('bookmarked', id)) learnTaste(storedPost(id), 1.5);
}

/** "Not interested in this post". */
export function hidePost(id: Id): void {
  if (toggle('hidden', id)) learnTaste(storedPost(id), -2);
}

export function repost(id: Id, as?: Id): void {
  const accountId = requireMe(as);
  const post = storedPost(id);
  if (!post) return;
  const entry = `rt_${accountId}_${id}`;
  if (toggle('reposted', id, accountId)) {
    putPosts([
      {
        id: entry,
        authorId: accountId,
        text: '',
        createdAt: clock.now(),
        media: [],
        rootId: entry,
        repostOfId: id,
        metrics: noMetrics(),
        provenance: wordsOf(accountById(accountId)!),
        viewer: {},
        whoCanReply: 'everyone',
        status: 'live'
      }
    ]);
    learnTaste(post, 2, accountId);
    touchAuthor(post, 1.5, 1.5);
    // The player's followers see it: people of this world gain a little reach from that.
    if (post.provenance === 'fictional' || post.provenance === 'simulated') {
      const views = Math.round((accountById(accountId)?.followers ?? 0) * chaos.float(0.02, 0.08));
      const at = clock.now();
      patchPost(id, (p) =>
        addWave(p, { at, tau: 2 * HOUR, views, likes: poisson(views * 0.015, chaos) }, at)
      );
    }
  } else posts.set((s) => void delete s.byId[entry]);
}

export function vote(postId: Id, option: number): void {
  requireMe();
  patchPost(postId, (p) => {
    if (p.poll && p.poll.playerVote === undefined && p.poll.endsAt > clock.now() && p.poll.options[option])
      p.poll.playerVote = option;
  });
}

export function pinPost(id: Id | null, as?: Id): void {
  const accountId = requireMe(as);
  patchAccount(accountId, (a) => {
    if (id && a.pinnedPostId !== id) a.pinnedPostId = id;
    else delete a.pinnedPostId;
  });
}

/* ------------------------------------------------------- people --------------------------------------------------- */

function toggleRelation(kind: Exclude<keyof Relations, 'requests'>, targetId: Id, as?: Id): boolean {
  const accountId = requireMe(as);
  if (targetId === accountId) return false;
  let on = false;
  relations.set((s) => {
    const own = (s.byAccount[accountId] ??= emptyRelations());
    on = !own[kind][targetId];
    if (on) own[kind][targetId] = clock.now();
    else delete own[kind][targetId];
  });
  return on;
}

/** Following back is something small accounts do for people they recognise, not a reward for following. */
function maybeFollowBack(targetId: Id, base: number, accountId = myId()): void {
  const account = accountById(targetId);
  const actor = actorOfAccount(account);
  if (!accountId || !account || !actor || actor.real || relationsOf(accountId).followers[targetId]) return;
  const close = actor.relation.familiarity / 120 + Math.max(0, actor.relation.sentiment) / 300;
  const small = account.followers < 800 ? 1.4 : account.followers > 20_000 ? 0.1 : 0.7;
  if (chaos.chance(clamp((base + close) * small, 0, 0.6)))
    schedule(
      'x.follow',
      { accountId, byId: targetId },
      { in: chaos.float(2, 400) * MINUTE, key: `x.follow:${accountId}:${targetId}` }
    );
}

export function follow(targetId: Id, as?: Id): void {
  const account = accountById(targetId);
  if (actorOfAccount(account)?.relation.blockedPlayer)
    throw new XError('You have been blocked from following this account at their request.');
  if (!toggleRelation('following', targetId, as)) return;
  learnTaste(postsBy(targetId)[0], 2, as);
  if (account) {
    const actor = actorOfAccount(account);
    if (actor && !actor.real) {
      const known = meet(account);
      if (known) noteAbout(known.id, 'the player followed them on X', 1, 2);
      maybeFollowBack(targetId, 0.09, as);
    }
  }
}

export function block(targetId: Id, as?: Id): void {
  const accountId = requireMe(as);
  if (!toggleRelation('blocked', targetId, accountId)) return;
  setFollower(accountId, targetId, null);
  relations.set((s) => void delete s.byAccount[accountId]?.following[targetId]);
  const account = accountById(targetId);
  const actor = actorOfAccount(account);
  if (account && actor && !actor.real) {
    const known = meet(account);
    if (known) noteAbout(known.id, 'the player blocked them on X', -12, 2);
  }
  unsay((post) => post.authorId === targetId);
  clearGone();
}
export function mute(targetId: Id): void {
  if (toggleRelation('muted', targetId)) clearGone();
}
/** The bell on a profile. */
export const toggleAlerts = (targetId: Id): void => void toggleRelation('alerts', targetId);
/** "Remove this follower". */
export const removeFollower = (targetId: Id): void => setFollower(requireMe(), targetId, null);

export function report(target: { postId?: Id; accountId?: Id }, reason: ReportReason, detail?: string): void {
  const byId = myId();
  const accountId = target.accountId ?? storedPost(target.postId)?.authorId;
  if (byId && accountId) fileReport({ postId: target.postId, accountId, byId, reason, detail });
}

/* -------------------------------------------------- drafts & schedule ---------------------------------------------- */

export function saveDraft(input: NewXPost, id: Id = newId('draft'), accountId = myId()): Id {
  if (accountId)
    drafts.set((s) => {
      s.drafts = [
        { id, accountId, input, savedAt: clock.now() },
        ...s.drafts.filter((d) => d.id !== id)
      ].slice(0, 100);
    });
  return id;
}
export const deleteDraft = (id: Id): void =>
  drafts.set((s) => void (s.drafts = s.drafts.filter((d) => d.id !== id)));

function schedulePost(input: NewXPost, accountId: Id, at: Ms): XDraft {
  const draft: XDraft = {
    id: newId('sched'),
    accountId,
    input: { ...input, scheduledFor: at },
    savedAt: clock.now()
  };
  drafts.set((s) => void s.scheduled.push(draft));
  schedule('x.publish', { draftId: draft.id }, { at, key: `x.publish:${draft.id}` });
  return draft;
}
export function unschedule(id: Id): void {
  cancelTask(`x.publish:${id}`);
  drafts.set((s) => void (s.scheduled = s.scheduled.filter((d) => d.id !== id)));
}

/* ------------------------------------------------------ promotion -------------------------------------------------- */

/** Buys reach. The auction decides what the money is worth; a dull ad pays more per view. */
export function boost(
  postId: Id,
  budgetCents: Cents,
  days: number,
  source: PaySource | null = methodOnFile('x')
): { ok: boolean; message?: string } {
  const post = storedPost(postId);
  const now = clock.now();
  if (!post || !isMine(post.authorId) || !isOut(post, now))
    return { ok: false, message: 'Only your own posts can be promoted.' };
  if (post.status !== 'live')
    return { ok: false, message: 'This post isn’t eligible: it doesn’t follow X Ads policies.' };
  if (postingBlock(post.authorId)) return { ok: false, message: 'Your account isn’t eligible for X Ads.' };
  if (!Number.isInteger(budgetCents) || budgetCents < 500)
    return { ok: false, message: 'The minimum budget is $5.00.' };
  if (!(days >= 1 && days <= 60)) return { ok: false, message: 'Choose a duration of 1 to 60 days.' };
  if (!source) return { ok: false, message: 'Add a payment method to promote your post.' };
  const paid = charge({
    source,
    amountCents: budgetCents,
    merchant: 'X Ads',
    memo: `Promoted post, ${days} ${days === 1 ? 'day' : 'days'}`,
    category: 'marketing',
    ref: postId
  });
  if (!paid.ok) return { ok: false, message: paid.message };
  // How it did by itself is the best guess at how strangers will take it.
  const organic = post.waves?.at(-1);
  const quality = organic && organic.views > 0 ? clamp((organic.likes / organic.views) * 14, 0.1, 1) : 0.35;
  const { follows, ...wave } = promotedWave({
    seed: `${postId}:${now}`,
    at: now + 12 * MINUTE,
    budgetCents,
    days,
    quality
  });
  patchPost(postId, (p) => {
    addWave(p, wave, now);
    collectVotes(p, wave);
    p.promoted = true;
  });
  addFollowers(post.authorId, follows, wave.at, wave.tau, { postId });
  return { ok: true };
}

export const startPublishing = (): Unsubscribe[] => [
  onTask('x.publish', ({ draftId }, task) => {
    const draft = drafts.get().scheduled.find((d) => d.id === draftId);
    if (!draft) return;
    unschedule(draftId);
    const { scheduledFor: _at, ...input } = draft.input;
    try {
      createPost(input, draft.accountId, task.at);
    } catch (error) {
      // Refused (locked, duplicate): keep the text as a draft, as X does.
      if (!(error instanceof XError)) throw error;
      saveDraft(input, undefined, draft.accountId);
      systemNote(
        draft.accountId,
        'system',
        `Your scheduled post was not sent. ${error.message} It is saved in your drafts.`,
        undefined,
        task.at
      );
    }
  })
];
