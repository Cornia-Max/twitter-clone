import { clock, DAY } from '@/kernel/clock';
import { hash, rng } from '@/kernel/rng';
import { createSlice } from '@/kernel/slice';
import { getPlayer } from '@/world/player';
import { destination, metresBetween } from './geo';
import type { GeoPlace, Id, Ms } from '@/contracts/common';
import type { Place } from '@/contracts/outside';
import type { Appointment, Ban, Encounter, Scene, ScenePerson, Trip } from './types';
import type { Look } from '../stage/types';
import type { Spot } from './geo';

/** What is left of a visit to a place, so that people there can recognise the player. */
export interface PastScene {
  id: Id;
  at: Ms;
  placeId: Id;
  placeName: string;
  summary: string;
  actorIds: Id[];
  /** Who was there: whoever comes back meets the same people. */
  cast?: Pick<ScenePerson, 'name' | 'role' | 'look' | 'known' | 'actorId'>[];
}

export const outside = createSlice(
  'outside',
  () => ({
    home: null as (Place & { final?: boolean }) | null,
    /** Where they are, or where they left from. */
    place: null as Place | null,
    since: 0 as Ms,
    /** Behind a door (home, a café) or out in the open. */
    indoors: true,
    /** Where exactly they stand out in the open, and which way they look. */
    spot: null as (Spot & { heading: number }) | null,
    /** Since when they have been out in the open. */
    outSince: 0 as Ms,
    trip: null as Trip | null,
    visits: {} as Record<Id, Appointment>,
    /** Place id -> thrown out for good, or for a while. */
    bans: {} as Record<Id, Ban>,
    scene: null as Scene | null,
    encounter: null as Encounter | null,
    /** Where somebody takes the player as soon as the scene is over. */
    takenTo: null as { place: Place; by: string } | null,
    askedAt: 0 as Ms,
    past: [] as PastScene[],
    recent: [] as Place[]
  }),
  {
    compact: (s) => {
      const visits = Object.values(s.visits);
      const over = visits
        .filter(({ status }) => status !== 'open' && status !== 'here')
        .sort((a, b) => (b.endedAt ?? 0) - (a.endedAt ?? 0));
      const drop = new Set(over.slice(80).map(({ id }) => id));
      return {
        ...s,
        visits: Object.fromEntries(
          visits.filter(({ id }) => !drop.has(id)).map((visit) => [visit.id, visit])
        ),
        past: s.past.slice(0, 120),
        recent: s.recent.slice(0, 20)
      };
    }
  }
);

/**
 * An invented address for the player, always the same one: some way from the middle of their city, never their real
 * home. Until a street there has been looked up (see ./home.ts) this is only the spot.
 */
export function homePlace(): Place {
  const me = getPlayer();
  const { home } = outside.get();
  if (home && (!me || sameTown(home, me.home))) return home;
  const town = me?.home ?? {
    lat: 0,
    lon: 0,
    city: '',
    region: '',
    country: '',
    countryCode: '',
    timezone: 'UTC'
  };
  const { bearing, metres } = homeDirection(0);
  return {
    ...town,
    ...destination(town, bearing, metres),
    id: 'home',
    name: 'Home',
    kind: 'home',
    category: 'Home'
  };
}

export const sameTown = (
  a: { city: string; countryCode: string },
  b: { city: string; countryCode: string }
) => a.city === b.city && a.countryCode === b.countryCode;

/** Close enough to be back for dinner: a suburb is no other town. */
export const sameArea = (a: GeoPlace, b: GeoPlace): boolean => sameTown(a, b) || metresBetween(a, b) < 40_000;

/** The n-th try to find a street 0.6 to 2 km from the centre. */
export function homeDirection(attempt: number): { bearing: number; metres: number; number: number } {
  const me = getPlayer();
  const r = rng(
    hash(`home:${me?.createdAt ?? 0}:${me?.firstName ?? ''}:${me?.home.city ?? ''}`) + attempt * 977
  );
  return { bearing: r.float(0, 360), metres: r.float(650, 1900), number: r.int(101, 2899) };
}

/** Where the body is: a named place, or the spot in the street the player walked to. */
export const currentPlace = (): Place => outside.get().place ?? homePlace();

export const currentSpot = (): Spot & { heading: number } => {
  const { spot } = outside.get();
  const place = currentPlace();
  return spot ?? { lat: place.lat, lon: place.lon, heading: 0 };
};

export function banOf(placeId: Id, now: Ms = clock.now()): Ban | null {
  const ban = outside.get().bans[placeId];
  return ban && (ban.until === undefined || ban.until > now) ? ban : null;
}

export const rememberPlace = (place: Place): void => {
  if (place.id === 'home' || place.kind === 'street') return;
  outside.set((s) => {
    s.recent = [place, ...s.recent.filter(({ id }) => id !== place.id)].slice(0, 20);
  });
};

export const pastAt = (placeId: Id, now: Ms = clock.now()): PastScene[] =>
  outside.get().past.filter((scene) => scene.placeId === placeId && now - scene.at < 365 * DAY);

/** How the player shows up, and how they like to use the app. */
export const looks = createSlice('outsideLooks', () => ({
  presents: 'neutral' as Look['presents'],
  outfit: 'casual' as 'casual' | 'smart' | 'suit',
  /** Until they choose, the figure is drawn from their own seed. */
  skin: null as number | null,
  hair: null as string | null,
  /** Words instead of pictures. */
  textOnly: false
}));
