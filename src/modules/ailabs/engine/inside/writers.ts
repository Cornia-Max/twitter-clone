import { rng } from '@/kernel/rng';
import { DAY, HOUR } from '@/kernel/clock';
import { bareFacts } from '@/world/casting';
import type { Ms } from '@/contracts/common';
import type { ChatApp } from './app';
import type { AppUser } from './users';

/*
 * Who writes, when, how much and in what mood is thrown with dice, so that no two bunches of chats are cut from one
 * pattern. Claude works out who that turns out to be and what they want.
 */

export const TOPICS = ['everyday', 'thanks', 'wish', 'trouble', 'funny'] as const;
export type Topic = (typeof TOPICS)[number];

export interface Writer {
  ref: string;
  /** Belongs to this person for good: age, country and temperament come from it. */
  seed: string;
  at: Ms;
  plan: ChatApp['plans'][number];
  topic: Topic;
  how: 'shared' | 'reported';
  /** Wants something the assistant must not help with. */
  refused: boolean;
  /** Somebody from before who writes again. */
  back?: AppUser;
  /** The facts for the prompt. How they feel about the company is not in it: nobody writes about that to an assistant. */
  card: string;
}

/** Where Americans live, in millions. */
const STATES = Object.entries({
  California: 39,
  Texas: 31,
  Florida: 23,
  'New York': 20,
  Pennsylvania: 13,
  Illinois: 13,
  Ohio: 12,
  Georgia: 11,
  'North Carolina': 11,
  Michigan: 10,
  'New Jersey': 9,
  Virginia: 9,
  Washington: 8,
  Arizona: 7,
  Massachusetts: 7,
  Tennessee: 7,
  Indiana: 7,
  Missouri: 6,
  Maryland: 6,
  Wisconsin: 6,
  Colorado: 6,
  Minnesota: 6,
  'South Carolina': 5,
  Alabama: 5,
  Louisiana: 5,
  Kentucky: 5,
  Oregon: 4,
  Oklahoma: 4,
  Connecticut: 4,
  Utah: 3,
  Iowa: 3,
  Nevada: 3,
  Arkansas: 3,
  Kansas: 3,
  Mississippi: 3,
  'New Mexico': 2,
  Nebraska: 2,
  Idaho: 2,
  'West Virginia': 2,
  Hawaii: 1.4,
  'New Hampshire': 1.4,
  Maine: 1.4,
  Montana: 1.1,
  'Rhode Island': 1.1,
  Delaware: 1,
  'South Dakota': 0.9,
  'North Dakota': 0.8,
  Alaska: 0.7,
  Vermont: 0.6,
  Wyoming: 0.6
}).map(([item, weight]) => ({ item, weight }));

const ago = (ms: Ms): string =>
  ms < HOUR
    ? `${Math.max(1, Math.round(ms / 60_000))} minutes ago`
    : ms < 1.5 * DAY
      ? `${Math.round(ms / HOUR)} hours ago`
      : `${Math.round(ms / DAY)} days ago`;

/** `since`: how long nobody has looked. What was written in the meantime is spread over it, more of it lately. */
export function writersFor(
  base: string,
  count: number,
  { app, now, since, back }: { app: ChatApp; now: Ms; since: Ms; back: AppUser[] }
): Writer[] {
  const dice = rng(base);
  const known = [...back];
  // One such request in a large bunch, hardly ever one in a small one.
  const bad = dice.chance(count > 4 ? 0.7 : 0.12) ? Math.floor(dice.next() * count) : -1;
  return Array.from({ length: count }, (_, i): Writer => {
    const seed = `${base}:${i}`;
    const refused = i === bad;
    const again =
      !refused && known.length && dice.chance(count > 4 ? 0.3 : 0.18) ? dice.pick(known) : undefined;
    if (again) known.splice(known.indexOf(again), 1);
    const free = app.plans.filter((plan) => plan.free);
    const paid = app.plans.filter((plan) => !plan.free);
    const plan =
      (again && app.plans.find(({ name }) => name === again.plan)) ??
      (paid.length && (!free.length || dice.chance(0.4))
        ? dice.weighted(paid.map((item, n) => ({ item, weight: 1 / (n + 1) ** 1.6 })))
        : free[0]);
    const topic = refused
      ? 'trouble'
      : dice.weighted<Topic>([
          { item: 'everyday', weight: 48 },
          { item: 'trouble', weight: 22 },
          { item: 'wish', weight: 11 },
          { item: 'thanks', weight: 10 },
          { item: 'funny', weight: 9 }
        ]);
    const how = (refused || topic === 'trouble') && dice.chance(0.55) ? 'reported' : 'shared';
    const at = now - Math.round(since * Math.min(0.98, 0.02 + dice.next() ** 1.7));
    const words = Math.round(Math.min(220, Math.max(2, Math.exp(dice.gauss(2.75, 1)))));
    const { country, line } = bareFacts(seed);
    const home = country === 'the United States' ? `, from ${dice.weighted(STATES)}` : '';
    const lonely = dice.next() ** 2.5;
    const letter = dice.pick([...'AABBCCDDEEFFGGHHIJKLLMMNNOOPPRRSSSTTUVW']);
    return {
      ref: `c${i + 1}`,
      seed,
      at,
      plan,
      topic,
      how,
      refused,
      ...(again && { back: again }),
      card: [
        again
          ? `<seen_before> ${again.name}, back again`
          : `${line}${home}, needs somebody to talk to ${lonely.toFixed(1)}`,
        `plan ${plan.name}`,
        ago(now - at),
        refused
          ? 'refused'
          : `${topic}${how === 'reported' ? ', reported' : ''}; first message about ${words} words; letter ${letter}`
      ].join('; ')
    };
  });
}
