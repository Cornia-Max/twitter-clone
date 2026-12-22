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
import { commentFields, COMMENTING, furnish, Newcomers, select, settle, votesOn, wishes } from './crowd';
import { finalMetrics } from './metrics';
import { makePiece, seePictures } from './pictures';
import { castLine, peopleKnown, pickCast } from './population';
import {
  ancestorsOf,
  bystanderWave,
  describeAge,
  fetchPost,
  importPosts,
  postLine,
  putPosts,
  readersOf,
  repliesTo,
  storedPost,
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
  // A comment that a few people have seen has nobody arguing below it.
  const quietly = !!post.replyToId && post.provenance !== 'mirrored' && readersOf(post) < 800;
  if (quietly) return;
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

/** `past`: they stood there before, further down. Returns how many came. */
async function writeReplies(post: StoredPost, wanted: number, round: number, past = false): Promise<number> {
  const above = ancestorsOf(post, 6);
  const answers = repliesTo(post.id);
  // Real people are read but not drawn into conversations with people who do not exist.
  const real = answers.filter((r) => r.provenance === 'mirrored').slice(0, 5);
  const invented = answers.filter((r) => r.provenance !== 'mirrored');
  const existing = invented.slice(-14);
  const older = invented.slice(0, -14).slice(-30);
  const author = accountById(post.authorId);
  const authorActor = actorOfAccount(author);
  await peopleKnown();
  // A fictional or simulated author can step into their own thread; a mirrored one has only said what they said.
  const host = authorActor && post.provenance !== 'mirrored' ? [authorActor.id] : [];
  const spoke = invented.map((r) => r.authorId).filter((id) => !isMine(id) && !accountById(id)?.mirroredAt);
  const talking = past ? [] : spoke.slice(-3);
  const cast = [
    ...pickCast({
      text: `${above.at(-1)?.text ?? ''} ${post.text} ${post.card?.title ?? ''}`,
      count: Math.min(24, wanted + 8),
      include: [...host, ...talking],
      exclude: spoke.filter((id) => !talking.includes(id)),
      random: chaos
    }),
    ...plausibleGuests(post)
  ];
  const people = new Map(cast.map((actor) => [accountOfActor(actor).handle, actor]));
  const Replies = z.object({
    newcomers: Newcomers,
    replies: z
      .array(z.object(commentFields([...people.keys()])))
      .describe(`${wanted} to ${wanted + 2} comments`)
  });
  await seePictures([post, above.at(-1), storedPost(post.quoteId)], 'live');
  const { newcomers, replies } = await brain.json({
    task: 'x.thread',
    lane: 'live',
    system: THREAD_SYSTEM,
    prompt: `${worldBrief({ news: 3 })}
<post>
${above.map((p) => `(above it) ${postLine(p, { limit: 300 })}`).join('\n')}
${postLine(post, { numbers: true, limit: 1500 })}
Posted ${describeAge(clock.now() - post.createdAt)} ago.${author?.bio ? ` Author: ${author.bio.replace(/\s+/g, ' ').slice(0, 160)}` : ''}
</post>
<already_said>
${real.map((r) => `(no number, do not answer) ${postLine(r, { limit: 160 })}`).join('\n')}
${older.map((r) => `(no number) ${postLine(r, { limit: 110 })}`).join('\n')}
${existing.map((r, i) => `${i + 1}. ${postLine(r, { limit: 200 })}`).join('\n')}
</already_said>
<people>
${[...people].map(([handle, actor]) => castLine(actor, handle)).join('\n')}
</people>
<situation>
Your first comment has number ${existing.length + 1}. ${wishes(wanted, past || round || !chaos.chance(0.5) ? 0 : 1)}
</situation>`,
    schema: Replies
  });
  const fresh = settle(newcomers.slice(0, 1));
  for (const [ref, { actor }] of fresh) people.set(ref, actor);
  const kept = select(replies.slice(0, 20), existing, older);
  const extras = await furnish(kept, NOWHERE);
  const written = arrange(
    post,
    existing,
    kept.map((reply, i) => reply && { ...reply, ...extras[i], spam: fresh.get(reply.by)?.spam }),
    people,
    past ? 'past' : round
  );
  putPosts(written.map(({ reply }) => reply));
  for (const { reply, picture } of written) if (picture) makePiece(reply.id, { picture });
  return written.length;
}

/** "Show more replies" under any post: the player's own have their own crowd. */
export const showMore = (postId: Id): Promise<void> =>
  scrollOn(postId, async (lane) => {
    const post = storedPost(postId);
    if (!post || post.status !== 'live') return 0;
    const age = clock.now() - post.createdAt;
    return isMine(post.authorId)
      ? writeCrowd(postId, { count: 10, at: post.createdAt, over: Math.min(age, DAY), lane, quiet: true })
      : writeReplies(post, 10, 1, true);
  });

/** Gives the replies times and numbers: most happened since the post went up, the last few arrive while one reads. */
export function arrange(
  post: StoredPost,
  existing: StoredPost[],
  replies: ((Said & Extras & { spam?: boolean }) | undefined)[],
  people: Map<string, Actor>,
  round: number | 'past'
): { reply: StoredPost; picture?: string }[] {
  const now = clock.now();
  const age = Math.max(MINUTE, now - post.createdAt);
  const crowd = readersOf(post);
  const live = age < 3 * DAY;
  const known: (StoredPost | undefined)[] = [...existing];
  const written: { reply: StoredPost; picture?: string }[] = [];
  for (const [i, entry] of replies.entries()) {
    const actor = entry && people.get(entry.by);
    if (!entry || !actor || !(entry.text.trim() || entry.media || entry.picture)) {
      known.push(undefined);
      continue;
    }
    const parent = (entry.to > 0 && known[Math.round(entry.to) - 1]) || post;
    const late = live && round !== 'past' && (round > 0 || i >= replies.length * 0.72);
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
    Object.assign(reply, votesOn(entry.poll, createdAt, Math.max(20, crowd * 0.01)));
    if (entry.spam) reply.status = 'limited';
    if (entry.picture) reply.making = true;
    reply.waves = [
      bystanderWave({
        actor: { reach: audienceOf(actor) },
        appeal: entry.spam ? 0 : clamp(entry.appeal / 10, 0, 1),
        at: createdAt,
        crowd: parent === post ? crowd : crowd * 0.15,
        parentLikes: finalMetrics(parent).likes,
        seed: reply.id,
        tau: Math.min(3 * HOUR, Math.max(10 * MINUTE, age / 3))
      })
    ];
    known.push(reply);
    written.push({ reply, picture: entry.picture });
  }
  return written;
}
