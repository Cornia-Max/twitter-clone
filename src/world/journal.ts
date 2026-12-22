import { clock, DAY } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { createSlice } from '@/kernel/slice';
import type { Id, Ms } from '@/contracts/common';

/** One thing that happened, in one factual sentence. The memory of the world: nothing the player does is forgotten. */
export interface JournalEntry {
  id: Id;
  at: Ms;
  /** Third person, names and numbers included: 'Alex Rivera rented 2x H100 on Spheron for $6.08/hr.' */
  text: string;
  /** Actors who were part of it and therefore know. */
  who: Id[];
  /** Anyone could know: posts, news, public repos, court records. */
  public: boolean;
  /** 0 trivia .. 1 unforgettable. */
  weight: number;
}

/** What is left of a stretch of time once its entries are gone. */
export interface Chapter {
  from: Ms;
  to: Ms;
  text: string;
}

const RECENT = 2500;
const LASTING = 700;

export const journal = createSlice(
  'journal',
  () => ({ entries: [] as JournalEntry[], chapters: [] as Chapter[] }),
  {
    compact: (s) => {
      if (s.entries.length <= RECENT + LASTING) return s;
      const old = s.entries.slice(0, -RECENT);
      const kept = new Set(
        [...old]
          .sort((a, b) => b.weight - a.weight)
          .slice(0, LASTING)
          .map(({ id }) => id)
      );
      return { ...s, entries: [...old.filter(({ id }) => kept.has(id)), ...s.entries.slice(-RECENT)] };
    }
  }
);

export function record(entry: {
  text: string;
  who?: Id[];
  public?: boolean;
  weight?: number;
  at?: Ms;
}): void {
  const text = entry.text.trim().replace(/\s+/g, ' ');
  if (!text) return;
  journal.set((s) => {
    const at = entry.at ?? clock.now();
    const item: JournalEntry = {
      id: newId('j'),
      at,
      text: text.length > 400 ? `${text.slice(0, 397)}...` : text,
      who: entry.who ?? [],
      public: entry.public ?? false,
      weight: Math.min(1, Math.max(0, entry.weight ?? 0.1))
    };
    // Things found out after an absence carry the time they happened.
    let index = s.entries.length;
    while (index > 0 && s.entries[index - 1].at > at) index--;
    s.entries.splice(index, 0, item);
  });
}

const terms = (text: string): Set<string> => new Set(text.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []);

/**
 * What somebody can remember, as dated lines for a prompt, oldest first. With `actorId`: what they were part of plus what
 * is public. Without: only what is public. `everything` ignores secrecy (the player's own assistant, staff with access).
 */
export function recall(
  options: { actorId?: Id; about?: string; limit?: number; since?: Ms; everything?: boolean } = {}
): string[] {
  const { actorId, about = '', limit = 12, since = 0, everything = false } = options;
  const now = clock.now();
  const wanted = terms(about);
  return journal
    .get()
    .entries.filter(
      (e) => e.at >= since && (everything || e.public || (actorId !== undefined && e.who.includes(actorId)))
    )
    .map((entry) => {
      const involved = actorId !== undefined && entry.who.includes(actorId) ? 0.6 : 0;
      let hits = 0;
      if (wanted.size) for (const word of terms(entry.text)) if (wanted.has(word)) hits++;
      // Heavy things fade over months, trifles within days.
      const fade = 0.5 ** ((now - entry.at) / ((3 + 120 * entry.weight) * DAY));
      return { entry, score: (entry.weight + involved) * fade + Math.min(hits, 4) * 0.25 };
    })
    .filter(({ score }) => score > 0.02)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .sort((a, b) => a.entry.at - b.entry.at)
    .map(
      ({ entry }) =>
        `- ${new Date(entry.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: now - entry.at > 300 * DAY ? 'numeric' : undefined })}: ${entry.text}`
    );
}
