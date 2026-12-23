import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { oneLine, quoted } from '@/brain/quote';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { clamp, rng } from '@/kernel/rng';
import { onTask, pendingTasks, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { catches, paced, travels } from '@/world/buzz';
import { castPeople } from '@/world/casting';
import { notify } from '@/world/comms';
import { standMark } from '@/world/fans/mark';
import { controls } from '@/world/holdings';
import { persona } from '@/world/personas';
import { findPublished } from '@/world/published';
import { markdownText } from '../search/corpus';
import { finalPoints, hn } from './state';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { SimArticle } from '@/contracts/press';
import type { Headline } from '@/world/headlines';
import type { HnComment, HnThread } from './state';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'chrome.hn.talk': { threadId: Id; answerTo?: Id };
  }
}

const TOPICS =
  /\bai\b|model|open source|dataset|gpu|server|data cent|software|api|app|website|hugging|benchmark|leak|x$/i;

const SYSTEM = `You write comments of a Hacker News thread, each by one of the given people in exactly their voice. What real threads are like: a pedantic correction, somebody who built the same thing in 2014, a question about the licence, "how is this different from X", a practical detail from experience, a tangent that grows longer than the topic, doubt about the numbers, one short dry joke that gets no reply. Plain text, no Markdown, no emoji, no hashtags. Lengths vary from half a line to two paragraphs. They know only what stands in <thread> and general technical knowledge, invent no facts about the maker, and mostly disagree with each other. replies_to names the comment they answer, or none. An empty text means this person moves on.`;

const changeThread = (id: Id, edit: (thread: HnThread) => void): void =>
  hn.set((s) => {
    const thread = s.threads.find((one) => one.id === id);
    if (thread) edit(thread);
  });
export const threadById = (id: Id): HnThread | undefined => hn.get().threads.find((t) => t.id === id);

const handleOf = (seed: string): string => persona(seed).handles.x?.toLowerCase() ?? 'anon';

function open(input: Omit<HnThread, 'id' | 'comments' | 'rounds'>): HnThread {
  const thread: HnThread = { ...input, id: newId('hn'), comments: [], rounds: 0 };
  hn.set((s) => void s.threads.unshift(thread));
  const points = finalPoints(thread);
  const r = rng(`talk:${thread.id}`);
  // A thread with four points may still get its one comment.
  if (points > 5 || r.chance(0.4))
    schedule(
      'chrome.hn.talk',
      { threadId: thread.id },
      { at: thread.at + paced(r.float(6, 40) * MINUTE * (points > 60 ? 0.4 : 1)), key: `hn:${thread.id}` }
    );
  return thread;
}

/** The player submits something themselves. */
export function submit(input: { title: string; url: string; text?: string; by: string }): HnThread {
  const about = hn.get().threads.filter((t) => t.mine && clock.now() - t.at < DAY).length;
  // Showing something people can try does better than a link to one's own marketing; submitting all day does worse.
  const show = /^show hn:/i.test(input.title);
  const appeal = clamp(
    (show ? 0.09 : 0.03) + (input.text && input.text.length > 200 ? 0.03 : 0) - about * 0.04,
    0,
    1
  );
  const thread = open({
    ...input,
    mine: true,
    at: clock.now(),
    appeal,
    facts: input.url ? (findPublished(input.url)?.shows ?? '') : ''
  });
  const points = finalPoints(thread);
  if (input.url)
    tryService('web')?.sendVisitors(input.url, {
      source: 'news.ycombinator.com',
      // The "new" page alone brings a handful; the front page brings some forty readers for each point.
      visitors: points > 5 ? points * 40 : points * 5,
      overMs: DAY,
      why: `A post on Hacker News: "${input.title}"${input.text ? ` ${input.text.slice(0, 300)}` : ''}`
    });
  return thread;
}

export function reply(threadId: Id, text: string, by: string, parentId?: Id): void {
  const id = newId('hnc');
  changeThread(
    threadId,
    (t) => void t.comments.push({ id, by, text: text.trim(), at: clock.now(), parentId })
  );
  const thread = threadById(threadId);
  if (!thread || clock.now() - thread.at > 4 * DAY) return;
  if (pendingTasks('chrome.hn.talk').some(({ payload }) => payload.answerTo && payload.threadId === threadId))
    return;
  const r = rng(id);
  if (r.chance(finalPoints(thread) > 8 ? 0.75 : 0.3))
    schedule('chrome.hn.talk', { threadId, answerTo: id }, { in: paced(r.float(3, 40) * MINUTE) });
}

/** Eighty characters are all a title gets there, and nobody stops in the middle of a word. */
const titleOf = (text: string): string =>
  text.length <= 80 ? text : text.slice(0, 81).replace(/[\s,.:;]+\S*$/, '');

const known = (url: string): boolean => !!url && hn.get().threads.some((t) => t.url === url);

function hearHeadline(event: Headline): void {
  const led = !!event.actorId && controls(event.actorId);
  // Of everybody else's news only what the trade talks about is handed in at once; the rest comes as an article.
  if (!event.url || known(event.url) || (event.about !== 'player' && !led && event.importance < 0.35)) return;
  if (!TOPICS.test([...event.tags, event.kind, event.title].join(' '))) return;
  const r = rng(`${event.id}:hn`);
  if (!r.chance(clamp(event.importance * 2.2, 0.02, 0.95))) return;
  // Somebody has to find it first.
  open({
    title: titleOf(event.title),
    url: event.url,
    by: handleOf(`hn:${event.id}`),
    at: event.at + (travels(catches(event.importance, event.title), 'hn', r) ?? 0),
    appeal: event.importance,
    facts: event.facts
  });
}

function hearArticle(article: SimArticle): void {
  if (article.provenance !== 'fictional' || known(article.url)) return;
  if (
    hn
      .get()
      .threads.some((t) => article.publishedAt - t.at < DAY && t.facts.includes(article.headlineId ?? '-'))
  )
    return;
  const importance = article.importance ?? 0;
  if (!TOPICS.test([...article.tags, article.title].join(' '))) return;
  // Below this nobody who hands in links has come across it.
  if (importance < 0.15) return;
  open({
    title: titleOf(article.title),
    url: article.url,
    by: handleOf(`hn:${article.id}`),
    at: article.publishedAt + (travels(importance, 'hn', rng(`${article.id}:hn`)) ?? 0),
    appeal: importance * 0.8,
    facts: `${article.dek} ${markdownText(article.body).slice(0, 1800)}`
  });
}

const line = (c: HnComment, i: number): string =>
  `c${i + 1} ${c.by}${c.seed ? '' : ' (the player)'}: ${quoted(c.text)}`;

async function talk(threadId: Id, answerTo: Id | undefined, at: Ms): Promise<void | { retryIn: Ms }> {
  const thread = threadById(threadId);
  if (!thread) return;
  if (!brainAvailable('ambient')) return at - thread.at < 2 * DAY ? { retryIn: 2 * HOUR } : undefined;
  const end = finalPoints(thread);
  const r = rng(`${threadId}:${thread.rounds}:${answerTo ?? ''}`);
  const count = answerTo ? r.int(1, 2) : end > 60 ? r.int(7, 10) : end > 5 ? r.int(3, 6) : 1;
  const seeds = Array.from(
    { length: count },
    (_, i) => `hn:${threadId}:${thread.rounds}:${answerTo ?? ''}:${i}`
  );
  await castPeople(seeds, 'ambient', { where: 'the comments of Hacker News' }).catch(() => undefined);
  const refs = seeds.map((_, i) => `p${i + 1}`) as [string, ...string[]];
  const before = thread.comments.slice(-14);
  const { comments } = await brain.json({
    task: 'hn.comments',
    lane: 'ambient',
    system: SYSTEM,
    maxTokens: 2600,
    schema: z.object({
      comments: z.array(
        z.object({
          person: z.enum(refs),
          text: z.string(),
          replies_to: z.enum(['none', ...before.map((_, i) => `c${i + 1}`), ...refs])
        })
      )
    }),
    prompt: `<thread>
${oneLine(thread.title)}${thread.url ? ` (${thread.url})` : ''}
${oneLine(thread.text ?? '')}
${oneLine(thread.facts)}
</thread>
<comments_so_far>
${before.map(line).join('\n') || 'none'}
</comments_so_far>
<people>
${seeds.map((seed, i) => `${refs[i]}: ${handleOf(seed)}, ${persona(seed).occupation}. Writes: ${persona(seed).voice}. ${standMark(persona(seed))}`).join('\n')}
</people>
${answerTo ? `They read what the player wrote in c${before.findIndex(({ id }) => id === answerTo) + 1} and answer that, if anything.` : ''}`
  });
  const ids = new Map<string, Id>(before.map((c, i) => [`c${i + 1}`, c.id]));
  const spread = answerTo ? 15 * MINUTE : 3 * HOUR;
  const now = clock.now();
  const added: HnComment[] = [];
  for (const { person, text, replies_to } of comments) {
    const n = refs.indexOf(person);
    if (n < 0 || !text.trim() || ids.has(person)) continue;
    const id = newId('hnc');
    const parentId = ids.get(replies_to);
    ids.set(person, id);
    const when = at + ((added.length + r.next()) / comments.length) * spread;
    added.push({
      id,
      seed: seeds[n],
      by: handleOf(seeds[n]),
      text: text.trim().slice(0, 3000),
      at: Math.min(now, when),
      parentId
    });
  }
  changeThread(threadId, (t) => {
    t.comments.push(...added);
    t.rounds++;
  });
  if (thread.mine && added.length)
    notify({
      appId: 'chrome',
      title: 'Hacker News',
      body: `${added.length === 1 ? '1 new comment' : `${added.length} new comments`} on "${thread.title}"`,
      url: `https://news.ycombinator.com/item?id=${threadId}`,
      group: `hn:${threadId}`,
      at: added.at(-1)?.at
    });
}

export function openHackerNews(): Unsubscribe {
  const stops = [
    bus.on('headline', hearHeadline),
    bus.on('press.published', hearArticle),
    onTask('chrome.hn.talk', async ({ threadId, answerTo }, task) => {
      try {
        return await talk(threadId, answerTo, task.at);
      } catch (error) {
        if (!(error instanceof BrainError)) throw error;
        return error.problem === 'refused' ? undefined : { retryIn: HOUR };
      }
    })
  ];
  return () => stops.forEach((stop) => stop());
}
