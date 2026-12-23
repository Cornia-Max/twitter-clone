import { DAY } from '@/kernel/clock';
import { createSlice } from '@/kernel/slice';
import type { Id, Ms } from '@/contracts/common';

/** Somebody heard something and will make up their mind about it. */
export interface Stir {
  actorId: Id;
  about: string[];
  /** When they come round to thinking about it. */
  noticeAt: Ms;
  /** The headline it was. */
  because?: Id;
  /** Their own wages or job hang on it: this goes before anything they only read about. */
  pressing?: boolean;
}

/** How one party stands with another, the player left out. Learned from what they did to each other. */
export interface Tie {
  a: Id;
  b: Id;
  /** -100 enemies .. 100 allies, as `a` sees it. */
  mood: number;
  why: string;
  at: Ms;
}

/** One side has asked, the other has not said yes. */
export interface Proposal {
  fromId: Id;
  toId: Id;
  text: string;
  at: Ms;
}

/** Something the player put where strangers can come across it. */
export interface PublicThing {
  id: string;
  text: string;
  at: Ms;
  /** vfs volume with its README. */
  volume?: string;
}

export const agency = createSlice(
  'agency',
  () => ({
    stirs: [] as Stir[],
    /** When each of them last had the chance to act. */
    lastTurn: {} as Record<Id, Ms>,
    /** Every turn of the last two days, to keep anyone from being everywhere. */
    turns: [] as { actorId: Id; at: Ms }[],
    ties: [] as Tie[],
    /** What each of them was in the middle of when the world last looked at them. */
    busy: {} as Record<Id, { text: string; at: Ms }>,
    proposals: [] as Proposal[],
    nextBeatAt: 0 as Ms,
    /** Moments of an absence that still have to be lived through, and up to when absences are settled. */
    missed: [] as Ms[],
    caughtUpTo: 0 as Ms,
    /** What one round of decisions costs, as a moving average. */
    beatUsd: 0,
    /** Real milliseconds and dollars per round, for the hourly rate. */
    bills: [] as { at: Ms; usd: number }[],
    /** Strangers come by like buses in a town: an expectation adds up and somebody is due when it passes the mark. */
    strangers: { due: 0, mark: 0, settledAt: 0 as Ms },
    /** Addresses of the player that anyone can find, and where. */
    published: { email: '', emailWhere: '', phone: '', phoneWhere: '', at: 0 as Ms },
    things: [] as PublicThing[],
    /** Small things that only count together, one line a day: sign-ups, sales, uploads. */
    tallies: {} as Record<string, { at: Ms; count: number; cents: number }>,
    /** Ids of what the player posted on X lately. */
    posts: [] as Id[],
    /** Everything before this has been condensed into chapters. */
    chaptersTo: 0 as Ms,
    condensedAt: 0 as Ms
  }),
  {
    compact: (s) => {
      const newest = s.turns.at(-1)?.at ?? 0;
      return {
        ...s,
        stirs: s.stirs.slice(-80),
        turns: s.turns.filter(({ at }) => newest - at < 2 * DAY),
        lastTurn: Object.fromEntries(
          Object.entries(s.lastTurn)
            .sort(([, a], [, b]) => b - a)
            .slice(0, 400)
        ),
        ties: s.ties.slice(-300),
        busy: Object.fromEntries(
          Object.entries(s.busy)
            .sort(([, a], [, b]) => b.at - a.at)
            .slice(0, 250)
        ),
        proposals: s.proposals.slice(-60),
        bills: s.bills.slice(-60),
        things: s.things.slice(-40),
        posts: s.posts.slice(-30)
      };
    }
  }
);

export type DeedStatus = 'waiting' | 'done' | 'failed' | 'dropped';

export interface LoggedDeed {
  id: Id;
  actorId: Id;
  powerId: string;
  amount?: number;
  text?: string;
  because: string;
  /** The headline that made them do it. */
  cause?: Id;
  at: Ms;
  status: DeedStatus;
  outcome?: string;
}

/** One round of decisions: who was asked, what they knew, what they did. For the bench, never for the player. */
export interface LoggedBeat {
  id: Id;
  at: Ms;
  why: string;
  usd: number;
  cast: {
    actorId: Id;
    name: string;
    heard: string[];
    knew: string[];
    could: string[];
    now?: string;
    remembers?: string;
  }[];
  deeds: LoggedDeed[];
}

export const agencyLog = createSlice('agencyLog', () => ({ beats: [] as LoggedBeat[] }), {
  compact: (s) => ({ beats: s.beats.slice(0, 60) })
});

export function logDeed(id: Id, patch: Partial<LoggedDeed>): void {
  agencyLog.set((s) => {
    for (const beat of s.beats) {
      const deed = beat.deeds.find((d) => d.id === id);
      if (deed) return void Object.assign(deed, patch);
    }
  });
}
