import { clock, DAY } from '@/kernel/clock';
import { createSlice } from '@/kernel/slice';
import { getPlayer } from '../player';
import type { Id, Ms } from '@/contracts/common';
import type { Fight, GripId, Hold } from './types';

export const levers = createSlice(
  'levers',
  () => ({
    /** Newest first. */
    holds: [] as Hold[],
    fights: [] as Fight[],
    /** When somebody last began such a thing by themselves, and when the next look at it is due. */
    begunAt: 0 as Ms,
    lookAt: 0 as Ms,
    /** Sites whose pages have been held against the rules, with the version that was read. */
    read: {} as Record<string, string>
  }),
  {
    compact: (s) => {
      const open = new Set(s.holds.filter(({ endedAt }) => !endedAt).map(({ id }) => id));
      return {
        ...s,
        holds: s.holds.filter(({ id }, i) => i < 80 || open.has(id)),
        fights: s.fights.slice(0, 30).map((one) => ({
          ...one,
          steps: one.steps.slice(-30),
          ...(one.tickets && { tickets: one.tickets.slice(-20) })
        })),
        read: Object.fromEntries(Object.entries(s.read).slice(-40))
      };
    }
  }
);

/** In force at that moment. */
export const isOn = (hold: Hold, now: Ms = clock.now()): boolean =>
  !hold.endedAt && hold.from <= now && now < hold.until;
/** In force, or decided and still to come. */
export const isSet = (hold: Hold, now: Ms = clock.now()): boolean => !hold.endedAt && now < hold.until;

const bare = (key: string): string => key.toLowerCase().replace(/^www\./, '');
const fits = (own: string, asked: string): boolean =>
  own === asked || (own.includes('.') && asked.endsWith(`.${own}`));

/** Some things are held up in a few countries only: then it depends on where the player lives. */
const here = ({ countries }: Hold): boolean => {
  const home = getPlayer()?.home.country.toLowerCase();
  return (
    !countries?.length ||
    !home ||
    countries.some((one) => one.toLowerCase().includes(home) || home.includes(one.toLowerCase()))
  );
};

const find = (holds: Hold[], grip: GripId, key: string, now: Ms): Hold | undefined => {
  if (!holds.length || !key) return undefined;
  const asked = bare(key);
  return holds.find(
    (hold) =>
      hold.grip === grip && isOn(hold, now) && here(hold) && hold.keys.some((own) => fits(bare(own), asked))
  );
};

/**
 * The one question everybody asks before they show or do something: does anybody hold this up right now? `key` is what
 * the place knows about it: the service somebody signs in to, the id of an app, a host, a handle.
 */
export const heldUp = (grip: GripId, key: string, now: Ms = clock.now()): Hold | undefined =>
  find(levers.get().holds, grip, key, now);

export const useHeld = (grip: GripId, key: string): Hold | undefined =>
  levers.use((s) => ({ hold: find(s.holds, grip, key, clock.now()) })).hold;

export const holdById = (id: Id): Hold | undefined => levers.get().holds.find((one) => one.id === id);
export const fightById = (id: Id | undefined): Fight | undefined =>
  levers.get().fights.find((one) => one.id === id);

export function editHold(id: Id, edit: (hold: Hold) => void): Hold | undefined {
  levers.set((s) => {
    const one = s.holds.find((hold) => hold.id === id);
    if (one) edit(one);
  });
  return holdById(id);
}
export function editFight(id: Id | undefined, edit: (fight: Fight) => void): Fight | undefined {
  levers.set((s) => {
    const one = s.fights.find((fight) => fight.id === id);
    if (one) edit(one);
  });
  return fightById(id);
}

export const holdsBy = (id: Id, now: Ms = clock.now()): Hold[] =>
  levers.get().holds.filter((one) => one.by === id && isSet(one, now));
export const holdsOn = (id: Id, now: Ms = clock.now()): Hold[] =>
  levers.get().holds.filter((one) => one.on === id && isSet(one, now));
export const holdsIn = (fightId: Id, now: Ms = clock.now()): Hold[] =>
  levers.get().holds.filter((one) => one.fightId === fightId && isSet(one, now));
export const fightBetween = (x: Id, y: Id): Fight | undefined =>
  levers.get().fights.find(({ a, b, over }) => !over && ((a === x && b === y) || (a === y && b === x)));
export const otherSide = (fight: Fight, id: Id): Id => (fight.a === id ? fight.b : fight.a);

/** Everything about somebody that is going on or was lately. */
export const fightsOf = (id: Id, now: Ms = clock.now()): Fight[] =>
  levers
    .get()
    .fights.filter(({ a, b, over }) => (a === id || b === id) && (!over || now - over.at < 30 * DAY));
