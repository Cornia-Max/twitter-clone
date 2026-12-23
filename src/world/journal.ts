import { clock, DAY } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { createSlice } from '@/kernel/slice';
import { inHomeTime } from './brief';
import { getPlayer, playerName } from './player';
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
  /** The player was there or did it. Absent: judged by the text. What others do in secret is false. */
  mine?: boolean;
  /** Set by the recorder so the same event is never written down twice: 'agreement:agr_1:signed'. */
  key?: string;
}

/** What is left of a stretch of time once its entries are gone. */
export interface Chapter {
  from: Ms;
  to: Ms;
  /** As the player lived it. */
  text: string;
  /** What outsiders could have followed. */
  open?: string;
  /** What particular people had to do with it, and nobody else knows. */
  parts?: { actorId: Id; text: string }[];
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

/** The same sentence within this time is the same event, told by two modules. */
const SAME_EVENT: Ms = DAY;

/** Those who write for the prompts say "the player"; whoever reads the memory of the world finds a name. */
const named = (text: string): string => (getPlayer() ? text.replace(/\bthe player\b/gi, playerName()) : text);

/** Writes something down. Returns the id of the entry, also when it was known already; null for an empty text. */
export function record(entry: {
  text: string;
  who?: Id[];
  public?: boolean;
  weight?: number;
  at?: Ms;
  mine?: boolean;
  key?: string;
}): Id | null {
  const clean = named(entry.text).trim().replace(/\s+/g, ' ');
  if (!clean) return null;
  const text = clean.length > 400 ? `${clean.slice(0, 397)}...` : clean;
  const at = entry.at ?? clock.now();
  const weight = Math.min(1, Math.max(0, entry.weight ?? 0.1));
  const known = journal
    .get()
    .entries.findLast(
      (e) =>
        (entry.key !== undefined && e.key === entry.key) ||
        (e.text === text && Math.abs(e.at - at) < SAME_EVENT)
    );
  if (known) {
    const news =
      (entry.public && !known.public) ||
      weight > known.weight ||
      (entry.mine && !known.mine) ||
      entry.who?.some((id) => !known.who.includes(id));
    if (news)
      journal.set((s) => {
        const target = s.entries.find(({ id }) => id === known.id);
        if (!target) return;
        target.who = [...new Set([...target.who, ...(entry.who ?? [])])];
        target.public ||= entry.public ?? false;
        target.weight = Math.max(target.weight, weight);
        if (entry.mine) target.mine = true;
      });
    return known.id;
  }
  const item: JournalEntry = {
    id: newId('j'),
    at,
    text,
    who: [...new Set(entry.who ?? [])],
    public: entry.public ?? false,
    weight,
    ...(entry.mine !== undefined && { mine: entry.mine }),
    ...(entry.key && { key: entry.key })
  };
  journal.set((s) => {
    // Things found out after an absence carry the time they happened.
    let index = s.entries.length;
    while (index > 0 && s.entries[index - 1].at > at) index--;
    s.entries.splice(index, 0, item);
  });
  return item.id;
}

/** A secret got out: from now on anyone can know it. */
export function disclose(id: Id): JournalEntry | undefined {
  journal.set((s) => {
    const entry = s.entries.find((e) => e.id === id);
    if (entry) entry.public = true;
  });
  return journal.get().entries.find((e) => e.id === id);
}

/** What somebody was part of and outsiders do not know: the only things they can give away. Newest first. */
export const secretsOf = (actorId: Id, options: { minWeight?: number; since?: Ms } = {}): JournalEntry[] =>
  journal
    .get()
    .entries.filter(
      (e) =>
        !e.public &&
        e.who.includes(actorId) &&
        e.weight >= (options.minWeight ?? 0) &&
        e.at >= (options.since ?? 0)
    )
    .reverse();

const wordsOf = (text: string): Set<string> => new Set(text.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []);
const remembered = new WeakMap<object, Set<string>>();
const termsIn = (entry: { text: string }): Set<string> => {
  const known = remembered.get(entry);
  if (known) return known;
  const found = wordsOf(entry.text);
  remembered.set(entry, found);
  return found;
};

/** How much two sentences are about the same thing, 0..1 of the shorter one. */
export function overlap(a: string, b: string): number {
  const [x, y] = [wordsOf(a), wordsOf(b)];
  if (!x.size || !y.size) return 0;
  let shared = 0;
  for (const word of x) if (y.has(word)) shared++;
  return shared / Math.min(x.size, y.size);
}

/**
 * Whether something public has got to somebody who had no part in it, or the words in which it did. Set by ./buzz: not
 * everybody hears everything, and few read more than the first line.
 */
let gotAround: (actorId: Id, entry: JournalEntry, now: Ms) => boolean | string = () => true;
export const setGotAround = (ask: typeof gotAround): void => void (gotAround = ask);

/**
 * What somebody can remember, as dated lines for a prompt, oldest first. With `actorId`: what they were part of plus what
 * is public. Without: only what is public. `everything` ignores secrecy (the player's own assistant, staff with access).
 */
export function recall(
  options: {
    actorId?: Id;
    about?: string;
    limit?: number;
    since?: Ms;
    /** What was known at that moment, which may lie in the past after an absence. */
    at?: Ms;
    everything?: boolean;
  } = {}
): string[] {
  const { actorId, about = '', limit = 12, since = 0, at: now = clock.now(), everything = false } = options;
  const wanted = wordsOf(about);
  const score = (item: { text: string }, at: Ms, weight: number, involved: boolean): number => {
    let hits = 0;
    if (wanted.size) for (const word of termsIn(item)) if (wanted.has(word)) hits++;
    // Heavy things fade over months, trifles within days.
    const fade = 0.5 ** ((now - at) / ((3 + 120 * weight) * DAY));
    return (weight + (involved ? 0.6 : 0)) * fade + Math.min(hits, 4) * 0.25;
  };
  const { entries, chapters } = journal.get();
  const isNamed = (item: { text: string }, words: Set<string>): boolean => {
    let hits = 0;
    for (const word of termsIn(item)) if (words.has(word) && ++hits >= 2) return true;
    return false;
  };

  const recent = entries.flatMap((entry) => {
    const involved = actorId !== undefined && entry.who.includes(actorId);
    if (entry.at < since || entry.at > now || !(everything || entry.public || involved)) return [];
    // What the player says is a secret is in no record anybody could look into.
    if (everything && !entry.public && !involved && entry.key?.startsWith('story:')) return [];
    // What the conversation is about they have in front of them, or look up.
    const asked = everything || involved || actorId === undefined || isNamed(entry, wanted);
    const heard = asked || gotAround(actorId, entry, now);
    if (!heard) return [];
    const day = inHomeTime(entry.at, {
      month: 'short',
      day: 'numeric',
      year: now - entry.at > 300 * DAY ? 'numeric' : undefined
    });
    return [
      {
        at: entry.at,
        score: score(entry, entry.at, entry.weight, involved),
        line: `- ${day}: ${heard === true ? entry.text : heard}`
      }
    ];
  });
  const old = chapters.flatMap((chapter) => {
    if (chapter.to < since || chapter.from > now) return [];
    const part = chapter.parts?.find((p) => p.actorId === actorId);
    const text = everything ? chapter.text : [part?.text, chapter.open].filter(Boolean).join(' ');
    if (!text) return [];
    const month = inHomeTime((chapter.from + chapter.to) / 2, { month: 'long', year: 'numeric' });
    return [
      { at: chapter.from, score: score({ text }, chapter.to, 0.3, !!part), line: `- ${month}: ${text}` }
    ];
  });
  return [...old, ...recent]
    .filter((item) => item.score > 0.02)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .sort((a, b) => a.at - b.at)
    .map(({ line }) => line);
}

/**
 * Replaces the trifles of a stretch of time with a chapter. What was unforgettable stays word for word, and so do secrets
 * the player does not know, because the chapter must not tell them.
 */
export function closeChapter(chapter: Chapter, keepFrom = 0.45): void {
  const name = playerName();
  journal.set((s) => {
    s.chapters = [...s.chapters.filter(({ from }) => from !== chapter.from), chapter].sort(
      (a, b) => a.from - b.from
    );
    s.entries = s.entries.filter(
      (e) =>
        e.at < chapter.from ||
        e.at >= chapter.to ||
        e.weight >= keepFrom ||
        (e.weight >= 0.2 && !isMine(e, name))
    );
  });
}

/** What the player did, went through or could have read. Nobody's secrets. */
export const isMine = (entry: JournalEntry, name = playerName()): boolean =>
  entry.public || (entry.mine ?? entry.text.startsWith(name));

export interface JournalFilter {
  /** Words that have to appear. */
  about?: string;
  /** Only what this actor was part of. */
  actorId?: Id;
  since?: Ms;
  until?: Ms;
  minWeight?: number;
  /** Newest ones. Default 200. */
  limit?: number;
  /** Also what the player cannot know. For our own tools only. */
  everything?: boolean;
}

export function readJournal(
  filter: JournalFilter = {},
  state = journal.get()
): { entries: JournalEntry[]; chapters: Chapter[] } {
  const { about = '', actorId, since = 0, until = Infinity, minWeight = 0, limit = 200 } = filter;
  const wanted = about.toLowerCase().split(/\s+/).filter(Boolean);
  const name = playerName();
  const says = (text: string): boolean => {
    const lower = text.toLowerCase();
    return wanted.every((word) => lower.includes(word));
  };
  return {
    entries: state.entries
      .filter(
        (e) =>
          e.at >= since &&
          e.at < until &&
          e.weight >= minWeight &&
          (!actorId || e.who.includes(actorId)) &&
          (filter.everything || isMine(e, name)) &&
          says(e.text)
      )
      .slice(-limit)
      .reverse(),
    chapters: state.chapters
      .filter((c) => c.to > since && c.from < until && !actorId && says(c.text))
      .reverse()
  };
}

/** The player's own chronicle, newest first: `const { entries, chapters } = useJournal({ about: 'nvidia' })`. */
export function useJournal(filter: JournalFilter = {}): { entries: JournalEntry[]; chapters: Chapter[] } {
  return readJournal(
    filter,
    journal.use((s) => s)
  );
}
