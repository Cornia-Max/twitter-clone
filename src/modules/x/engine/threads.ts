import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { clock, DAY, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { chaos, clamp } from '@/kernel/rng';
import { mirror } from '@/mirror';
import { actors } from '@/world/actors';
import { worldBrief } from '@/world/brief';
import { secrets } from '@/world/settings';
import { accountById, accountOfActor, actorOfAccount, audienceOf } from './accounts';
import { troubleText } from './brain-trouble';
import { finalMetrics } from './metrics';
import { Attached, ATTACHING, findGifs, illustrate, seePictures, sketcherOf } from './pictures';
import { castLine, peopleKnown, pickCast } from './population';
import {
  ancestorsOf,
  bystanderWave,
  fetchPost,
  importPosts,
  postLine,
  putPosts,
  repliesTo,
  storedPost,
  writtenPost
} from './posts';
import { readersOf } from './react';
import { isMine, life, setBusy, setTrouble } from './state';
import { topicOf } from './topics';
import type { Actor } from '@/contracts/actors';
import type { Id, MediaItem, Ms } from '@/contracts/common';
import type { StoredPost } from './types';

const THREAD_SYSTEM = `You write the replies under one post on X the way they would really look.
You get the post, what was already said, and a cast. Everyone writes as themselves, reacting to what the post actually says: jokes, questions, corrections, personal stories, complaints, one-word reactions, people who only read half of it, people arguing with each other. Nobody summarises the post. Nobody praises for no reason. Under posts by big accounts most replies are off-topic wishes, jokes and grievances.
- by: a handle from the cast; most people appear once, two or three who get into an argument appear again.
- to: 0 answers the post, any other number answers the reply with that number. About a third should answer another reply, and the person who was answered often answers back.
- Entries marked REAL are official accounts or public figures. Use one only if it would plausibly take part in exactly this thread, at most once; usually leave them out.
- appeal: how much readers like it. Few are above 6.
- ${ATTACHING}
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

const MAX_ROUNDS = 4;
const running = new Set<Id>();

/**
 * Opening a post brings its conversation: once in full, then a few more replies while the player keeps coming back to
 * something recent.
 */
export async function enliven(postId: Id): Promise<void> {
  const post = storedPost(postId) ?? (await fetchPost(postId));
  if (!post || running.has(postId) || post.status !== 'live') return;
  const now = clock.now();
  const record = life.get().threads[postId];
  const age = now - post.createdAt;
  // What was written long ago may have been cleared away since.
  const empty =
    !!record && now - record.at > DAY && repliesTo(postId).every((r) => r.provenance === 'mirrored');
  const rounds = empty ? 0 : (record?.rounds ?? 0);
  // The player's own posts are answered by the judge, not by whoever happens to be written here.
  if (isMine(post.authorId)) return;
  if (rounds > 0 && (rounds >= MAX_ROUNDS || age > 2 * DAY || now - record.at < 25 * MINUTE * rounds)) return;

  running.add(postId);
  const key = `thread:${postId}`;
  setBusy(key, true);
  setTrouble(key);
  try {
    // What real people really answered comes first, exactly as they wrote it.
    if (post.provenance === 'mirrored') importPosts(await mirror.xReplies(post.id));
    const lane = 'live';
    if (!brainAvailable(lane))
      throw new BrainError(secrets.get().anthropicKey ? 'budget' : 'no_key', 'unavailable');
    await writeReplies(post, rounds === 0 ? 8 + chaos.int(0, 6) : chaos.int(3, 5), rounds);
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

async function writeReplies(post: StoredPost, wanted: number, round: number): Promise<void> {
  const above = ancestorsOf(post, 6);
  const answers = repliesTo(post.id);
  // Real people are read but not drawn into conversations with people who do not exist.
  const real = answers.filter((r) => r.provenance === 'mirrored').slice(0, 5);
  const existing = answers.filter((r) => r.provenance !== 'mirrored').slice(0, 14);
  const author = accountById(post.authorId);
  const authorActor = actorOfAccount(author);
  await peopleKnown();
  // A fictional or simulated author can step into their own thread; a mirrored one has only said what they said.
  const host = authorActor && post.provenance !== 'mirrored' ? [authorActor.id] : [];
  const cast = [
    ...pickCast({
      text: `${above.at(-1)?.text ?? ''} ${post.text} ${post.card?.title ?? ''}`,
      count: Math.min(18, wanted + 5),
      include: [
        ...host,
        ...existing.map((r) => r.authorId).filter((id) => !isMine(id) && !accountById(id)?.mirroredAt)
      ].slice(0, 6),
      random: chaos
    }),
    ...plausibleGuests(post)
  ];
  const people = new Map(cast.map((actor) => [accountOfActor(actor).handle, actor]));
  const Replies = z.object({
    replies: z
      .array(
        z.object({
          by: z.enum([...people.keys()] as [string, ...string[]]),
          to: z.number().describe('0 for the post, or the number of an earlier reply'),
          text: z.string(),
          appeal: z.number().describe('0 to 10'),
          ...Attached
        })
      )
      .describe(`${wanted} to ${wanted + 2} replies`)
  });
  await seePictures([post, above.at(-1), storedPost(post.quoteId)], 'live');
  const { replies } = await brain.json({
    task: 'x.thread',
    lane: 'live',
    system: THREAD_SYSTEM,
    prompt: `${worldBrief({ news: 3 })}
<post>
${above.map((p) => `(earlier) ${postLine(p, { limit: 300 })}`).join('\n')}
${postLine(post, { numbers: true, limit: 1500 })}
Posted ${describeAge(clock.now() - post.createdAt)} ago.${author?.bio ? ` Author: ${author.bio.replace(/\s+/g, ' ').slice(0, 160)}` : ''}
</post>
<already_said>
${real.map((r) => `(no number, do not answer) ${postLine(r, { limit: 160 })}`).join('\n')}
${existing.map((r, i) => `${i + 1}. ${postLine(r, { limit: 200 })}`).join('\n')}
</already_said>
<cast>
${[...people].map(([handle, actor]) => castLine(actor, handle)).join('\n')}
</cast>
Write ${wanted} new replies. Your first one has number ${existing.length + 1}.`,
    schema: Replies
  });
  const kept = replies.slice(0, 20);
  const gifs = await findGifs(kept);
  const written = arrange(
    post,
    existing,
    kept.map((reply, i) => ({ ...reply, media: gifs[i] })),
    people,
    round
  );
  putPosts(written);
  const sketch = sketcherOf(kept);
  const canvas =
    sketch &&
    written.find(
      ({ id, text, authorId }) =>
        text === sketch.text.trim() &&
        accountById(authorId)?.handle === sketch.by &&
        !written.some(({ replyToId }) => replyToId === id)
    );
  // It appears while the thread is being read, not in the middle of what was said hours ago.
  if (canvas && clock.now() - post.createdAt < 3 * DAY) illustrate(canvas.id, sketch.picture);
}

/** Gives the replies times and numbers: most happened since the post went up, the last few arrive while one reads. */
export function arrange(
  post: StoredPost,
  existing: StoredPost[],
  replies: { by: string; to: number; text: string; appeal: number; media?: MediaItem }[],
  people: Map<string, Actor>,
  round: number
): StoredPost[] {
  const now = clock.now();
  const age = Math.max(MINUTE, now - post.createdAt);
  const crowd = readersOf(post);
  const live = age < 3 * DAY;
  const known: (StoredPost | undefined)[] = [...existing];
  const written: StoredPost[] = [];
  for (const [i, entry] of replies.entries()) {
    const actor = people.get(entry.by);
    if (!actor || !(entry.text.trim() || entry.media)) {
      known.push(undefined);
      continue;
    }
    const parent = (entry.to > 0 && known[Math.round(entry.to) - 1]) || post;
    const late = live && (round > 0 || i >= replies.length * 0.72);
    const at: Ms = late
      ? now + chaos.float(8, 200) * SECOND + (i % 4) * 15 * SECOND
      : post.createdAt + age * chaos.next() ** (age > HOUR ? 2.2 : 1.1) * 0.97;
    const createdAt = Math.max(
      at,
      parent.createdAt + chaos.float(20, 400) * SECOND * Math.min(1, age / HOUR + 0.05)
    );
    const reply = writtenPost({
      author: accountOfActor(actor),
      text: entry.text,
      at: createdAt,
      replyTo: parent,
      ...(entry.media && { media: [entry.media] })
    });
    reply.waves = [
      bystanderWave({
        actor: { reach: audienceOf(actor) },
        appeal: clamp(entry.appeal / 10, 0, 1),
        at: createdAt,
        crowd: parent === post ? crowd : crowd * 0.15,
        parentLikes: finalMetrics(parent).likes,
        seed: reply.id,
        tau: Math.min(3 * HOUR, Math.max(10 * MINUTE, age / 3))
      })
    ];
    known.push(reply);
    written.push(reply);
  }
  return written;
}

export function describeAge(ms: Ms): string {
  if (ms < HOUR) return `${Math.max(1, Math.round(ms / MINUTE))} minutes`;
  if (ms < 2 * DAY) return `${Math.round(ms / HOUR)} hours`;
  return `${Math.round(ms / DAY)} days`;
}
