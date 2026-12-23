import { clock, DAY } from '@/kernel/clock';
import { clamp } from '@/kernel/rng';
import { createSlice } from '@/kernel/slice';
import type { Id, Ms } from '@/contracts/common';

/*
 * Who believes in which name, and what has come between them. Most people only have a stance that never needs to be
 * written down (src/world/fame.ts); here stand those who did something about it, and why they feel as they do.
 */

/**
 * hurt: still there, but it hurt. left: gave it up. back: came back after that. closer: was against it, is less so now.
 * same: did something about it and stands to it as before.
 */
export type Heart = 'fan' | 'hurt' | 'left' | 'back' | 'closer' | 'same';

export interface Bond {
  heart: Heart;
  /** Since when they feel like that. */
  since: Ms;
  /** What it comes from, in one short sentence: what happened, or what they do with it. */
  why: string;
  /** The last things they did about it, newest first, and where. */
  did: {
    at: Ms;
    text: string;
    where: string;
    /** A post that waited for its drawing: only there one sees whether it came. */ post?: Id;
  }[];
  /** They wrote to the name and nobody has answered yet. */
  waits?: Ms;
}

export interface Camp {
  people: Record<Id, Bond>;
  /** What happened to the name, and how those who love it took it: -1 a stab in the back .. 1 the best day in years. */
  moods: { at: Ms; by: number; why: string }[];
  /** When its people were last asked what they do. */
  askedAt?: Ms;
}

export const fans = createSlice(
  'fans',
  () => ({
    camps: {} as Record<Id, Camp>,
    /** When people were asked, by the real clock: that is what the budget is for. */
    asked: [] as Ms[]
  }),
  {
    compact: ({ camps, asked }) => ({
      asked: asked.slice(-60),
      camps: Object.fromEntries(
        Object.entries(camps).map(([id, camp]) => [
          id,
          {
            ...camp,
            moods: camp.moods.slice(-20),
            people: Object.fromEntries(
              Object.entries(camp.people)
                .toSorted(([, a], [, b]) => lastOf(b) - lastOf(a))
                .slice(0, 60)
                .map(([who, bond]) => [who, { ...bond, did: bond.did.slice(0, 5) }])
            )
          }
        ])
      )
    })
  }
);

const lastOf = ({ since, did }: Bond): Ms => Math.max(since, did[0]?.at ?? 0);

export const campOf = (nameId: Id): Camp | undefined => fans.get().camps[nameId];
export const bondOf = (nameId: Id, actorId: Id): Bond | undefined => campOf(nameId)?.people[actorId];

export function editCamp(nameId: Id, recipe: (camp: Camp) => void): void {
  fans.set((s) => recipe((s.camps[nameId] ??= { people: {}, moods: [] })));
}

/** An earlier version wrote down whoever did nothing, with the reason why they did nothing. */
export function forgetTheIdle(): void {
  const idle = ({ heart, did, waits }: Bond): boolean => !did.length && !waits && heart === 'fan';
  if (Object.values(fans.get().camps).some(({ people }) => Object.values(people).some(idle)))
    fans.set((s) => {
      for (const { people } of Object.values(s.camps))
        for (const [id, bond] of Object.entries(people)) if (idle(bond)) delete people[id];
    });
}

/** Anger and joy are gone after a few weeks; what somebody did because of it stays with them (`Bond`). */
const HALF: Ms = 9 * DAY;

/** How people feel about a name lately, -1 to 1. */
export function moodOf(nameId: Id, now: Ms = clock.now()): number {
  const moods = campOf(nameId)?.moods ?? [];
  return clamp(
    moods.reduce((sum, { at, by }) => sum + (at <= now ? by * 0.5 ** ((now - at) / HALF) : 0), 0),
    -1,
    1
  );
}
