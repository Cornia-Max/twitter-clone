import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { oneLine } from '@/brain/quote';
import { clock, DAY, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { chaos, clamp } from '@/kernel/rng';
import { mirror } from '@/mirror';
import { actors } from '@/world/actors';
import { inHomeTime, worldBrief } from '@/world/brief';
import { asksForProof } from '@/world/doubt';
import { fameOf, fameText, fansAmong, pullOf, stanceLine } from '@/world/fame';
import { headlines } from '@/world/headlines';
import { overlap } from '@/world/journal';
import { secrets } from '@/world/settings';
import { accountById, accountOfActor, actorOfAccount, audienceOf, joinedAt } from './accounts';
import { speaksFor } from './audience';
import { troubleText } from './brain-trouble';
import {
  commentFields,
  COMMENTING,
  facing,
  furnish,
  madeText,
  Newcomers,
  onePointEach,
  pointsFor,
  pointsMade,
  select,
  settle,
  votesOn,
  wishes
} from './crowd';
import { finalMetrics } from './metrics';
import { makePiece, seePictures } from './pictures';
import { castLine, inPassing, peopleKnown, pickCast } from './population';
import {
  ancestorsOf,
  besides,
  bystanderWave,
  describeAge,
  fetchPost,
  importPosts,
  postLine,
  putPosts,
  quotesOf,
  readersOf,
  repliesTo,
  storedPost,
  viewPost,
  writtenPost
} from './posts';
import { isMine, life, setBusy, setTrouble } from './state';
import { topicOf } from './topics';
import { scrollOn, writeCrowd } from './waves';
import type { Actor } from '@/contracts/actors';
import type { Id, Ms } from '@/contracts/common';
import type { Extras, Said, Scene } from './crowd';
import type { StoredPost } from './types';

const THREAD_SYSTEM = `You write the comments under one post on X the way they would really look. You get the post, what was already said, and the people who come across it.

${COMMENTING}

- <post> is what they answer, and only that. When it is itself a comment under something else ("above it"), they talk to the person who wrote the comment about what that comment says: 0 is the comment. Whoever has something to say about the post at the top says it up there, not here.
- The person whose comment was answered may answer back. Whoever wrote the post may step into their own thread when they are in the list.
- Entries marked REAL are official accounts or public figures. Use one only if it would plausibly take part in exactly this thread, at most once; usually leave them out.
- Under posts of very big accounts many talk past the post: a wish, a grievance with the product, their own joke. Even those are about this account or this subject.
- Do not invent facts, numbers, leaks or news about real people or companies; people can be wrong only in harmless ways and can always ask.`;

/** Real people or organisations of this subject who could plausibly join in. Offered rarely, used even more rarely. */
function plausibleGuests(post: StoredPost): Actor[] {
  if (!chaos.chance(0.22)) return [];
  const topic = post.topic ?? topicOf(post.text);
  return chaos.sample(
    Object.values(actors.get().byId).filter(
      (a) => a.real && a.simulatable && a.handles.x && a.interests.includes(topic ?? '') && a.reach > 100_000
    ),
    1
  );
}

/** Whose old posts and pages could be shown is only known of the player. */
const NOWHERE: Scene = { earlier: [], pages: [], known: [] };

const MAX_ROUNDS = 4;
const running = new Set<Id>();

/** Written by the player here, and answered by the judge. What a company posted before the player ran it is not. */
const isOwn = (post: StoredPost): boolean => isMine(post.authorId) && post.provenance !== 'mirrored';

/** How many more answers the number under a post promises than there are, also of those that are on their way. */
function missing(post: StoredPost): number {
  const { replies, likes } = viewPost(post).metrics;
  const there = repliesTo(post.id, Infinity).length;
  // Nothing many people liked goes unanswered, whatever a source or an older version of this world says.
  return Math.max(replies, Math.min(14, Math.round(likes * 0.008))) - there;
}

/**
 * Opening a post brings its conversation: as many people as the number below it says, once in full, then a few more
 * replies while the player keeps coming back to something recent.
 */
export async function enliven(postId: Id): Promise<void> {
  const post = storedPost(postId) ?? (await fetchPost(postId));
  if (!post || running.has(postId) || post.status !== 'live' || isOwn(post)) return;
  const real = post.provenance === 'mirrored';
  if (!real && missing(post) < 1) return;
  const now = clock.now();
  const record = life.get().threads[postId];
  const age = now - post.createdAt;
  // What was written long ago may have been cleared away since.
  const empty =
    !!record && now - record.at > DAY && repliesTo(postId).every((r) => r.provenance === 'mirrored');
  const rounds = empty ? 0 : (record?.rounds ?? 0);
  if (rounds > 0 && (rounds >= MAX_ROUNDS || age > 2 * DAY || now - record.at < 25 * MINUTE * rounds)) return;

  running.add(postId);
  const key = `thread:${postId}`;
  setBusy(key, true);
  setTrouble(key);
  try {
    // What real people really answered comes first, exactly as they wrote it.
    if (real) importPosts(await mirror.xReplies(post.id));
    const wanted = Math.min(missing(post), rounds ? chaos.int(3, 5) : 8 + chaos.int(0, 6));
    if (wanted < 1) return;
    const lane = 'live';
    if (!brainAvailable(lane))
      throw new BrainError(secrets.get().anthropicKey ? 'budget' : 'no_key', 'unavailable');
    await writeReplies(post, { wanted, round: age > FRESH ? 'past' : rounds });
    life.set((s) => void (s.threads[postId] = { at: now, rounds: rounds + 1 }));
  } catch (error) {
    // The same question would be refused, and paid for, again.
    if (error instanceof BrainError && error.problem === 'refused')
      life.set((s) => void (s.threads[postId] = { at: now, rounds: MAX_ROUNDS }));
    setTrouble(key, troubleText(error));
  } finally {
    running.delete(postId);
    setBusy(key, false);
  }
}

/** Until then people still come across a post by themselves. Whoever stands under an older one came back then. */
const FRESH = 3 * DAY;

/** What is in the heads of people who have nothing to do with the player: the day, and news about the same thing. */
function theirDay(post: StoredPost, at: Ms): string {
  const news = headlines
    .get()
    .items.filter(
      (one) =>
        one.about !== 'player' &&
        one.at <= at &&
        at - one.at < 14 * DAY &&
        overlap(one.title, post.text) > 0.3
    )
    .slice(0, 3)
    .map(({ title }) => `- ${oneLine(title)}`);
  return `<world>\nNow: ${inHomeTime(at, { dateStyle: 'full', timeStyle: 'short' })}.${
    clock.now() - at > DAY ? ' Nobody knows anything of what came later.' : ''
  }${news.length ? `\nIn the news:\n${news.join('\n')}` : ''}\n</world>`;
}

interface Bunch {
  wanted: number;
  /** `past`: they stood there before, further down. */
  round: number | 'past';
  /** They show it to their own followers instead of answering. */
  quotes?: boolean;
}

/** Returns how many came. */
async function writeReplies(post: StoredPost, { wanted, round, quotes }: Bunch): Promise<number> {
  const past = round === 'past';
  const above = ancestorsOf(post, 6);
  // Under what the player posted everybody has the player in mind. Elsewhere hardly anybody has heard of them.
  const ours = isOwn(above[0] ?? post);
  const takesPart = above.some(isOwn);
  const answers = quotes ? quotesOf(post.id) : repliesTo(post.id);
  // Real people are read but not drawn into conversations with people who do not exist.
  const real = answers.filter((r) => r.provenance === 'mirrored').slice(0, 12);
  const invented = answers.filter((r) => r.provenance !== 'mirrored');
  const existing = quotes ? [] : invented.slice(-14);
  const elsewhere = above.length ? besides(post) : quotes ? repliesTo(post.id).slice(-12) : [];
  const older = [...elsewhere.slice(-14), ...invented.slice(0, quotes ? undefined : -14).slice(-30)];
  const author = accountById(post.authorId);
  const authorActor = actorOfAccount(author);
  await peopleKnown();
  // A fictional or simulated author can step into their own thread; a mirrored one has only said what they said.
  const host = authorActor && post.provenance !== 'mirrored' && !quotes ? [authorActor.id] : [];
  const invites = (id: Id): boolean => !isMine(id) && !accountById(id)?.mirroredAt && !host.includes(id);
  const spoke = invented.map((r) => r.authorId).filter(invites);
  const talking = past || quotes ? [] : spoke.slice(-3);
  // Whoever has said something in this conversation has said it. One of them may have more to say.
  const heard = [...new Set(elsewhere.map((r) => r.authorId).filter(invites))];
  const back = chaos.sample(
    heard.filter((id) => !spoke.includes(id)),
    ours && !quotes ? 1 : 0
  );
  const then = past ? Math.min(clock.now(), post.createdAt + DAY) : clock.now();
  // Under a comment people talk to whoever wrote it; how they stand to the name at the top still shows.
  const top = accountById((above[0] ?? post).authorId);
  const fame = await fameOf(
    (author && speaksFor(author, post.text)) ?? (top && speaksFor(top, above[0]?.text)),
    'live'
  );
  const cast = [
    ...pickCast({
      text: `${above.at(-1)?.text ?? ''} ${post.text} ${post.card?.title ?? ''}`,
      count: Math.min(24, wanted + 8),
      include: [...host, ...talking, ...back],
      exclude: [...spoke, ...heard].filter((id) => !talking.includes(id) && !back.includes(id)),
      suits: (actor) => actor.real || joinedAt(actor) < then,
      pull: fame && ((actor) => pullOf(actor, fame)),
      random: chaos
    }),
    ...(past ? [] : plausibleGuests(post))
  ];
  if (!cast.length) return 0;
  const people = new Map(cast.map((actor) => [accountOfActor(actor).handle, actor]));
  const Replies = z.object({
    points: pointsFor(wanted),
    newcomers: Newcomers,
    replies: z
      .array(z.object(commentFields([...people.keys()])))
      .describe(`${wanted} to ${wanted + 2} comments`)
  });
  await seePictures([post, above.at(-1), storedPost(post.quoteId)], 'live');
  const made = pointsMade([...elsewhere, ...invented]);
  const old = clock.now() - then > DAY;
  const { newcomers, replies } = await brain.json({
    task: 'x.thread',
    lane: 'live',
    system: THREAD_SYSTEM,
    prompt: `${ours ? worldBrief({ news: 3 }) : theirDay(post, then)}
<post>
${above.map((p) => `(above it) ${postLine(p, { limit: 300 })}`).join('\n')}
${postLine(post, { numbers: !old, limit: 1500 })}
Posted ${old ? `on ${inHomeTime(post.createdAt, { dateStyle: 'long' })}, a few hours` : describeAge(clock.now() - post.createdAt)} ago.${author?.bio ? ` Author: ${author.bio.replace(/\s+/g, ' ').slice(0, 160)}` : ''}
</post>
${fame ? fameText(fame, post.id) : ''}
<already_said>
${real.map((r) => `(no number, do not answer) ${postLine(r, { limit: 120 })}`).join('\n')}
${older.map((r) => `(no number${elsewhere.includes(r) ? ', elsewhere in this conversation' : ''}) ${postLine(r, { limit: 110 })}`).join('\n')}
${existing.map((r, i) => `${i + 1}. ${postLine(r, { limit: 200 })}`).join('\n')}
</already_said>
${madeText(made)}
<people>
${[...people].map(([handle, actor]) => `${castLine(actor, handle, { stranger: !takesPart, about: post.text })}${actor.real ? '' : `${fame ? stanceLine(actor, fame, 0, post.id) : ''}${inPassing(chaos)}`}`).join('\n')}
</people>
<situation>
Your first comment has number ${existing.length + 1}. ${wishes(wanted, past || round || !chaos.chance(0.5) ? 0 : 1)} ${fame && !above.length ? fansAmong(wanted, cast, fame) : ''} ${facing(post, quotes)}
</situation>`,
    schema: Replies
  });
  const fresh = settle(newcomers.slice(0, past ? 0 : 1));
  for (const [ref, { actor }] of fresh) people.set(ref, actor);
  const kept = select(
    onePointEach(quotes ? replies.map((one) => ({ ...one, to: 0 })) : replies, made)
      .slice(0, 20)
      .map((one) => (fame && asksForProof(one.text) ? { ...one, text: '', what: '' } : one)),
    existing,
    older,
    (by) => people.get(by)
  );
  const extras = await furnish(kept, NOWHERE);
  const written = arrange(
    post,
    existing,
    kept.map((reply, i) => reply && { ...reply, ...extras[i], spam: fresh.get(reply.by)?.spam }),
    people,
    round,
    quotes
  );
  putPosts(written.map(({ reply }) => reply));
  for (const { reply, picture, gif } of written) if (picture || gif) makePiece(reply.id, { picture, gif });
  return written.length;
}

/** "Show more replies" under any post: the player's own have their own crowd. */
export const showMore = (postId: Id): Promise<void> =>
  scrollOn(postId, async (lane) => {
    const post = storedPost(postId);
    if (!post || post.status !== 'live') return 0;
    const age = clock.now() - post.createdAt;
    const wanted = clamp(missing(post), 3, 10);
    return isOwn(post)
      ? writeCrowd(postId, { count: wanted, at: post.createdAt, over: Math.min(age, DAY), lane, quiet: true })
      : writeReplies(post, { wanted, round: 'past' });
  });

/** "View quotes": those who showed a post to their own followers, a handful at a time. */
export const showQuotes = (postId: Id): Promise<void> =>
  scrollOn(
    postId,
    async (lane) => {
      const post = storedPost(postId);
      if (!post || post.status !== 'live') return 0;
      const wanted = clamp(viewPost(post).metrics.quotes - quotesOf(postId, Infinity).length, 1, 8);
      const over = Math.min(clock.now() - post.createdAt, DAY);
      return isOwn(post)
        ? writeCrowd(postId, { count: wanted, at: post.createdAt, over, lane, quiet: true, quotes: true })
        : writeReplies(post, { wanted, round: 'past', quotes: true });
    },
    'quotes'
  );

/** How long after a post somebody answers it: half of them within an hour or two, hardly anybody after three days. */
export const delayOf = (share: number): Ms => 2 * MINUTE + 3 * HOUR * (-Math.log(1 - share * 0.985)) ** 2.2;

function whenSaid(age: Ms): Ms {
  const share = chaos.next();
  const after = delayOf(share);
  return after < age * 0.97 ? after : age * share * 0.97;
}

/** Gives the replies times and numbers: most happened since the post went up, the last few arrive while one reads. */
export function arrange(
  post: StoredPost,
  existing: StoredPost[],
  replies: ((Said & Extras & { spam?: boolean }) | undefined)[],
  people: Map<string, Actor>,
  round: number | 'past',
  quotes = false
): ({ reply: StoredPost } & Pick<Extras, 'picture' | 'gif'>)[] {
  const now = clock.now();
  const age = Math.max(MINUTE, now - post.createdAt);
  const crowd = readersOf(post);
  const live = age < FRESH;
  const known: (StoredPost | undefined)[] = [...existing];
  const written: ({ reply: StoredPost } & Pick<Extras, 'picture' | 'gif'>)[] = [];
  for (const [i, entry] of replies.entries()) {
    const actor = entry && people.get(entry.by);
    if (!entry || !actor || !(entry.text.trim() || entry.media || entry.picture || entry.gif)) {
      known.push(undefined);
      continue;
    }
    const parent = (entry.to > 0 && known[Math.round(entry.to) - 1]) || post;
    const late = live && round !== 'past' && (round > 0 || i >= replies.length * 0.72);
    const at: Ms = late
      ? now + chaos.float(8, 200) * SECOND + (i % 4) * 15 * SECOND
      : post.createdAt + whenSaid(age);
    const createdAt = Math.max(
      at,
      parent.createdAt + chaos.float(20, 400) * SECOND * Math.min(1, age / HOUR + 0.05)
    );
    const reply = writtenPost({
      author: accountOfActor(actor),
      text: entry.text,
      at: createdAt,
      ...(quotes ? { quoteId: post.id } : { replyTo: parent }),
      ...(entry.media && { media: [entry.media] })
    });
    if (entry.point) reply.point = entry.point;
    Object.assign(reply, votesOn(entry.poll, createdAt, Math.max(20, crowd * 0.01)));
    if (entry.spam) reply.status = 'limited';
    if (entry.picture || entry.gif) reply.making = true;
    reply.waves = [
      bystanderWave({
        actor: { reach: audienceOf(actor) },
        appeal: entry.spam ? 0 : clamp(entry.appeal / 10, 0, 1),
        at: createdAt,
        crowd: quotes ? 0 : parent === post ? crowd : crowd * 0.15,
        parentLikes: finalMetrics(parent).likes,
        seed: reply.id,
        tau: Math.min(3 * HOUR, Math.max(10 * MINUTE, age / 3))
      })
    ];
    known.push(reply);
    written.push({ reply, picture: entry.picture, gif: entry.gif });
  }
  return written;
}
