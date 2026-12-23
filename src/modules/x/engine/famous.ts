import { clock, DAY, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { chaos, clamp } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { converse, strikesOf } from '@/world/actors';
import { officeOf, officialOf } from '@/world/governments';
import { attentionOf } from '@/world/governments/voice';
import { publishHeadline } from '@/world/headlines';
import { accountById, actorOfAccount, findAccount, meet, playerLine } from './accounts';
import { CATALOGUE } from './catalogue';
import { onClaudeTask } from './claude-task';
import { collectVotes, welcome } from './consequences';
import { withinReach } from './impact';
import { addWave, finalMetrics } from './metrics';
import { makePiece, seePictures, withPictures } from './pictures';
import {
  ancestorsOf,
  bystanderWave,
  mentionsIn,
  patchPost,
  postsBy,
  putPosts,
  readersOf,
  storedPost,
  writtenPost
} from './posts';
import { addPulse, pulseWeight, standingOf } from './reputation';
import { isMine } from './state';
import { lookup } from './sync';
import { topicOf } from './topics';
import type { Actor, TranscriptLine } from '@/contracts/actors';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { SocialService } from '@/contracts/social';
import type { StoredAccount, StoredPost, Wave } from './types';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** Somebody real is spoken to. */
    'x.real': { postId: Id; realId: Id };
    /** Somebody real comes across a post that got around. */
    'x.guest': { postId: Id; handle: string; named: boolean };
    /** They delete their own answer. */
    'x.takenback': { postId: Id };
  }
}

/* Real organisations and public figures: rare, and an event when they come. Their words are marked as simulated. */

/** Those a post talks to. */
function realTargets(post: StoredPost): StoredAccount[] {
  const ids = [
    storedPost(post.replyToId)?.authorId,
    storedPost(post.quoteId)?.authorId,
    ...mentionsIn(post.text).map((handle) => findAccount(handle)?.id)
  ];
  return [...new Set(ids)]
    .map((id) => accountById(id))
    .filter((a): a is StoredAccount => !!a && !a.isPlayer)
    .filter((account) => {
      const actor = actorOfAccount(account);
      return !!actor?.real && actor.simulatable;
    });
}

/** They get thousands of mentions. Being known to them, being known at all and being talked about are what helps. */
export function chanceOfAnswer(actor: Pick<Actor, 'kind' | 'reach' | 'relation'>, post: StoredPost): number {
  const standing = standingOf(post.authorId);
  const { familiarity, sentiment } = actor.relation;
  const crowd = clamp(1.6 - Math.log10(actor.reach + 10) * 0.16, 0.3, 1);
  const chance =
    0.012 +
    (actor.kind === 'org' ? 0.015 : 0) +
    Math.min(0.2, Math.log10(withinReach(standing) + 1) ** 2 * 0.007) +
    familiarity * 0.006 +
    standing.buzz * 0.25;
  return clamp(chance * crowd * (sentiment < -30 ? 0.2 : 1), 0, 0.85);
}

/** Whoever governs reads what is said to them here, until they have had enough of it for a day. */
function chanceOfAttention(actor: Actor, real: StoredAccount): number {
  const today = postsBy(real.id).filter(
    ({ provenance, createdAt }) => provenance !== 'mirrored' && clock.now() - createdAt < DAY
  ).length;
  return clamp(0.9 - today * 0.13 - strikesOf(actor) * 0.12, 0.05, 0.9);
}

export function callReal(post: StoredPost): void {
  // Named with an @ before anybody has opened their profile.
  for (const handle of mentionsIn(post.text))
    if (officialOf(handle) && !findAccount(handle))
      void lookup(handle).then((found) => {
        if (found && chaos.chance(0.85))
          schedule('x.real', { postId: post.id, realId: found.id }, { in: chaos.float(20, 90) * SECOND });
      });
  for (const real of realTargets(post)) {
    // Companies and stars are asked all at once by the `brands` module, or each of them would answer twice.
    if (tryService('brands')?.hears(real.handle)) continue;
    const actor = actorOfAccount(real);
    if (
      actor &&
      chaos.chance(
        Math.max(chanceOfAnswer(actor, post), officeOf(actor) ? chanceOfAttention(actor, real) : 0)
      )
    )
      schedule('x.real', { postId: post.id, realId: real.id }, { in: chaos.float(20, 90) * SECOND });
  }
}

/** Named without an @, the way everybody talks about them. */
const namedIn = (text: string): string[] =>
  CATALOGUE.filter(({ handle, name }) =>
    [handle, name].some(
      (one) => one.length > 3 && new RegExp(`(?<![\\w@])${one.replace(/\W/g, '\\$&')}(?!\\w)`, 'i').test(text)
    )
  ).map(({ handle }) => handle);

/** They read about everything near their work, not only what is filed under one word. */
const NEAR: Record<string, string[]> = {
  ai: ['ai', 'tech', 'dev'],
  dev: ['ai', 'tech', 'dev'],
  tech: ['ai', 'tech']
};

/** A post has got around so far that people with millions of followers have it on their screen. */
export function inviteGuests(
  post: StoredPost,
  reaction: { views: number; start: Ms; tau: Ms; pull: number }
): void {
  if (tryService('brands')) return;
  const { views, start, tau, pull } = reaction;
  const size = Math.log10(views + 1);
  const named = namedIn(post.text);
  const topic = post.topic ?? topicOf(post.text);
  const near = topic ? (NEAR[topic] ?? [topic]) : [];
  const around = CATALOGUE.filter((one) => near.includes(one.topic) && !named.includes(one.handle)).map(
    ({ handle }) => handle
  );
  const invite = (handle: string | undefined, chance: number, isNamed: boolean): void => {
    if (!handle || !chaos.chance(clamp(chance, 0, 0.7) * (0.4 + pull))) return;
    schedule(
      'x.guest',
      { postId: post.id, handle, named: isNamed },
      { at: Math.max(clock.now() + MINUTE, start + tau * chaos.float(0.15, 0.9)) }
    );
  };
  invite(named.length ? chaos.pick(named) : undefined, (size - 3) * 0.22, true);
  invite(around.length ? chaos.pick(around) : undefined, (size - 4.5) * 0.3, false);
}

/** Whether they say something, and what. `when` it is out. */
async function speak(
  post: StoredPost,
  real: StoredAccount,
  at: Ms,
  situation: string
): Promise<{ text: string; when: Ms } | null> {
  const actor = meet(real);
  if (!actor?.simulatable) return null;
  const line = (p: StoredPost): TranscriptLine => ({
    from: isMine(p.authorId) ? 'player' : p.authorId === real.id ? 'actor' : 'other',
    name: accountById(p.authorId)?.name,
    text: withPictures(p),
    at: p.createdAt
  });
  const said = [...ancestorsOf(post), post];
  await seePictures(said.slice(-3));
  const office = officeOf(actor);
  const transcript = said.map(line);
  const answer = await converse({
    actorId: actor.id,
    channel: 'x_public',
    transcript,
    theirJob: !!office,
    situation: office ? `${attentionOf(office, 'public', transcript)} ${situation}` : situation
  });
  const text = answer.messages[0];
  if (answer.decision !== 'reply' || !text || storedPost(post.id)?.status !== 'live') return null;
  return { text, when: Math.max(at, clock.now()) + Math.min(answer.delayMs, 36 * HOUR) };
}

/** They answer whoever calls them, thousands of times a day. Nobody has those answers in their feed. */
const ON_CALL = new Set(['grok', 'askperplexity', 'threadreaderapp']);

/** How many have an answer of theirs on the screen: the larger the account, the smaller the part that sees answers. */
const readersOfAnswer = ({ handle, followers }: StoredAccount): number =>
  ON_CALL.has(handle.toLowerCase())
    ? chaos.float(60, 900)
    : followers * chaos.float(0.003, 0.014) * Math.min(1.5, (Math.max(1, followers) / 1_000_000) ** -0.2);

function waveOfAnswer(readers: number, at: Ms): Wave {
  const likes = Math.round(readers * chaos.float(0.005, 0.022));
  return {
    at,
    tau: chaos.float(60, 240) * MINUTE,
    views: Math.round(readers),
    likes,
    reposts: Math.round(likes * chaos.float(0.02, 0.08)),
    replies: Math.min(90, Math.round(likes * chaos.float(0.004, 0.03))),
    quotes: 0,
    bookmarks: Math.round(likes * chaos.float(0.01, 0.05))
  };
}

/** Their words are out, and everybody who reads them comes to look. */
function publish(
  post: StoredPost,
  real: StoredAccount,
  said: { text: string; when: Ms; picture?: string },
  quote: boolean,
  /** The post in the same thread they answer instead. */
  parent?: StoredPost
): Id {
  const { text, when, picture } = said;
  const reply = writtenPost({
    author: real,
    text,
    at: when,
    ...(quote ? { quoteId: post.id } : { replyTo: parent ?? post })
  });
  const readers = readersOfAnswer(real) + readersOf(post) * chaos.float(0.02, 0.2);
  reply.waves = [
    quote
      ? bystanderWave({ actor: { reach: real.followers }, appeal: 0.4, at: when, seed: reply.id })
      : waveOfAnswer(readers, when)
  ];
  if (picture) reply.making = true;
  putPosts([reply]);
  if (picture) makePiece(reply.id, { picture });
  schedule(
    'x.arrive',
    { accountId: post.authorId, postId: reply.id, kind: quote ? 'quote' : parent ? 'mention' : 'reply' },
    { at: when }
  );
  if (parent) return reply.id;
  // Their followers now see the player's post too: an answer is shown below what it answers.
  const views = Math.round(
    quote
      ? real.followers * chaos.float(0.0015, 0.008)
      : readersOfAnswer(real) + readers * chaos.float(0.4, 0.7)
  );
  const likes = Math.round(views * chaos.float(0.004, 0.015));
  const wave = {
    at: when,
    tau: 3 * HOUR,
    views,
    likes,
    reposts: Math.round(likes * chaos.float(0.05, 0.14)),
    quotes: Math.round(likes * chaos.float(0.005, 0.03)),
    bookmarks: Math.round(likes * chaos.float(0.02, 0.09))
  };
  patchPost(post.id, (p) => {
    addWave(p, wave, clock.now());
    collectVotes(p, wave);
  });
  // Whoever opens the answer reads the conversation from its beginning.
  for (const above of quote ? [] : ancestorsOf(post))
    if (above.provenance !== 'mirrored')
      patchPost(above.id, (p) => {
        const part = chaos.float(0.5, 0.9);
        const liked = Math.round(likes * part * chaos.float(0.3, 0.9));
        addWave(
          p,
          {
            at: when,
            tau: wave.tau,
            views: Math.round(views * part),
            likes: liked,
            reposts: Math.round(liked * 0.05)
          },
          clock.now()
        );
      });
  addPulse({ at: when, weight: pulseWeight(views), mood: 0.2 });
  // Hardly one in two thousand stays, and out of a crowd like that it still is a crowd.
  const staying = Math.round(views * chaos.float(0.0002, 0.0007));
  if (staying)
    welcome(post.authorId, {
      count: staying,
      joining: [],
      text: post.text,
      at: when,
      tau: wave.tau,
      postId: post.id
    });
  if (views < 1500) return reply.id;
  const because = `@${real.handle} (${real.name}) just ${quote ? 'quoted' : 'answered'} it with "${text.slice(0, 200)}", and their followers pour in: many talk about that, take sides, or want a piece of the attention.`;
  for (const [count, wait] of views > 40_000
    ? [
        [14, 2],
        [12, 70]
      ]
    : [[Math.round(2 + Math.log10(views)), 3]])
    schedule('x.crowd', { postId: post.id, count, over: 2 * HOUR, because }, { at: when + wait * MINUTE });
  const author = accountById(post.authorId);
  if (author && real.followers > 2_000_000)
    publishHeadline({
      at: when,
      title: `${real.name} ${quote ? 'shares' : 'answers'} a post by @${author.handle} on X`,
      facts: `@${author.handle} wrote on X: "${post.text.slice(0, 240)}". ${real.name} ${quote ? 'quoted' : 'answered'} it: "${text.slice(0, 240)}".`,
      kind: 'other',
      about: 'player',
      importance: clamp(0.12 + (Math.log10(real.followers) - 6) * 0.1, 0.1, 0.4),
      tags: ['x', real.handle]
    });
  return reply.id;
}

/** The same for somebody whose words were written elsewhere, see `SocialService.comeBy`. */
export const comeBy: SocialService['comeBy'] = ({
  postId,
  accountId,
  handle,
  does,
  text,
  toPostId,
  picture,
  at
}) => {
  const post = storedPost(postId);
  const real = findAccount(handle);
  if (!post || !real || real.isPlayer || post.status !== 'live') return undefined;
  if (does === 'reply' || does === 'quote')
    return text
      ? publish(post, real, { text, when: at, picture }, does === 'quote', storedPost(toPostId))
      : undefined;
  if (does === 'follow') schedule('x.follow', { accountId, byId: real.id, postId }, { at });
  else if (does === 'delete') {
    // Only words of this world can be taken back; what stands on the real X stays as it is.
    const own = storedPost(toPostId);
    if (own?.authorId === real.id && own.provenance !== 'mirrored')
      schedule('x.takenback', { postId: own.id }, { at });
  } else schedule('x.engage', { accountId, postId, kind: does, actorIds: [real.id] }, { at });
  return undefined;
};

async function answerAsReal(postId: Id, realId: Id, at: Ms): Promise<void> {
  const post = storedPost(postId);
  const author = accountById(post?.authorId);
  const real = accountById(realId);
  if (!post || !author || !real || post.status !== 'live') return;
  const said = await speak(
    post,
    real,
    at,
    `${playerLine(author)} is talking to you in public on X. Anything you answer is one public post of at most 280 characters from your own account, seen by all your followers.${officialOf(real.handle) ? '' : ' Not answering is what usually happens.'}`
  );
  if (said) publish(post, real, said, false);
}

async function comeAcross(
  { postId, handle, named }: { postId: Id; handle: string; named: boolean },
  at: Ms
): Promise<void> {
  const post = storedPost(postId);
  const author = accountById(post?.authorId);
  if (!post || !author || post.status !== 'live') return;
  const real = await lookup(handle);
  if (!real || real.isPlayer || isMine(real.id)) return;
  const quote = chaos.chance(0.35);
  const { views, likes } = finalMetrics(post);
  const said = await speak(
    post,
    real,
    at,
    `You are scrolling through X. This post by ${playerLine(author)} is going around (${views.toLocaleString('en-US')} views, ${likes.toLocaleString('en-US')} likes)${named ? ' and it names you' : ''}. Nobody asked you anything. You ${quote ? 'could share it with your own followers and put a few words above it' : 'could leave a comment under it'}, as short as you really write on X: often one to eight words. Say only what you would say about this very post; nothing about yourself or real events that is not known. Most of what you see you leave alone: ignore it unless it really gets to you, amuses you or touches your work.`
  );
  if (said) publish(post, real, said, quote);
}

export const startFamous = (): Unsubscribe[] => [
  onClaudeTask('x.real', ({ postId, realId }, at) => answerAsReal(postId, realId, at)),
  onClaudeTask('x.guest', (payload, at) => comeAcross(payload, at)),
  onTask('x.takenback', ({ postId }) =>
    patchPost(postId, (p) => {
      p.status = 'deleted';
      p.statusReason = 'This Post was deleted by the Post author.';
    })
  )
];
