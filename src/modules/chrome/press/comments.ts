import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { oneLine } from '@/brain/quote';
import { clock, HOUR, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { rng } from '@/kernel/rng';
import { onTask, pendingTasks, schedule } from '@/kernel/scheduler';
import { paced, travels } from '@/world/buzz';
import { castPeople } from '@/world/casting';
import { standMark } from '@/world/fans/mark';
import { persona } from '@/world/personas';
import { getPlayer, playerName } from '@/world/player';
import { readerCount } from './choose';
import { outletOnHost } from './outlets';
import { articleById, changeArticle } from './state';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Article, Comment } from './state';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'chrome.press.comments': { articleId: Id };
    /** Somebody may answer what the player wrote under an article. */
    'chrome.press.answer': { articleId: Id; commentId: Id };
  }
}

const SYSTEM = `You write the comments under an article, each by one of the given readers in exactly their voice. Real comment sections: somebody who only read the title, somebody who knows the field and corrects a detail, a joke, a complaint about something else, a question nobody answers, a dry one-liner. Most are one or two sentences. They react to what the article says and to each other, do not praise each other, and add no new facts about the player. replies_to names an earlier comment they answer, or none. An empty text means that this reader scrolls on, as most readers do: under a small story one or two of them write something, often nobody.`;

/** Readers find the story over the next hours. */
export function discuss(article: Article, at: Ms): void {
  schedule(
    'chrome.press.comments',
    { articleId: article.id },
    {
      at: at + (travels(article.importance ?? 0, 'readers', rng(article.id)) ?? 0),
      key: `comments:${article.id}`
    }
  );
}

const thread = (comments: Comment[]): string =>
  comments
    .map((c, i) => `c${i + 1} ${oneLine(c.name)}${c.seed ? '' : ' (the player)'}: ${oneLine(c.text)}`)
    .join('\n');

async function round(article: Article, seeds: string[], at: Ms, spread: Ms, note = ''): Promise<void> {
  const outlet = outletOnHost(article.outletDomain);
  await castPeople(seeds, 'ambient', {
    where: outlet
      ? `the comments of ${outlet.name}. ${outlet.voice.split('.')[0]}`
      : `the comments of ${article.outlet}`,
    country: outlet?.id === 'local' ? getPlayer()?.home.country : undefined
  }).catch(() => undefined);
  const people = seeds.map(persona);
  const refs = people.map((_, i) => `r${i + 1}`) as [string, ...string[]];
  const before = article.comments.slice(-12);
  const { comments } = await brain.json({
    task: 'press.comments',
    lane: 'ambient',
    system: SYSTEM,
    maxTokens: 1800,
    schema: z.object({
      comments: z.array(
        z.object({
          reader: z.enum(refs),
          text: z.string(),
          replies_to: z.enum(['none', ...before.map((_, i) => `c${i + 1}`), ...refs])
        })
      )
    }),
    prompt: `<article outlet='${oneLine(article.outlet)}'>
${oneLine(article.title)}
${oneLine(article.dek)}
${oneLine(article.body).slice(0, 2500)}
</article>
<comments_so_far>
${thread(before) || 'none'}
</comments_so_far>
<readers>
${people.map((p, i) => `${refs[i]}: ${p.name}, ${p.age}, ${p.occupation}. Writes: ${p.voice}. ${standMark(p)}`).join('\n')}
</readers>
${note}`
  });
  const ids = new Map<string, Id>(before.map((c, i) => [`c${i + 1}`, c.id]));
  const now = clock.now();
  const added: Comment[] = [];
  comments.forEach(({ reader, text, replies_to }, i) => {
    const n = refs.indexOf(reader);
    if (n < 0 || !text.trim() || ids.has(reader)) return;
    const id = newId('comment');
    ids.set(reader, id);
    const r = rng(id);
    added.push({
      id,
      seed: seeds[n],
      name: people[n].name,
      text: text.trim().slice(0, 1200),
      at: Math.min(now, at + ((i + r.next()) / comments.length) * spread),
      likes: Math.floor(r.pareto(1, 1.1) * (0.6 + (article.importance ?? 0) * 6)) - 1,
      ...(ids.get(replies_to) !== id && ids.get(replies_to) && { replyTo: ids.get(replies_to) })
    });
  });
  changeArticle(article.id, (a) => {
    a.comments.push(...added);
    a.discussed = true;
  });
}

export function comment(articleId: Id, text: string, replyTo?: Id): void {
  const id = newId('comment');
  changeArticle(
    articleId,
    (a) =>
      void a.comments.push({
        id,
        name: playerName(),
        text: text.trim().slice(0, 2000),
        at: clock.now(),
        likes: 0,
        replyTo
      })
  );
  const article = articleById(articleId);
  if (!article) return;
  // Only while people still read the article. Whether somebody answers is for them to say.
  const fresh = clock.now() - article.publishedAt < 72 * HOUR;
  const busy = pendingTasks('chrome.press.answer').some(({ payload }) => payload.articleId === articleId);
  if (fresh && !busy)
    schedule(
      'chrome.press.answer',
      { articleId, commentId: id },
      { in: paced(rng(`${id}:in`).float(4, 60) * MINUTE) }
    );
}

const passing = (error: unknown): { retryIn: Ms } | void => {
  if (!(error instanceof BrainError)) throw error;
  if (error.problem !== 'refused') return { retryIn: HOUR };
};

export function openComments(): Unsubscribe {
  const stops = [
    onTask('chrome.press.comments', async ({ articleId }, task) => {
      const article = articleById(articleId);
      if (!article || article.discussed) return;
      if (!brainAvailable('ambient')) return { retryIn: 2 * HOUR };
      const count = readerCount(article.importance ?? 0);
      const seeds = Array.from({ length: count }, (_, i) => `reader:${article.id}:${i}`);
      return round(article, seeds, task.at, 5 * HOUR).catch(passing);
    }),
    onTask('chrome.press.answer', async ({ articleId, commentId }, task) => {
      const article = articleById(articleId);
      const said = article?.comments.find(({ id }) => id === commentId);
      if (!article || !said || !brainAvailable('ambient')) return;
      const known = article.comments.flatMap(({ seed }) => seed ?? []);
      const seeds = [
        ...new Set([rng(commentId).pick([...known, `reader:${commentId}`]), `reader:${commentId}:2`])
      ];
      const note = `The player just wrote: ${oneLine(said.text)}\nThese readers saw it. They answer it only if they would bother.`;
      return round(article, seeds, task.at, 20 * MINUTE, note).catch(passing);
    })
  ];
  return () => stops.forEach((stop) => stop());
}
