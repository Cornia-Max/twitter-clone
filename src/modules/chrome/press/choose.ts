import { HOUR, MINUTE } from '@/kernel/clock';
import { clamp, rng } from '@/kernel/rng';
import type { Ms } from '@/contracts/common';
import type { Headline } from '@/world/headlines';
import type { Outlet } from './outlets';

/** How much an event matters to a newsroom: the importance of the event times how much it is their kind of story. */
export function interest(outlet: Pick<Outlet, 'kinds' | 'topics' | 'id'>, headline: Headline): number {
  const kind = outlet.kinds[headline.kind] ?? 0;
  const topic = outlet.topics.test([...headline.tags, headline.title].join(' ')) ? 1 : 0;
  // The local paper writes about its own people and about nobody else.
  if (outlet.id === 'local' && headline.about !== 'player') return 0;
  const fit = Math.max(kind, topic) + (kind && topic ? 0.25 : 0);
  const distance = headline.about === 'player' ? 1 : 0.6;
  return headline.importance * (fit || 0.35) * distance;
}

/**
 * The newsrooms that take a look at an event at all, keenest first. Most events interest nobody; the big ones interest
 * everybody. The same event always gets the same answer.
 */
export function interested(outlets: Outlet[], headline: Headline): Outlet[] {
  const most = 1 + Math.floor(clamp(headline.importance, 0, 1) * 5);
  return outlets
    .map((outlet) => {
      const ratio = interest(outlet, headline) / outlet.threshold;
      const luck = rng(`${headline.id}:${outlet.id}`).next();
      return { outlet, ratio, takes: ratio >= 1 && luck < clamp(0.25 + (ratio - 1) * 0.25, 0, 1) };
    })
    .filter(({ takes }) => takes)
    .sort((a, b) => b.ratio - a.ratio)
    .slice(0, most)
    .map(({ outlet }) => outlet);
}

/** How soon editors sit down over an event: minutes for a sensation, most of a day for a trifle. */
export const noticeIn = (importance: number): Ms =>
  clamp((4 * MINUTE) / Math.max(0.02, importance) ** 1.6, 4 * MINUTE, 9 * HOUR);

/** How long the player gets for an answer. */
export const answerTime = (importance: number, hours: number): Ms =>
  clamp(hours || 8, importance > 0.6 ? 1 : 3, importance > 0.6 ? 4 : 30) * HOUR;

/** From decision to page. An answer that has come in is worked in at once. */
export const writingTime = (kind: 'article' | 'brief', importance: number, seed: string): Ms => {
  const base = kind === 'brief' ? 12 * MINUTE : 55 * MINUTE;
  return base * rng(seed).float(0.6, 1.6) * (importance > 0.6 ? 0.35 : 1);
};

/** Readers who say something under an article. */
export const commentCount = (importance: number, seed: string): number =>
  Math.round(clamp(rng(seed).gauss(1 + importance * 11, 1.6), 0, 12));
