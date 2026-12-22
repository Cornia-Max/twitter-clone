import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { getActor } from '@/world/actors';
import { inHomeTime } from '@/world/brief';
import { closeChapter, isMine, journal } from '@/world/journal';
import { playerName } from '@/world/player';
import { agency } from './state';
import type { Id, Ms } from '@/contracts/common';

/** The last weeks stay as they are; what lies before is told in chapters, one per calendar month. */
const STAYS_FRESH = 40 * DAY;
/** A month with less in it needs no summary. */
const WORTH_IT = 30;
const LONGEST = 260;

const SYSTEM = `You keep the chronicle of a world. Condense the entries of one month into a chapter. Facts only: names, numbers, dates, promises, prices, quarrels, what was left open. Leave out trifles. Past tense, plain sentences, nothing that is not in the entries.
whole: everything, as somebody who knows all of it would remember it, 90 to 160 words.
open: only what is marked PUBLIC, 30 to 90 words, or an empty string when nothing is.
parts: for each listed person or organisation that has something private to remember, one or two sentences with what they themselves were part of. Never put into one part what only another one knows, and never put anything private into open.`;

/** First instant of the month after the one `at` lies in. */
const nextMonth = (at: Ms): Ms => {
  const date = new Date(at);
  return new Date(date.getFullYear(), date.getMonth() + 1, 1).getTime();
};

let busy = false;

/** Called now and then; costs one call per month of play at most. */
export async function condense(now: Ms = clock.now()): Promise<boolean> {
  const { chaptersTo, condensedAt } = agency.get();
  const { entries } = journal.get();
  const first = entries.find(({ at }) => at >= chaptersTo);
  if (busy || !first) return false;
  const from = Math.max(chaptersTo, first.at);
  const to = nextMonth(from);
  if (now - to < STAYS_FRESH || now - condensedAt < 6 * HOUR) return false;
  // What the player does not know stays out of the player's chronicle.
  const month = entries.filter((entry) => entry.at >= from && entry.at < to && isMine(entry));
  if (month.length < WORTH_IT) {
    agency.set((s) => void (s.chaptersTo = to));
    return false;
  }
  if (!brainAvailable('ambient')) return false;
  busy = true;
  try {
    const kept = [...month].sort((a, b) => b.weight - a.weight).slice(0, LONGEST);
    const lines = kept.sort((a, b) => a.at - b.at);
    const share = new Map<Id, number>();
    for (const entry of lines)
      if (!entry.public) for (const id of entry.who) share.set(id, (share.get(id) ?? 0) + entry.weight);
    const people = [...share]
      .sort(([, a], [, b]) => b - a)
      .slice(0, 8)
      .flatMap(([id]) => {
        const actor = getActor(id);
        return actor ? [{ id, name: actor.name }] : [];
      });
    const refs = people.map((_, i) => `p${i + 1}`);
    const chapter = await brain.json({
      task: 'agency.chapter',
      lane: 'ambient',
      system: SYSTEM,
      prompt: [
        `The player is ${playerName()}. Month: ${inHomeTime(from, { month: 'long', year: 'numeric' })}.`,
        people.length > 0 && `Parts for: ${people.map(({ name }, i) => `${refs[i]} = ${name}`).join(', ')}`,
        ...lines.map((entry) => {
          const who = people.flatMap(({ id }, i) => (entry.who.includes(id) ? [refs[i]] : []));
          return `${new Date(entry.at).getDate()}. [${entry.public ? 'PUBLIC' : 'private'}${who.length ? ` ${who.join(' ')}` : ''}] ${entry.text}`;
        })
      ]
        .filter(Boolean)
        .join('\n'),
      schema: z.object({
        whole: z.string(),
        open: z.string(),
        parts: z.array(
          z.object({ who: z.enum(['nobody', ...refs] as [string, ...string[]]), text: z.string() })
        )
      })
    });
    const anythingPublic = lines.some((entry) => entry.public);
    if (!chapter.whole.trim()) return false;
    closeChapter({
      from,
      to,
      text: chapter.whole.trim().slice(0, 1400),
      ...(anythingPublic && chapter.open.trim() && { open: chapter.open.trim().slice(0, 800) }),
      parts: chapter.parts.flatMap(({ who, text }) => {
        const person = people[refs.indexOf(who)];
        return person && text.trim() ? [{ actorId: person.id, text: text.trim().slice(0, 400) }] : [];
      })
    });
    agency.set((s) => {
      s.chaptersTo = to;
      s.condensedAt = now;
    });
    return true;
  } catch (error) {
    if (!(error instanceof BrainError)) throw error;
    return false;
  } finally {
    busy = false;
  }
}
