import { clock, DAY } from '@/kernel/clock';
import { createSlice } from '@/kernel/slice';
import { getPlayer } from '../player';
import type { Id, Ms } from '@/contracts/common';
import type { Fight, GripId, Hold, Sheet } from './types';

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
    read: {} as Record<string, string>,
    /** What lies half written on the desk of the head of a company, so that a reload does not take it away. */
    sheets: {} as Record<Id, Sheet | undefined>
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
          ...(one.cases && { cases: one.cases.slice(-8) }),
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

/** What people write for a country, beside its name. */
const SHORT: Record<string, string[]> = {
  'united states': ['us', 'usa', 'u.s.', 'u.s.a.', 'america', 'united states of america', 'the states'],
  'united kingdom': ['uk', 'u.k.', 'gb', 'great britain', 'britain', 'england'],
  'united arab emirates': ['uae', 'u.a.e.', 'emirates'],
  'south korea': ['korea', 'republic of korea'],
  czechia: ['czech republic'],
  netherlands: ['the netherlands', 'holland'],
  turkey: ['türkiye', 'turkiye'],
  russia: ['russian federation'],
  'ivory coast': ["côte d'ivoire", "cote d'ivoire"]
};
const EU =
  'austria belgium bulgaria croatia cyprus czechia denmark estonia finland france germany greece hungary ireland italy latvia lithuania luxembourg malta netherlands poland portugal romania slovakia slovenia spain sweden'.split(
    ' '
  );
const NEAR: Record<string, string[]> = {
  eu: EU,
  'european union': EU,
  'the eu': EU,
  eea: [...EU, 'norway', 'iceland', 'liechtenstein'],
  europe: [
    ...EU,
    'united kingdom',
    'switzerland',
    'norway',
    'iceland',
    'liechtenstein',
    'ukraine',
    'serbia',
    'albania'
  ]
};
const country = (name: string): string => {
  const plain = name.trim().toLowerCase();
  return Object.keys(SHORT).find((full) => SHORT[full].includes(plain)) ?? plain.replace(/^the /, '');
};

/** Whether somebody who lives in `home` is meant by one of these names of countries. */
export const isMeant = (countries: string[], home: string): boolean => {
  const lives = country(home);
  return countries.some((one) => {
    const area = NEAR[one.trim().toLowerCase()];
    return area ? area.includes(lives) : country(one) === lives;
  });
};

/** Some things are held up in a few countries only: then it depends on where the player lives. */
const here = ({ countries }: Hold): boolean => {
  const home = getPlayer()?.home.country;
  return !countries?.length || !home || isMeant(countries, home);
};

const find = (holds: Hold[], grip: GripId, key: string | string[], now: Ms): Hold | undefined => {
  if (!holds.length) return undefined;
  const asked = [key].flat().filter(Boolean).map(bare);
  return holds.find(
    (hold) =>
      hold.grip === grip &&
      isOn(hold, now) &&
      here(hold) &&
      hold.keys.some((own) => asked.some((one) => fits(bare(own), one)))
  );
};

/**
 * The one question everybody asks before they show or do something: does anybody hold this up right now? `key` is what
 * the place knows about it: the service somebody signs in to, the id of an app, a host, a handle, or several of them.
 */
export const heldUp = (grip: GripId, key: string | string[], now: Ms = clock.now()): Hold | undefined =>
  find(levers.get().holds, grip, key, now);

export const useHeld = (grip: GripId, key: string | string[]): Hold | undefined =>
  levers.use((s) => ({ hold: find(s.holds, grip, key, clock.now()) })).hold;

/** Everything somebody may see at one address, whoever holds it. */
export const holdsAt = (key: string, now: Ms = clock.now()): Hold[] => {
  const asked = bare(key);
  return levers
    .get()
    .holds.filter((hold) => isOn(hold, now) && here(hold) && hold.keys.some((own) => fits(bare(own), asked)));
};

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
