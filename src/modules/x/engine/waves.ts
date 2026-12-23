import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { chaos, clamp } from '@/kernel/rng';
import { schedule } from '@/kernel/scheduler';
import { worldBrief } from '@/world/brief';
import { lookUp } from '@/world/lookup';
import { isSeen } from '@/world/pictures';
import { secrets } from '@/world/settings';
import { accountById, accountOfActor, playerLine } from './accounts';
import { audienceOfPost, keepWatching } from './audience';
import { troubleText } from './brain-trouble';
import { onClaudeTask } from './claude-task';
import { addReplies } from './consequences';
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
import { finalMetrics, READABLE } from './metrics';
import { seePictures } from './pictures';
import { ancestorsOf, besides, describeAge, postLine, storedPost } from './posts';
import { isMine, life, postIndex, posts, session, setBusy, setTrouble } from './state';
import type { Lane } from '@/brain';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { StoredPost } from './types';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** More people get to one of the player's posts: later on the first day, in the days after, or because of somebody. */
    'x.crowd': { postId: Id; count: number; over: Ms; because?: string };
  }
}

/* One call writes many comments, and each of them appears at its own time. */

const BUNCH = 14;
const MOST_BUNCHES = 4;

/** The rest of the crowd after its first ones: the same day in bunches, and those who come across it days later. */
export function planCrowd(
  post: StoredPost,
  { expected, written, views, start, tau }: Record<'expected' | 'written' | 'views' | 'start' | 'tau', number>
): void {
  const missing = Math.min(expected, READABLE) - written;
  const bunches = clamp(Math.ceil(missing / BUNCH), 0, MOST_BUNCHES);
  const moment = (share: number): Ms => start - Math.log(1 - share) * tau;
  for (let i = 0; i < bunches; i++) {
    const at = i ? moment(i / (bunches + 0.6)) : clock.now() + chaos.float(25, 70) * 1000;
    schedule(
      'x.crowd',
      {
        postId: post.id,
        count: Math.ceil(missing / bunches),
        over: Math.max(20 * MINUTE, moment((i + 1) / (bunches + 0.6)) - at)
      },
      { at }
    );
  }
  // Answers in somebody else's thread are read while it is young.
  if (post.replyToId && views < 5000) return;
  const later = (from: Ms, to: Ms, chance: number, most: number): void => {
    if (chaos.chance(chance))
      schedule(
        'x.crowd',
        { postId: post.id, count: Math.max(1, Math.round(chaos.float(0.4, 1) * most)), over: 3 * HOUR },
        { at: start + chaos.float(from, to) }
      );
  };
  const size = Math.log10(views + 1);
  later(5 * HOUR, 10 * HOUR, views > 400 ? 0.9 : 0.4, size * 1.2);
  later(22 * HOUR, 46 * HOUR, views > 5000 ? 0.9 : views > 500 ? 0.4 : 0.12, size);
  later(5 * DAY, 9 * DAY, views > 50_000 ? 0.9 : views > 2000 ? 0.35 : 0.12, size / 2);
}

const CROWD_SYSTEM = `You write what people comment under one post on X. You get the post, who wrote it, what was already said below it, the people who come across it now, and the moment. The comments of a post are a room full of strangers, not a panel.

${COMMENTING}

- kind: "reply" stands below the post. "quote" shows the post to their own followers with a comment above it: rare, for those with something to say to their own people.
- feeling: -5 to 5, how this person feels about the author afterwards. Whoever attacks does not feel good about them.
- What was already said is said. Those who come later saw it, and only write when they have something else.`;

export interface CrowdOrder {
  count: number;
  /** When this bunch begins, and over how long it comes. */
  at: Ms;
  over: Ms;
  lane?: Lane;
  because?: string;
  /** They stood there already and are only read now. */
  quiet?: boolean;
  /** Only people who show it to their own followers. */
  quotes?: boolean;
}

const turns = new Map<Id, Promise<unknown>>();

/**
 * More comments under one of the player's posts. Returns how many there are now that were not there before. After a
 * skip in time several bunches are due at once: each waits for the one before, or they would not know of each other and
 * the same people would say the same things again. Whoever is looking at the thread does not wait.
 */
export function writeCrowd(postId: Id, order: CrowdOrder): Promise<number> {
  if (order.lane === 'live') return writeBunch(postId, order);
  const before = turns.get(postId) ?? Promise.resolve();
  const mine = before.catch(() => undefined).then(() => writeBunch(postId, order));
  turns.set(postId, mine);
  const leave = (): void => {
    if (turns.get(postId) === mine) turns.delete(postId);
  };
  mine.then(leave, leave);
  return mine;
}

async function writeBunch(postId: Id, order: CrowdOrder): Promise<number> {
  const post = storedPost(postId);
  const author = accountById(post?.authorId);
  if (!post || !author || post.status !== 'live') return 0;
  const { at, lane = 'react', quiet, quotes: onlyQuotes } = order;
  const index = postIndex();
  const { byId } = posts.get();
  const under = (index.threads.get(post.rootId) ?? [])
    .map((id) => byId[id])
    .filter((p) => p.status === 'live' && !p.hiddenAt && ancestorsOf(p).some(({ id }) => id === postId));
  const quotes = (index.quotes.get(postId) ?? []).map((id) => byId[id]).filter((p) => p.status === 'live');
  const said = [...under].sort((a, b) => a.createdAt - b.createdAt);
  // Those with numbers can be answered; the rest is only there so that nobody says it again.
  const existing = said.slice(-14);
  const elsewhere = post.replyToId ? besides(post) : [];
  const older = [...elsewhere.slice(-20), ...said.slice(0, -14), ...quotes].slice(-40);
  // Whoever quotes it talks to people who have not read the comments: there the same point may be made once more.
  const made = pointsMade(onlyQuotes ? quotes : [...elsewhere, ...said, ...quotes]);
  const audience = await audienceOfPost(post, author, {
    lane,
    count: Math.min(26, order.count + 8),
    without: [...(onlyQuotes ? quotes : []), ...said].map((p) => p.authorId).filter((id) => !isMine(id))
  });
  const { people, mayReply, fits } = audience;
  if (!people.size) return 0;
  const above = ancestorsOf(post);
  const quoted = storedPost(post.quoteId);
  await seePictures(
    [post, above.at(-1), quoted, ...existing.filter(({ media }) => media.some((one) => !isSeen(one)))],
    lane
  );
  const scene = await sceneOf(post, author);
  const { views } = finalMetrics(post);
  const strangers = views < 2000 ? 1 : 3;
  const facts = await lookUp({
    who: { name: 'People on X', about: 'those who come across this post and may answer it', isPublic: true },
    talk: above[0]?.id ?? post.id,
    transcript: [{ from: 'player', text: post.text }]
  });
  const age = at - post.createdAt;
  const Comments = z.object({
    points: pointsFor(order.count),
    newcomers: Newcomers,
    comments: z
      .array(
        z.object({
          ...commentFields([...people.keys()]),
          kind: z.enum(['reply', 'quote']),
          feeling: z.number()
        })
      )
      .describe(`up to ${order.count} comments`)
  });
  const { newcomers, comments } = await brain.json({
    task: 'x.crowd',
    lane,
    system: CROWD_SYSTEM,
    prompt: `${worldBrief({ news: 3 })}
<author>
${playerLine(author)}
</author>
${audience.standing}
${sceneText(scene, at)}
<post>
${above.map((p) => `(above it) ${postLine(p, { limit: 300 })}`).join('\n')}
${postLine(post, { limit: 4000, numbers: true })}
${quoted ? `It quotes: ${postLine(quoted, { limit: 400 })}` : ''}
</post>
<already_said>
${older.map((p) => `(no number) ${postLine(p, { limit: 110 })}`).join('\n')}
${existing.map((p, i) => `${i + 1}. ${postLine(p, { limit: 200 })}`).join('\n')}
</already_said>
${madeText(made)}
<people>
${audience.lines}
</people>
<situation>
The post is ${describeAge(age)} old.${order.because ? ` ${order.because}` : age > 3 * DAY ? ' Who comes now found it by searching, through a profile or a link, and knows how it went on.' : age > 4 * HOUR ? ' Who comes now slept, worked, or got it from somebody who shared it.' : ''}
Who can reply: ${post.whoCanReply}. ${wishes(order.count, strangers, scene)} ${audience.fans(order.count)}
Your first comment has number ${existing.length + 1}. ${facing(post, onlyQuotes)}
</situation>${facts ? `\n${facts}` : ''}`,
    schema: Comments
  });
  const current = storedPost(postId);
  if (!current || current.status !== 'live') return 0;
  const fresh = settle(newcomers.slice(0, strangers));
  for (const [ref, { actor }] of fresh) people.set(ref, actor);
  // Somebody else may have written a bunch in the meantime, with some of the same people in it.
  const cameSince = new Set(
    (postIndex().threads.get(post.rootId) ?? [])
      .map((id) => storedPost(id))
      .filter((p) => p?.replyToId === postId && !said.some(({ id }) => id === p.id))
      .map((p) => p?.authorId)
  );
  const allowed = onePointEach(comments.slice(0, order.count + 3), made).map((one) => {
    const actor = people.get(one.by);
    if (actor && cameSince.has(accountOfActor(actor).id)) return { ...one, text: '', what: '' };
    if (!fits(one.text)) return { ...one, text: '', what: '' };
    if (onlyQuotes) return { ...one, kind: 'quote' as const, to: 0 };
    return actor && (one.kind === 'quote' || mayReply(actor)) ? one : { ...one, text: '', what: '' };
  });
  const chosen = select(allowed, existing, older, (by) => people.get(by));
  const extras = await furnish(chosen, scene);
  const written = addReplies({
    post: current,
    existing,
    replies: chosen.map((one, i) => one && { ...one, ...extras[i], spam: fresh.get(one.by)?.spam }),
    people,
    start: at,
    tau: order.over / 1.6,
    quiet,
    views,
    // Those who stood further down may have written at any time until now.
    now: quiet ? clock.now() : Math.max(at, clock.now() - 3 * DAY)
  });
  keepWatching(
    [...fresh.values()].filter(({ spam }) => !spam).map(({ actor }) => actor.id),
    clock.now()
  );
  return written.length;
}

/* -------------------------------------------------- when somebody scrolls on --------------------------------------- */

const MOST_MORE = 8;
export const mayShowMore = (opened: number): boolean => opened < MOST_MORE;

export const quotesKey = (postId: Id): string => `quotes:${postId}`;

/** "Show more replies" at the end of a thread: `write` brings some that stood further down. The same for its quotes. */
export async function scrollOn(
  postId: Id,
  write: (lane: Lane) => Promise<number>,
  what: 'more' | 'quotes' = 'more'
): Promise<void> {
  const key = what === 'more' ? `more:${postId}` : quotesKey(postId);
  const place = what === 'more' ? postId : key;
  if (session.get().busy[key]) return;
  setBusy(key, true);
  setTrouble(key);
  try {
    if (!brainAvailable('live'))
      throw new BrainError(secrets.get().anthropicKey ? 'budget' : 'no_key', 'unavailable');
    const found = await write('live');
    life.set((s) => void (s.more[place] = (s.more[place] ?? 0) + (found ? 1 : MOST_MORE / 2)));
  } catch (error) {
    if (error instanceof BrainError && error.problem === 'refused')
      life.set((s) => void (s.more[place] = MOST_MORE));
    setTrouble(key, troubleText(error));
  } finally {
    setBusy(key, false);
  }
}

export const startWaves = (): Unsubscribe[] => [
  onClaudeTask('x.crowd', async ({ postId, count, over, because }, at) => {
    await writeCrowd(postId, { count, over, because, at });
  })
];
