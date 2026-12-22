import { createSlice } from '@/kernel/slice';
import type { Id, MediaItem, Ms } from '@/contracts/common';

export interface ThreadMeta {
  archived?: boolean;
  pinned?: boolean;
  muted?: boolean;
  /** Reported by the player. */
  spam?: boolean;
  /** The player said the warning is wrong. */
  trusted?: boolean;
  /** Answered STOP to an automatic sender: it is not allowed to write again. */
  stopped?: boolean;
  draft?: string;
}

export interface Pending {
  id: Id;
  thread: string;
  body: string;
  at: Ms;
  media?: MediaItem;
  /** `failed` without a connection, `scheduled` until `at`. */
  state: 'failed' | 'scheduled';
}

/** What the Messages app keeps on top of the texts themselves. */
export const threadsState = createSlice(
  'basics_threads',
  () => ({
    meta: {} as Record<string, ThreadMeta>,
    media: {} as Record<Id, MediaItem>,
    /** Emoji on a message, from the player and from the other side. */
    reactions: {} as Record<Id, { mine?: string; theirs?: string }>,
    /** When the other side saw it, for people. */
    seen: {} as Record<Id, Ms>,
    /** Nobody has that number. */
    undelivered: [] as Id[],
    starred: [] as Id[],
    pending: [] as Pending[],
    settings: { typing: true, spamProtection: true }
  }),
  {
    compact: (s) => {
      const trim = <T>(all: Record<Id, T>, max: number): Record<Id, T> => {
        const keys = Object.keys(all);
        return keys.length <= max ? all : Object.fromEntries(keys.slice(-max).map((k) => [k, all[k]]));
      };
      return {
        ...s,
        media: trim(s.media, 400),
        reactions: trim(s.reactions, 1500),
        seen: trim(s.seen, 1500),
        undelivered: s.undelivered.slice(-500)
      };
    }
  }
);
