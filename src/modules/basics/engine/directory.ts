import { mirror } from '@/mirror';
import { pictureOf } from '@/world/pictures/face';
import { hash } from '@/kernel/rng';
import { areaCodes } from '@/world/area-codes';
import { actors, getActor, rememberActor } from '@/world/actors';
import { actorOfDomain, deskAtNumber, deskFor } from '@/world/desks';
import { activeEmployees } from '@/world/company';
import { employerOf } from '@/world/hands';
import { persona, personaId } from '@/world/personas';
import { seats } from '@/world/seats';
import { getPlayer } from '@/world/player';
import { calls } from './calls/state';
import { contactsState } from './contacts-state';
import { companyLine, isNumber, kindOfNumber, numberKey, prettyNumber, storedNumber } from './numbers';
import type { Actor } from '@/contracts/actors';
import type { Id } from '@/contracts/common';
import type { Desk } from '@/world/desks';

/** Who is behind a number, as far as the world knows; what the phone may show is `nameOf`. */
export interface Party {
  /** `actor:<id>`, `desk:<domain>`, `number:<digits>` or `emergency:<number>` */
  key: string;
  kind: 'person' | 'business' | 'stranger' | 'nobody' | 'emergency';
  actorId?: Id;
  desk?: Desk;
  number: string;
}

/** Digits → actor, rebuilt when somebody gets a number. */
let book: { from: Record<Id, Actor>; byNumber: Map<string, Id> } | undefined;
function phoneBook(): Map<string, Id> {
  const from = actors.get().byId;
  if (book?.from !== from) {
    const byNumber = new Map<string, Id>();
    for (const { id, handles } of Object.values(from))
      if (handles.phone) byNumber.set(numberKey(handles.phone), id);
    book = { from, byNumber };
  }
  return book.byNumber;
}

export const actorAt = (number: string): Actor | undefined => {
  const id = phoneBook().get(numberKey(number));
  return id ? getActor(id) : undefined;
};

export const isPerson = ({ kind }: Pick<Actor, 'kind'>): boolean =>
  kind === 'persona' || kind === 'public_figure';

/** Where they live decides the area code, as far as it is known: 'Austin, Texas'. */
function areasOf({ location = '' }: Actor): string[] {
  const [city = '', region = ''] = location.split(',').map((part) => part.trim());
  return areaCodes({ city, region, countryCode: 'US' });
}

/** Everybody has one number for life, from the range that can never ring anywhere, and nobody shares one. */
export function numberOf(actor: Actor): string {
  const given = getActor(actor.id)?.handles.phone ?? actor.handles.phone;
  // The number on their bills is the one they ring from.
  const domain = isPerson(actor) ? undefined : domainOf(actor);
  const printed = domain ? deskFor(domain)?.phone : undefined;
  if (printed && printed !== given)
    actors.set((s) => {
      const target = s.byId[actor.id];
      if (target) target.handles.phone = printed;
    });
  if (printed ?? given) return (printed ?? given)!;
  const taken = phoneBook();
  const areas = areasOf(actor);
  let number = '';
  for (let turn = 0; turn < 40 && (!number || taken.has(numberKey(number))); turn++) {
    const seed = hash(`phone:${actor.id}:${turn}`);
    const last = String((seed >>> 8) % 100).padStart(2, '0');
    number = isPerson(actor)
      ? `+1 (${areas[seed % areas.length]}) 555-01${last}`
      : `1-8${['00', 33, 44, 55, 66, 77, 88][seed % 7]}-555-01${last}`;
  }
  actors.set((s) => {
    const target = s.byId[actor.id];
    if (target) target.handles.phone = number;
  });
  return number;
}

/** Whoever the player knows can be called: hands out the numbers that are still missing. */
export function handOutNumbers(): void {
  for (const actor of Object.values(actors.get().byId))
    if (!actor.handles.phone && actor.simulatable && knows(actor)) numberOf(actor);
}

/** Not every number is given to somebody. Which ones are not is a fact of this world, the same every time. */
export const inService = (number: string): boolean =>
  !!actorAt(number) || !!companyLine(number) || hash(`line:${numberKey(number)}`) % 100 >= 45;

const domainOf = (actor: Actor): string | undefined =>
  actor.handles.email?.split('@').pop() ?? actor.website?.replace(/^https?:\/\/(www\.)?/, '').split('/')[0];

export function partyOfActor(actor: Actor): Party {
  const number = numberOf(actor);
  if (kindOfNumber(number) === 'emergency') return emergencyParty(number);
  if (isPerson(actor)) return { key: `actor:${actor.id}`, kind: 'person', actorId: actor.id, number };
  const domain = domainOf(actor);
  return {
    key: `actor:${actor.id}`,
    kind: 'business',
    actorId: actor.id,
    desk: domain ? deskFor(domain) : undefined,
    number
  };
}

/** A control room: `contracts/emergency.ts` speaks for it. */
export const emergencyParty = (number: string): Party => ({
  key: `emergency:${numberKey(number)}`,
  kind: 'emergency',
  number
});

export function partyAt(number: string): Party {
  if (kindOfNumber(number) === 'emergency') return emergencyParty(number);
  const line = companyLine(number);
  if (line) {
    const desk = deskFor(line.domain);
    return {
      key: `desk:${line.domain}`,
      kind: desk ? 'business' : 'nobody',
      desk,
      actorId: actorOfDomain(line.domain)?.id,
      number
    };
  }
  const desk = deskAtNumber(number);
  const domain = desk?.addresses[0]?.split('@').pop();
  if (desk && domain)
    return { key: `desk:${domain}`, kind: 'business', desk, actorId: actorOfDomain(domain)?.id, number };
  const actor = actorAt(number);
  if (actor) return partyOfActor(actor);
  // Whoever rang from another line than their own (a desk, a second phone) is reached there, too.
  const rang = calls
    .get()
    .log.find((e) => e.direction === 'in' && e.actorId && numberKey(e.number) === numberKey(number));
  const caller = rang?.actorId ? getActor(rang.actorId) : undefined;
  if (caller) return { ...partyOfActor(caller), number };
  return {
    key: `number:${numberKey(number)}`,
    kind: inService(number) ? 'stranger' : 'nobody',
    number
  };
}

/** The stranger who has this number: the same one for good. */
export function strangerAt(number: string): Actor {
  const known = actorAt(number);
  if (known) return known;
  const drawn = persona(`number:${numberKey(number)}`);
  return rememberActor({ ...drawn, handles: { ...drawn.handles, phone: storedNumber(number) } });
}

/* ------------------------------------------------- what the phone shows --------------------------------------------- */

export interface Shown {
  name: string;
  /** Known by name: a contact, or a company the phone recognises. */
  known: boolean;
  avatarUrl?: string;
  actorId?: Id;
  contactId?: Id;
  business: boolean;
  /** Words from there are Claude in the voice of a real organisation or public figure. */
  simulated: boolean;
}

/** How well somebody knows the new head of the company before the first word (hq/engine/opening.ts). */
const ON_PAYROLL = 6;
/** People the player really knows are in the phone's contacts by themselves (accounts, colleagues, friends). */
export const knows = (actor: Actor): boolean =>
  (actor.relation.familiarity >= 12 && !isStranger(actor)) ||
  activeEmployees().some(({ actorId }) => actorId === actor.id) ||
  // Colleagues at a company the player runs, once the two have dealt with each other.
  (actor.relation.familiarity > ON_PAYROLL && !!employerOf(actor.id)) ||
  // Whoever leads a house has the numbers of those who come to them there.
  Object.values(seats.get().byId).some(
    ({ status, calendar, decisions }) =>
      status === 'active' &&
      (calendar.some((c) => c.with === actor.id) || decisions.some(({ by }) => by === actor.id))
  );

/** Known by nothing but their number. Such people get into the contacts when the player saves them. */
const isStranger = ({ id, handles }: Actor): boolean =>
  !!handles.phone && id === personaId(`number:${numberKey(handles.phone)}`);

/** `said` is the name the sender gave itself (a service's sender name). */
/** A display shows the name people say, not the one in the register of companies. */
export const brandOf = (name: string): string =>
  name.replace(
    /(?:,?\s+(?:company|co\.?|limited|ltd\.?|inc\.?|incorporated|llc|l\.l\.c\.|plc|corp\.?|corporation|gmbh|ag|s\.a\.?|n\.v\.?))+$/i,
    ''
  ) || name;

export function shownAt(number: string, said?: string): Shown {
  const { own, removed } = contactsState.get();
  if (kindOfNumber(number) === 'emergency')
    return { name: `Emergency ${number.replace(/\D/g, '')}`, known: true, business: true, simulated: true };
  const key = numberKey(number);
  const entry = isNumber(number)
    ? Object.values(own).find((c) => c.phones.some(({ value }) => numberKey(value) === key))
    : undefined;
  const line = companyLine(number);
  const actor =
    (entry?.actorId && getActor(entry.actorId)) ||
    (isNumber(number) ? actorAt(number) : undefined) ||
    (line && actorOfDomain(line.domain)) ||
    undefined;
  const business = !!line || (!!actor && !isPerson(actor));
  const base = {
    actorId: actor?.id,
    business,
    simulated: !!actor?.real || !!line
  };
  if (entry)
    return {
      ...base,
      name: nameOfEntry(entry) || prettyNumber(number),
      known: true,
      avatarUrl: entry.photo ?? pictureOf({ actor }),
      contactId: entry.id
    };
  if (line)
    return {
      ...base,
      name: brandOf(line.name),
      known: true,
      avatarUrl: actor?.avatarUrl || mirror.faviconUrl(line.domain, 128)
    };
  if (actor && !removed.includes(actor.id) && (business || knows(actor)))
    return {
      ...base,
      name: business ? brandOf(actor.name) : actor.name,
      known: true,
      avatarUrl: pictureOf({ actor }),
      contactId: actor.id
    };
  // Senders can be words: 'JPS'.
  if (said && !isNumber(said))
    return { ...base, name: said, known: true, avatarUrl: pictureOf({ name: said, actor }) };
  if (!isNumber(number))
    return { ...base, name: number, known: true, avatarUrl: pictureOf({ name: number, actor }) };
  // They said a name, and nobody has checked it.
  const heard = contactsState.get().heard?.[key];
  return { ...base, name: heard ? `Maybe: ${heard}` : prettyNumber(number), known: false };
}

export const nameOfEntry = (c: { first: string; last: string; company?: string }): string =>
  `${c.first} ${c.last}`.trim() || c.company || '';

export const isOwnNumber = (number: string): boolean => {
  const mine = getPlayer()?.phone;
  return !!mine && numberKey(mine) === numberKey(number);
};
