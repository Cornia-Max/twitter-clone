import { oneLine } from '@/brain/quote';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { actors, getActor } from '@/world/actors';
import { recall } from '@/world/journal';
import { grantPowers, NOT_DONE } from '@/world/powers';
import { headOffice, officeKnown, offices, townName, townOf } from '@/world/offices';
import { findOrg, orgActor, orgOf } from '@/world/orgs';
import { playerName } from '@/world/player';
import { metresBetween } from '../geo';
import { dateTime, localIso, parseLocal } from '../localtime';
import { nearest, searchPlaces } from '../places';
import { homePlace, sameTown } from '../state';
import { arrange, visits } from '../visits';
import type { Actor } from '@/contracts/actors';
import type { GeoPlace, Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Place } from '@/contracts/outside';
import type { Power } from '@/world/powers';
import type { OfficeNow } from '@/world/offices';

/* The offices of organisations as doors one can walk through, and the people who ask one to come there. */

const buildings = new Map<string, Promise<Place | null>>();

/** The door of an organisation: its own address where that is known, else what the map calls by its name, else its town. */
export async function officePlace(companyId: Id): Promise<Place | null> {
  const office = await headOffice(companyId).catch(() => null);
  const name = getActor(companyId)?.name;
  if (!office || !name) return null;
  const key = `${companyId}:${office.place.city}:${office.since ?? 0}`;
  let found = buildings.get(key);
  if (!found) {
    found = findBuilding(companyId, name, office);
    buildings.set(key, found);
  }
  return found;
}

async function findBuilding(companyId: Id, name: string, office: OfficeNow): Promise<Place> {
  const town = office.place;
  const onMap = office.spot
    ? undefined
    : ((await searchPlaces(`${name}, ${townName(town)}`, town).catch(() => null)) ?? []).find(
        (place) =>
          metresBetween(place, town) < 40_000 && place.name.toLowerCase().includes(name.toLowerCase())
      );
  const near = office.spot || onMap ? undefined : await nearest('office', town).catch(() => undefined);
  const spot = office.spot ?? onMap ?? (near && metresBetween(near, town) < 40_000 ? near : town);
  return {
    ...town,
    lat: spot.lat,
    lon: spot.lon,
    id: `office:${companyId}`,
    name,
    kind: 'office',
    category: office.since ? 'Head office since its move' : 'Head office',
    ...((office.address ?? onMap?.address ?? near?.address) && {
      address: office.address ?? onMap?.address ?? near?.address
    })
  };
}

/** An organisation somebody names in a search field. */
export async function officeNamed(text: string): Promise<Place | null> {
  const wanted = text.trim();
  if (wanted.length < 3) return null;
  const org = findOrg(wanted);
  const known = org
    ? orgActor(org)
    : Object.values(actors.get().byId).find(
        ({ kind, name }) => kind === 'org' && name.toLowerCase() === wanted.toLowerCase()
      );
  return known ? officePlace(known.id) : null;
}

/** Who has a door in this town: whoever the player has dealt with, and whoever moved there. No request goes out for it. */
export function hostsIn(town: Pick<GeoPlace, 'city' | 'countryCode'>): Actor[] {
  return Object.values(actors.get().byId)
    .filter((actor) => {
      if (actor.kind !== 'org') return false;
      const office = officeKnown(actor.id);
      return !!office && sameTown(office.place, town);
    })
    .sort((a, b) => b.relation.familiarity - a.relation.familiarity)
    .slice(0, 6);
}

/** Whose door this is. */
function hostOfDoor(place: Place): Actor | undefined {
  if (place.id.startsWith('office:')) return getActor(place.id.slice('office:'.length));
  const seat = Object.values(offices.get().byId).find(
    ({ seat: one }) => one?.spot && metresBetween(one.spot, place) < 60
  );
  if (seat) return getActor(seat.actorId);
  return Object.values(actors.get().byId).find((actor) => {
    if (actor.kind !== 'org') return false;
    if (place.kind === 'office' && place.name.toLowerCase() === actor.name.toLowerCase()) return true;
    const spot = officeKnown(actor.id)?.spot;
    return !!spot && metresBetween(spot, place) < 60;
  });
}

/** Somebody comes in from the street where an organisation sits. Who they are and what is known of them decides the rest. */
export function atTheDesk(place: Place): string {
  const host = hostOfDoor(place);
  if (!host) return '';
  const org = orgOf(host);
  const known = recall({ actorId: host.id, about: `${playerName()} visits`, limit: 5 });
  const people = Object.values(actors.get().byId)
    .filter(
      (actor) =>
        actor.kind !== 'org' &&
        actor.relation.familiarity >= 4 &&
        (actor.occupation ?? actor.headline ?? '').toLowerCase().includes(host.name.toLowerCase())
    )
    .slice(0, 4);
  const { sentiment, familiarity, blockedPlayer } = host.relation;
  return [
    `This is the head office of ${host.name}${org ? ` (${org.sector})` : ''}, as it is in this world: a reception, a visitor list, badges, doors that only open for staff. ${playerName()} has come in from the street WITHOUT an appointment.`,
    'The reception asks who they are, whom they want to see and whether they are expected, and then really does what such a reception does: calls somebody, offers a card or a form, lets them wait, or sends them away. Nobody important comes down for a stranger. For somebody famous, for a customer or partner, or for somebody they have a quarrel with, it is different: then somebody may come after a while, curious, polite or cold.',
    familiarity > 3
      ? `${host.name} has dealt with ${playerName()} before; the mood there towards them is ${sentiment > 25 ? 'warm' : sentiment < -25 ? 'hostile' : 'neutral'}${blockedPlayer ? ', and they are on the list of people who are not let in' : ''}.`
      : `Nobody at ${host.name} has dealt with ${playerName()} before.`,
    known.length > 0 && `What is known there:\n${known.map((line) => `- ${oneLine(line)}`).join('\n')}`,
    people.length > 0 &&
      `Working there and known to the player from messages, they remember them: ${people.map(({ name, occupation, headline }) => `${name} (${occupation ?? headline})`).join('; ')}.`
  ]
    .filter(Boolean)
    .join('\n');
}

/* ------------------------------------------------------ invitations ------------------------------------------------ */

/** Where somebody would receive a guest: the office of their organisation, else one in the town they live in. */
async function theirPlace(actor: Actor): Promise<Place | null> {
  const org = actor.kind === 'org' ? actor : undefined;
  const employer = org ? undefined : orgOf(actor);
  const host = org ?? (employer && orgActor(employer));
  const office = host && (await officePlace(host.id));
  // A branch in another town is where somebody works who says they live there.
  if (office && (org || !actor.location || actor.location.includes(office.city))) return office;
  if (!actor.location) return office ?? null;
  const town = await townOf(actor.location);
  if (!town) return office ?? null;
  const near = await nearest('office', town).catch(() => undefined);
  return {
    ...town,
    ...(near &&
      metresBetween(near, town) < 60_000 && { lat: near.lat, lon: near.lon, address: near.address }),
    id: `host:${actor.id}`,
    name: `Office of ${actor.name}`,
    kind: 'office',
    category: 'Office'
  };
}

/** Surely in another town than the player, as far as one can tell without asking a map. */
const livesElsewhere = (actor: Actor): boolean => {
  const home = homePlace();
  const office = actor.kind === 'org' ? officeKnown(actor.id) : undefined;
  if (office) return !sameTown(office.place, home);
  return !!actor.location && !!home.city && !actor.location.toLowerCase().includes(home.city.toLowerCase());
};

function parse(text = ''): { when: string; about: string } | null {
  const [when = '', ...rest] = text.split('|').map((part) => part.trim());
  const about = rest.join(' ').trim();
  return /\d{4}-\d{1,2}-\d{1,2}[T ]\d{1,2}:\d{2}/.test(when) && about ? { when, about } : null;
}
const inTime = (at: Ms | null): string | null =>
  at === null
    ? 'the date has to be written as 2026-12-28T10:00'
    : at < clock.now() + 12 * HOUR
      ? 'nobody can travel there that fast'
      : at > clock.now() + 120 * DAY
        ? 'too far away'
        : null;

function hostPowers(actor: Actor): Power[] {
  if (actor.kind === 'service' || actor.relation.blockedPlayer) return [];
  if (!livesElsewhere(actor)) return [];
  if (visits().some(({ status, withIds }) => status === 'open' && withIds.includes(actor.id))) return [];
  const example = localIso(clock.now() + 4 * DAY, 'UTC').slice(0, 11);
  return [
    {
      id: 'invite_to_their_office',
      toPlayer: true,
      // Nobody writes to a stranger out of the blue to come over; asked for a meeting, they may say when.
      ...(actor.relation.familiarity < 4 && { when: 'talk' as const }),
      weight: 0.35,
      what: `invite ${playerName()} to come to them, to their own office${actor.location ? ` in ${actor.location}` : ''}, for something that is better done face to face: a signature, a handshake, a demonstration, a hard talk. Only when they really want that, or when it was proposed and suits them. The appointment is then fixed, and the player travels there. text: date and time on THEIR clock, then the topic, like "${example}10:00 | signing the supply contract".`,
      allow: ({ text }) => {
        const plan = parse(text);
        return plan
          ? (inTime(parseLocal(plan.when, homePlace().timezone)) ?? true)
          : 'date and topic have to be given as described';
      },
      run: async ({ text }) => {
        const plan = parse(text);
        const place = plan && (await theirPlace(actor));
        if (!plan || !place) return `${NOT_DONE}there is no office to invite them to`;
        const at = parseLocal(plan.when, place.timezone);
        const late = inTime(at);
        if (late || at === null) return `${NOT_DONE}${late}`;
        arrange({
          kind: 'meeting',
          title: `${actor.name}: ${plan.about}`.slice(0, 90),
          place,
          at,
          until: at + 2 * HOUR,
          withIds: [actor.id],
          note: `They expect you at ${place.address ?? place.name} in ${townName(place)}.`,
          situation: `${actor.name} invited ${playerName()} to their office in ${townName(place)}. Topic: ${plan.about}. The player has travelled here for it. They know each other from messages and remember what was written.`
        });
        return `${actor.name} invited ${playerName()} to ${place.name} in ${townName(place)} on ${dateTime(at, place.timezone)} (local time): ${plan.about}.`;
      }
    }
  ];
}

export const startHosts = (): Unsubscribe => grantPowers('journey', hostPowers);
