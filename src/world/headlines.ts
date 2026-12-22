import { bus } from '@/kernel/bus';
import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { createSlice } from '@/kernel/slice';
import type { Id, MediaItem, Ms } from '@/contracts/common';

/**
 * Newsworthy things that happened in THIS world. Publishing one is how modules make the rest of the world notice:
 * X argues about it, reporters write it up, investors email, candidates apply, donors hesitate.
 */
export interface Headline {
  id: Id;
  at: Ms;
  /** One factual sentence, newspaper style. */
  title: string;
  /** Two to five sentences of verifiable facts: numbers, names, prices, links. No spin. */
  facts: string;
  kind:
    | 'model_release'
    | 'product_launch'
    | 'funding'
    | 'outage'
    | 'incident'
    | 'hire'
    | 'layoff'
    | 'incorporation'
    | 'bankruptcy'
    | 'milestone'
    | 'legal'
    | 'disaster'
    | 'crowdfunding'
    | 'controversy'
    | 'research'
    | 'other';
  /** Who it is about. */
  about: 'player' | 'rival' | 'world';
  actorId?: Id;
  /** 0 trivia .. 1 everyone talks about it. Be honest: a first LoRA by an unknown is 0.02. */
  importance: number;
  url?: string;
  media?: MediaItem[];
  tags: string[];
  /** The event before it without which this would not have happened. */
  because?: Id;
}

declare module '@/kernel/bus' {
  interface WorldEvents {
    headline: Headline;
  }
}

export const headlines = createSlice('headlines', () => ({ items: [] as Headline[] }), {
  compact: (s) => ({ items: s.items.slice(0, 400) })
});

/** What moves the one who is acting right now: whatever they make public in that moment goes back to it. */
let moved: { by: Id; because: Id } | undefined;
export async function movedBy<T>(by: Id, because: Id | undefined, act: () => Promise<T>): Promise<T> {
  const before = moved;
  moved = because ? { by, because } : undefined;
  try {
    return await act();
  } finally {
    moved = before;
  }
}

export function publishHeadline(input: Omit<Headline, 'id' | 'at'> & { at?: Ms }): Headline {
  const because = input.because ?? (input.actorId && input.actorId === moved?.by ? moved.because : undefined);
  const headline: Headline = {
    ...input,
    id: newId('news'),
    at: input.at ?? clock.now(),
    ...(because && { because })
  };
  headlines.set((s) => void s.items.unshift(headline));
  bus.emit('headline', headline);
  return headline;
}
