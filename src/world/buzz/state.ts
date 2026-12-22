import { createSlice } from '@/kernel/slice';
import type { Id, Ms } from '@/contracts/common';

/** Something somebody did because of something else that had happened. */
export interface Link {
  id: Id;
  at: Ms;
  /** The headline they had heard. */
  cause: Id;
  who: Id;
  name: string;
  text: string;
}

/** What was said at one place about one thing that was published there. */
export interface Stir {
  /** Which app, and what in it. */
  app: string;
  ref: string;
  /** When the thing came out, and when people last looked at it. */
  since: Ms;
  at: Ms;
  rounds: number;
  /** People who have been here, so that nobody comes twice as a stranger. */
  seen: Id[];
  /** What it is worth to the world, by those who read it: 0..1. */
  size: number;
  headlineId?: Id;
}

export const buzz = createSlice(
  'buzz',
  () => ({
    /** Newest first. */
    stirs: [] as Stir[],
    links: [] as Link[],
    /** When rounds were asked for, by the real clock: that is what the budget is for. */
    asked: [] as Ms[]
  }),
  {
    compact: (s) => ({
      stirs: s.stirs.slice(0, 120).map((one) => ({ ...one, seen: one.seen.slice(-40) })),
      links: s.links.slice(0, 200),
      asked: s.asked.slice(-80)
    })
  }
);

export const stirOf = (app: string, ref: string): Stir | undefined =>
  buzz.get().stirs.find((one) => one.app === app && one.ref === ref);

export function editStir(app: string, ref: string, edit: (stir: Stir) => void): void {
  buzz.set((s) => {
    const one = s.stirs.find((stir) => stir.app === app && stir.ref === ref);
    if (one) edit(one);
  });
}
