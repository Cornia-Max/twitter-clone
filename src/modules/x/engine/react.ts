import { z } from 'zod';
import { brain } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { chaos, clamp } from '@/kernel/rng';
import { schedule } from '@/kernel/scheduler';
import { getActor, rememberActor } from '@/world/actors';
import { worldBrief } from '@/world/brief';
import { publishHeadline } from '@/world/headlines';
import { lookUp } from '@/world/lookup';
import { inWords } from '@/world/pictures/look';
import { withoutRole } from '@/world/player';
import { accountById, playerLine } from './accounts';
import { audienceOfPost, keepWatching } from './audience';
import { circleOf } from './circles';
import { onClaudeTask } from './claude-task';
import { addReplies, announceLikes, collectVotes, moveFollowers } from './consequences';
import {
  commentFields,
  COMMENTING,
  furnish,
  facing,
  madeText,
  Newcomers,
  onePointEach,
  pointsFor,
  pointsMade,
  sceneOf,
  sceneText,
  select,
  settle,
  wishes
} from './crowd';
import { callReal, inviteGuests } from './famous';
import { impactOf, luckOf, plainViews, roomForReplies } from './impact';
import { addWave, crowdBeyond } from './metrics';
import { AUTOMATED, fileReport } from './moderation';
import { RULES } from './moderation-rules';
import { seePictures } from './pictures';
import { ancestorsOf, besides, patchPost, postLine, readersOf, storedPost } from './posts';
import { addPulse, pulseWeight, standingOf } from './reputation';
import { planCrowd } from './waves';
import type { Actor } from '@/contracts/actors';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { ReportReason } from '@/contracts/social';
import type { Stage } from './impact';
import type { RuleId, StoredPost } from './types';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'x.judge': { postId: Id };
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
  callReal(post);
}

/* ------------------------------------------------------- judge ---------------------------------------------------- */

const JUDGE_SYSTEM = `You decide how X reacts to one post by the player. You get the post, who posted it, where it was posted, and people who might scroll past it.
Judge honestly, as a crowd of busy strangers would, or as the crowd in <standing> where one is given. Typical posts score 2 to 4 out of 10; 8 and above is what people screenshot. Bragging, vagueness, engagement bait and ads without substance score low on quality.
- quality: is it good (funny, true, useful, beautiful, moving, news). hook: would a stranger stop scrolling. controversy: would people argue. usefulness: would people save it. spam: how much it looks like spam, a scam or a bulk ad.
- funny: how many really laugh with it: 0 no joke in it, 3 it tries, 6 a good one, 9 the one everybody sends around. A GIF or a meme counts by what it says at this place. sharp: how hard it hits somebody, 0 for nobody. backfires: how much it turns against whoever posted it: forced, stale, beneath them, or on the wrong day, by what the newest of <earlier>, <happened_lately> and the news say (joking on while the trouble they told of today is not over: 6 and more); 0 for most posts, 7 and more when the joke itself becomes the embarrassment.
- story: "" nearly always. Only when the way an account of a company or somebody known talks here is itself what people and newspapers will talk about: one neutral headline that says who did what to whom.
- mood: how people feel about the player after reading it, -10 hostile to 10 delighted.
- rule and severity: which X rule it breaks, if any. Rude opinions, swearing, criticism, jokes and self-promotion break nothing.
- misleading: a factual claim that is wrong or missing essential context, important enough for a Community Note. note: that note in one or two dry sentences, else null.
- replies: what people write about it, as described below. <situation> says how many. Someone the post is addressed to usually answers. kind "quote" means they show the post to their own followers with a comment above it. feeling: -5 to 5, how this person feels about the player afterwards.
- likers, followers, unfollowers, reporters: handles from the list who would really do that. Usually short or empty. Reporters only when someone would honestly report it.
- dm: only when someone from the list has a concrete reason to write privately, else null.

${COMMENTING}`;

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

/** So many have to see how somebody talks before a newspaper finds it worth a line. */
const TALK_OF_THE_DAY = 120_000;

const ten = (value: number): number => clamp(value / 10, 0, 1);

async function judge(postId: Id, at: Ms): Promise<void> {
  const post = storedPost(postId);
  const author = accountById(post?.authorId);
  if (!post || !author || post.status !== 'live' || post.judgedAt) return;
  const standing = standingOf(author.id);
  const stage = stageOf(post);
  const luck = luckOf(post.id);
  const room = roomForReplies(standing, luck, stage);
  const above = ancestorsOf(post);
  const quoted = storedPost(post.quoteId);
  const audience = await audienceOfPost(post, author, { count: 20 });
  const { people, mayReply, fits } = audience;
  if (!people.size) return patchPost(post.id, (p) => void (p.judgedAt = at));
  const handles = [...people.keys()] as [string, ...string[]];
  const who = z.enum(handles);

  const Verdict = z.object({
    quality: z.number().describe('0 to 10'),
    hook: z.number().describe('0 to 10'),
    controversy: z.number().describe('0 to 10'),
    usefulness: z.number().describe('0 to 10'),
    spam: z.number().describe('0 to 10'),
    funny: z.number().describe('0 to 10'),
    sharp: z.number().describe('0 to 10'),
    backfires: z.number().describe('0 to 10'),
    story: z.string(),
    mood: z.number().describe('-10 to 10'),
    rule: z.enum(['none', ...Object.keys(RULES)] as [RuleId, ...RuleId[]]),
    severity: z.number().describe('0 to 3: 0 fine, 1 borderline, 2 clear violation, 3 severe'),
    misleading: z.boolean(),
    note: z.string().nullable(),
    points: pointsFor(room),
    newcomers: Newcomers,
    replies: z
      .array(z.object({ ...commentFields(handles), kind: z.enum(['reply', 'quote']), feeling: z.number() }))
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
  const scene = await sceneOf(post, author);
  // Whoever took part in the thread has said what they said there.
  const elsewhere = post.replyToId ? besides(post).slice(-20) : [];
  const made = pointsMade(elsewhere);
  const strangers = standing.followers > 1500 || standing.buzz > 0.2 ? 3 : 1;
  const situation = post.replyToId
    ? `It is a reply. The conversation above it:\n${above.map((p, i) => `${i + 1}. ${postLine(p, { limit: 400, numbers: i === 0 })}`).join('\n')}`
    : 'It is a post of its own.';
  const prompt = `${worldBrief()}
<author>
${playerLine(author)}
</author>
${audience.standing}
${sceneText(scene, at)}
<situation>
${situation}
${quoted ? `It quotes: ${postLine(quoted, { limit: 400 })}` : ''}
Who can reply: ${post.whoCanReply}. ${wishes(room, strangers, scene)} ${audience.fans(room)}
</situation>
<post>
${postLine(post, { limit: 4000 })}
</post>
${elsewhere.length ? `<elsewhere_in_the_thread>\n${elsewhere.map((p) => postLine(p, { limit: 110 })).join('\n')}\n</elsewhere_in_the_thread>` : ''}
${madeText(made)}
<people>
${audience.lines}
</people>
${facing(post)}`;

  const facts = await lookUp({
    who: { name: 'People on X', about: 'those who come across this post and may answer it', isPublic: true },
    talk: above[0]?.id ?? post.id,
    transcript: [{ from: 'player', text: post.text }]
  });
  // Nobody around to react: the post keeps its few plain views and is judged when people are back.
  const verdict = await brain.json({
    task: 'x.judge',
    lane: 'react',
    system: JUDGE_SYSTEM,
    prompt: facts ? `${prompt}\n${facts}` : prompt,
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
    spam: ten(verdict.spam),
    funny: ten(verdict.funny),
    sharp: ten(verdict.sharp),
    backfires: ten(verdict.backfires)
  };
  const impact = impactOf({ seed: post.id, at: start, judgement, standing, stage, luck });
  // Nobody likes what they are angry about in their own answer.
  const angry = new Set(verdict.replies.flatMap(({ by, feeling }) => (feeling < 0 ? [by] : [])));
  const likers = [...new Set(verdict.likers)].filter((handle) => !angry.has(handle));
  const crowd = impact.replies;
  impact.replies = crowdBeyond(crowd);
  // A handful of quotes can be opened and read: only those that are written count.
  if (impact.quotes < 15) impact.quotes = 0;
  // Whoever is known to like it does, also where the odds alone say that nobody would.
  impact.likes = Math.max(impact.likes, likers.length);
  const mood = clamp(verdict.mood / 10, -1, 1);
  patchPost(post.id, (p) => {
    addWave(p, impact, at);
    p.judgedAt = at;
    p.mood = mood;
    collectVotes(p, impact, verdict.pollShares);
  });
  addPulse({ at: start, weight: pulseWeight(impact.views), mood });

  const fresh = settle(verdict.newcomers.slice(0, strangers));
  for (const [ref, { actor }] of fresh) people.set(ref, actor);
  const replies = select(
    onePointEach(verdict.replies.slice(0, room + 2), made).map((reply) => {
      const actor = people.get(reply.by);
      const there = actor && (reply.kind === 'quote' || mayReply(actor)) && fits(reply.text);
      return there ? reply : { ...reply, text: '', what: '' };
    }),
    [],
    elsewhere,
    (by) => people.get(by)
  );
  const extras = await furnish(replies, scene);
  const written = addReplies({
    post,
    replies: replies.map((reply, i) => reply && { ...reply, ...extras[i], spam: fresh.get(reply.by)?.spam }),
    people,
    start,
    // Most answers come while the post is fresh; those who find it later have their own bunch. Under somebody else's
    // post it is over sooner still: whoever reads that thread reads it now.
    tau: Math.min(impact.tau * 0.4, (stage ? 20 : 50) * MINUTE),
    soon: true,
    views: impact.views,
    now: at
  });
  keepWatching(
    [...fresh.values()].filter(({ spam }) => !spam).map(({ actor }) => actor.id),
    at
  );
  const direct = written.filter(({ replyToId, status }) => replyToId === post.id && status === 'live').length;
  if (post.whoCanReply === 'everyone')
    planCrowd(post, { expected: crowd, written: direct, views: impact.views, start, tau: impact.tau });
  if (!author.protected)
    inviteGuests(post, {
      views: impact.views,
      start,
      tau: impact.tau,
      pull: Math.max(judgement.hook, judgement.controversy)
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
  if (verdict.story.trim() && views > TALK_OF_THE_DAY)
    publishHeadline({
      at: start,
      title: withoutRole(verdict.story.trim(), author.name).slice(0, 140),
      facts: `@${author.handle} (${author.name}) wrote on X: "${inWords(post.text, post.media).slice(0, 300)}".${above.length ? ` It answered: ${postLine(above.at(-1)!, { limit: 200 })}.` : ''} People ${judgement.backfires > 0.5 ? 'find it embarrassing or out of place' : judgement.funny > 0.5 ? 'laugh about it and show it around' : 'argue about the tone'}.`,
      kind: 'other',
      about: 'player',
      importance: clamp(0.06 + (Math.log10(views) - 5) * 0.08, 0.05, 0.3),
      tags: ['x', author.handle]
    });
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

export const startReactions = (): Unsubscribe[] => [
  onClaudeTask('x.judge', ({ postId }, at) => judge(postId, Math.max(at, clock.now() - HOUR)))
];
