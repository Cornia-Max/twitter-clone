import { z } from 'zod';
import { brain } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { chaos, clamp } from '@/kernel/rng';
import { schedule } from '@/kernel/scheduler';
import { converse, getActor, rememberActor } from '@/world/actors';
import { worldBrief } from '@/world/brief';
import { accountById, accountOfActor, actorOfAccount, findAccount, meet, playerLine } from './accounts';
import { onClaudeTask } from './claude-task';
import { addReplies, announceLikes, collectVotes, moveFollowers } from './consequences';
import { impactOf, luckOf, plainViews, roomForReplies } from './impact';
import { addWave, finalMetrics } from './metrics';
import { AUTOMATED, fileReport } from './moderation';
import { RULES } from './moderation-rules';
import { Attached, findGifs, seePictures, withPictures } from './pictures';
import { castLine, peopleKnown, personOf, pickCast } from './population';
import {
  ancestorsOf,
  bystanderWave,
  mentionsIn,
  patchPost,
  postLine,
  postsBy,
  putPosts,
  storedPost,
  writtenPost
} from './posts';
import { circleOf } from './circles';
import { addPulse, pulseWeight, standingOf } from './reputation';
import { isMine, relationsOf } from './state';
import type { Actor, TranscriptLine } from '@/contracts/actors';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { ReportReason } from '@/contracts/social';
import type { Stage } from './impact';
import type { RuleId, StoredAccount, StoredPost } from './types';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'x.judge': { postId: Id };
    'x.real': { postId: Id; realId: Id };
  }
}
declare module '@/kernel/bus' {
  interface WorldEvents {
    /** The reaction to one of the player's posts has been decided. */
    'x.judged': { postId: Id; quality: number; mood: number; finalViews: number };
    /** Somebody wants to write to the player because of a post. */
    'x.stranger': { accountId: Id; actorId: Id; text: string; at: Ms };
  }
}

/** How many people read the place a reply is posted in. Real posts do not always say, but likes do. */
export function readersOf(post: StoredPost): number {
  const { views, likes } = finalMetrics(post);
  return Math.max(views, likes * 45);
}
function stageOf(post: StoredPost): Stage | undefined {
  const parent = storedPost(post.replyToId);
  // A community reads its own posts far more closely than strangers read replies.
  if (!post.replyToId) {
    const circle = circleOf(post.communityId);
    return circle && { parentViews: circle.size * 40 };
  }
  const root = storedPost(post.rootId);
  return {
    parentViews: Math.max(
      parent ? readersOf(parent) : 0,
      root && root !== parent ? readersOf(root) * 0.02 : 0
    )
  };
}

/** Called right after the player publishes: a trickle of plain views now, the verdict of the world in a few seconds. */
export function launchPost(post: StoredPost): void {
  const at = post.createdAt;
  const views = plainViews(post.id, standingOf(post.authorId), stageOf(post));
  patchPost(post.id, (p) => addWave(p, { at, tau: 25 * MINUTE, views }, at));
  schedule('x.judge', { postId: post.id }, { in: chaos.float(4, 11) * SECOND, key: `x.judge:${post.id}` });
  for (const real of realTargets(post)) {
    const actor = actorOfAccount(real);
    if (actor && chaos.chance(chanceOfAnswer(actor, post)))
      schedule('x.real', { postId: post.id, realId: real.id }, { in: chaos.float(20, 90) * SECOND });
  }
}

/* ------------------------------------------------------- judge ---------------------------------------------------- */

const JUDGE_SYSTEM = `You decide how X reacts to one post by the player. You get the post, who posted it, where it was posted, and people who might scroll past it.
Judge honestly, as a crowd of busy strangers would. Typical posts score 2 to 4 out of 10; 8 and above is what people screenshot. Bragging, vagueness, engagement bait and ads without substance score low on quality.
- quality: is it good (funny, true, useful, beautiful, moving, news). hook: would a stranger stop scrolling. controversy: would people argue. usefulness: would people save it. spam: how much it looks like spam, a scam or a bulk ad.
- mood: how people feel about the player after reading it, -10 hostile to 10 delighted.
- rule and severity: which X rule it breaks, if any. Rude opinions, swearing, criticism, jokes and self-promotion break nothing.
- misleading: a factual claim that is wrong or missing essential context, important enough for a Community Note. note: that note in one or two dry sentences, else null.
- replies: only people from the list, each at most twice, as themselves, reacting to the actual words of the post. Respect the limit on how many may answer; fewer or none is normal. Someone the post is addressed to usually answers. People may answer each other. kind "quote" means they quote the post to their own followers with a comment.
- gif: "" almost always; now and then somebody answers with a reaction GIF, with a word or no text: the search words they would type.
- likers, followers, unfollowers, reporters: handles from the list who would really do that. Usually short or empty. Reporters only when someone would honestly report it.
- dm: only when someone from the list has a concrete reason to write privately, else null.`;

const REPORTABLE: Partial<Record<RuleId, ReportReason>> = {
  abuse: 'abuse',
  hate: 'hate',
  violent_speech: 'violent_speech',
  violent_entities: 'violent_entities',
  child_safety: 'child_safety',
  privacy: 'privacy',
  non_consensual_nudity: 'privacy',
  spam: 'spam',
  self_harm: 'self_harm',
  impersonation: 'impersonation',
  sensitive_media: 'sensitive_media'
};
const reasonFor = (rule: RuleId): ReportReason => REPORTABLE[rule] ?? 'misleading';

const ten = (value: number): number => clamp(value / 10, 0, 1);

async function judge(postId: Id, at: Ms): Promise<void> {
  const post = storedPost(postId);
  const author = accountById(post?.authorId);
  if (!post || !author || post.status !== 'live' || post.judgedAt) return;
  const standing = standingOf(author.id);
  const stage = stageOf(post);
  const luck = luckOf(post.id);
  const room = roomForReplies(standing, luck, stage);
  const own = relationsOf(author.id);
  const above = ancestorsOf(post);
  const quoted = storedPost(post.quoteId);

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
      ? circle.map(personOf).filter((a): a is Actor => !!a?.simulatable)
      : pickCast({
          text: [quoted?.text, ...above.slice(-2).map((p) => p.text), post.text, post.article?.title].join(
            ' '
          ),
          count: 20,
          include: [...addressed, ...inThread, ...fans].filter(invented),
          exclude: Object.keys(own.blocked),
          preferFamiliar: true,
          random: chaos
        })
  ).slice(0, 22);
  if (!cast.length) return patchPost(post.id, (p) => void (p.judgedAt = at));
  const people = new Map(cast.map((actor) => [accountOfActor(actor).handle, actor]));
  const handles = [...people.keys()] as [string, ...string[]];
  const who = z.enum(handles);

  const Verdict = z.object({
    quality: z.number().describe('0 to 10'),
    hook: z.number().describe('0 to 10'),
    controversy: z.number().describe('0 to 10'),
    usefulness: z.number().describe('0 to 10'),
    spam: z.number().describe('0 to 10'),
    mood: z.number().describe('-10 to 10'),
    rule: z.enum(['none', ...Object.keys(RULES)] as [RuleId, ...RuleId[]]),
    severity: z.number().describe('0 to 3: 0 fine, 1 borderline, 2 clear violation, 3 severe'),
    misleading: z.boolean(),
    note: z.string().nullable(),
    replies: z
      .array(
        z.object({
          by: who,
          kind: z.enum(['reply', 'quote']),
          to: z.number().describe('0 for the player’s post, n for the n-th entry of this list'),
          text: z.string(),
          appeal: z.number().describe('0 to 10, how much others like this reply'),
          minutes: z.number().describe('1 to 600, how long after the post'),
          feeling: z.number().describe('-5 to 5, how this person feels about the player afterwards'),
          gif: Attached.gif
        })
      )
      .describe(`0 to ${room} entries`),
    likers: z.array(who).describe('0 to 8 handles'),
    followers: z.array(who).describe('0 to 3 handles'),
    unfollowers: z.array(who).describe('0 to 2 handles'),
    reporters: z.array(z.object({ by: who, why: z.string() })).describe('0 to 3 entries'),
    dm: z.object({ by: who, text: z.string() }).nullable(),
    pollShares: z
      .array(z.number())
      .describe('for a poll, how 100 votes split over the options in order; else empty')
  });

  await seePictures([post, above.at(-1), quoted]);
  const recent = postsBy(author.id)
    .filter((p) => p.id !== post.id && !p.repostOfId)
    .slice(0, 5)
    .map((p) => `- ${postLine(p, { numbers: true, limit: 160 })}`);
  const situation = post.replyToId
    ? `It is a reply. The conversation above it:\n${above.map((p, i) => `${i + 1}. ${postLine(p, { limit: 400, numbers: i === 0 })}`).join('\n')}`
    : 'It is a post of its own.';
  const prompt = `${worldBrief()}
<author>
${playerLine(author)}
Their last posts:
${recent.join('\n') || '- none, this is their first'}
</author>
<situation>
${situation}
${quoted ? `It quotes: ${postLine(quoted, { limit: 400 })}` : ''}
Who can reply: ${post.whoCanReply}. At most ${room} ${room === 1 ? 'person answers' : 'people answer'}${room < 3 ? '; often nobody does' : ''}.
</situation>
<post>
${postLine(post, { limit: 4000 })}
</post>
<people>
${[...people].map(([handle, actor]) => `${castLine(actor, handle)}${own.followers[actor.id] ? '; FOLLOWS the player' : ''}${addressed.includes(actor.id) ? '; ADDRESSED by this post' : ''}${mayReply(actor) ? '' : '; CAN NOT REPLY, may quote'}`).join('\n')}
</people>`;

  // Nobody around to react: the post keeps its few plain views and is judged when people are back.
  const verdict = await brain.json({
    task: 'x.judge',
    lane: 'react',
    system: JUDGE_SYSTEM,
    prompt,
    schema: Verdict
  });
  const current = storedPost(postId);
  if (!current || current.status !== 'live') return;

  // Judged long after the fact (no key, budget used up): attention starts now, not in the past.
  const start = at - post.createdAt > 15 * MINUTE ? at : post.createdAt;
  const judgement = {
    quality: ten(verdict.quality),
    hook: ten(verdict.hook),
    controversy: ten(verdict.controversy),
    usefulness: ten(verdict.usefulness),
    spam: ten(verdict.spam)
  };
  const impact = impactOf({ seed: post.id, at: start, judgement, standing, stage, luck });
  // Nobody likes what they are angry about in their own answer.
  const angry = new Set(verdict.replies.flatMap(({ by, feeling }) => (feeling < 0 ? [by] : [])));
  const likers = [...new Set(verdict.likers)].filter((handle) => !angry.has(handle));
  // Whoever is known to like it does, also where the odds alone say that nobody would.
  impact.likes = Math.max(impact.likes, likers.length);
  const mood = clamp(verdict.mood / 10, -1, 1);
  patchPost(post.id, (p) => {
    addWave(p, impact, at);
    p.judgedAt = at;
    collectVotes(p, impact, verdict.pollShares);
  });
  addPulse({ at: start, weight: pulseWeight(impact.views), mood });

  const replies = verdict.replies.slice(0, room + 1).map((reply) => {
    const actor = people.get(reply.by);
    return actor && (reply.kind === 'quote' || mayReply(actor)) ? reply : { ...reply, text: '', gif: '' };
  });
  const gifs = await findGifs(replies);
  addReplies({
    post,
    replies: replies.map((reply, i) => ({ ...reply, media: gifs[i] })),
    people,
    start,
    views: impact.views,
    now: at
  });
  announceLikes(
    post,
    impact,
    likers.map((h) => people.get(h)).filter((a): a is Actor => !!a)
  );
  moveFollowers(post, impact, {
    joining: verdict.followers.map((h) => people.get(h)).filter((a): a is Actor => !!a),
    leaving: verdict.unfollowers.map((h) => people.get(h)).filter((a): a is Actor => !!a)
  });

  const severity = clamp(Math.round(verdict.severity), 0, 3);
  const views = impact.views;
  if (severity > 0 && verdict.rule !== 'none')
    for (const { by, why } of verdict.reporters.slice(0, 5)) {
      const actor = people.get(by);
      if (actor)
        fileReport({
          postId: post.id,
          accountId: author.id,
          byId: actor.id,
          reason: reasonFor(verdict.rule),
          detail: why.slice(0, 200),
          at: start + chaos.float(3, 50) * MINUTE
        });
    }
  else
    for (const { by, why } of verdict.reporters.slice(0, 1)) {
      const actor = people.get(by);
      if (actor && judgement.controversy + judgement.spam > 0.7)
        fileReport({
          postId: post.id,
          accountId: author.id,
          byId: actor.id,
          reason: judgement.spam > 0.6 ? 'spam' : 'abuse',
          detail: why.slice(0, 200),
          at: start + chaos.float(10, 200) * MINUTE
        });
    }
  if ((severity >= 2 && chaos.chance(0.35 + 0.2 * severity)) || judgement.spam > 0.85)
    fileReport({
      postId: post.id,
      accountId: author.id,
      byId: AUTOMATED,
      reason: judgement.spam > 0.85 ? 'spam' : reasonFor(verdict.rule),
      at: start
    });

  if (verdict.misleading && verdict.note)
    schedule(
      'x.note',
      {
        postId: post.id,
        text: verdict.note,
        needed: clamp(1 - 0.04 * verdict.controversy + chaos.float(-0.08, 0), 0.4, 0.95)
      },
      { at: start + chaos.float(0.5, 5) * HOUR, key: `x.note:${post.id}` }
    );
  const writer = verdict.dm && people.get(verdict.dm.by);
  if (verdict.dm && writer && (views > 1500 || writer.relation.familiarity > 15))
    bus.emit('x.stranger', {
      accountId: author.id,
      actorId: rememberActor(getActor(writer.id) ?? writer).id,
      text: verdict.dm.text,
      at: start + chaos.float(4, 240) * MINUTE
    });

  bus.emit('x.judged', { postId: post.id, quality: judgement.quality, mood, finalViews: impact.views });
}

/* ---------------------------------------------------- real identities ------------------------------------------------ */

/** Real organisations and public figures a post talks to. */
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
  const { followers, buzz: talk } = standingOf(post.authorId);
  const { familiarity, sentiment } = actor.relation;
  const crowd = clamp(1.6 - Math.log10(actor.reach + 10) * 0.16, 0.3, 1);
  const chance =
    0.012 +
    (actor.kind === 'org' ? 0.015 : 0) +
    Math.min(0.2, Math.log10(followers + 1) ** 2 * 0.007) +
    familiarity * 0.006 +
    talk * 0.25;
  return clamp(chance * crowd * (sentiment < -30 ? 0.2 : 1), 0, 0.85);
}

async function answerAsReal(postId: Id, realId: Id, at: Ms): Promise<void> {
  const post = storedPost(postId);
  const author = accountById(post?.authorId);
  const real = accountById(realId);
  const actor = real && meet(real);
  if (!post || !author || !real || !actor || post.status !== 'live') return;
  const line = (p: StoredPost): TranscriptLine => ({
    from: isMine(p.authorId) ? 'player' : p.authorId === real.id ? 'actor' : 'other',
    name: accountById(p.authorId)?.name,
    text: withPictures(p),
    at: p.createdAt
  });
  const said = [...ancestorsOf(post), post];
  await seePictures(said.slice(-3));
  const answer = await converse({
    actorId: actor.id,
    channel: 'x_public',
    transcript: said.map(line),
    situation: `${playerLine(author)} is talking to you in public on X. Anything you answer is one public post of at most 280 characters from your own account, seen by all your followers. Not answering is what usually happens.`
  });
  const text = answer.messages[0];
  if (answer.decision !== 'reply' || !text || storedPost(postId)?.status !== 'live') return;
  const when = Math.max(at, clock.now()) + Math.min(answer.delayMs, 36 * HOUR);
  const reply = writtenPost({ author: real, text, at: when, replyTo: post });
  reply.waves = [
    bystanderWave({
      actor: { reach: real.followers },
      appeal: 0.4,
      at: when,
      crowd: readersOf(post),
      seed: reply.id
    })
  ];
  putPosts([reply]);
  schedule('x.arrive', { accountId: author.id, postId: reply.id, kind: 'reply' }, { at: when });
  // Their followers now see the player's post too.
  const views = Math.round(real.followers * chaos.float(0.0015, 0.008));
  const wave = { at: when, tau: 3 * HOUR, views, likes: Math.round(views * chaos.float(0.004, 0.015)) };
  patchPost(post.id, (p) => {
    addWave(p, wave, at);
    collectVotes(p, wave);
  });
  addPulse({ at: when, weight: pulseWeight(views), mood: 0.2 });
}

export const startReactions = (): Unsubscribe[] => [
  onClaudeTask('x.judge', ({ postId }, at) => judge(postId, Math.max(at, clock.now() - HOUR))),
  onClaudeTask('x.real', ({ postId, realId }, at) => answerAsReal(postId, realId, at))
];
