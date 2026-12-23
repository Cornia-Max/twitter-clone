import { rng } from '@/kernel/rng';
import { getActor } from '../actors';
import { currentCompany } from '../company';
import { fameOf, pullOf } from '../fame';
import { roles } from '../inname';
import { seats } from '../seats';
import { campOf } from './state';
import { mentions } from './words';
import type { Actor } from '@/contracts/actors';
import type { Id } from '@/contracts/common';
import type { Lane } from '@/brain';
import type { Fame } from '../fame';

/* The people one meets in more than one place: the regulars of X are the same who comment on LinkedIn or write a mail. */

let regulars: () => Actor[] = () => [];
/** Set by the module that knows the crowd of this world. */
export const setRegulars = (all: typeof regulars): void => void (regulars = all);

/** Everybody the player could have come across, with what they remember of the player. */
export const everybody = (): Actor[] =>
  regulars()
    .map((one) => getActor(one.id) ?? one)
    .filter(({ simulatable, real, relation }) => simulatable && !real && !relation.blockedPlayer);

const signsWithName = ({ name, occupation }: Actor): boolean =>
  !!occupation && /^\p{Lu}[\p{L}'’-]+(?: \p{L}[\p{L}.'’-]*)* \p{Lu}[\p{L}.'’-]*$/u.test(name);

/**
 * Who comes across what a well-known name does, those who did something about it lately first. `named`: only people who
 * would be there under their own name, as on LinkedIn.
 */
export function followersOf(
  fame: Fame,
  options: { count: number; seed: string; named?: boolean; not?: Set<Id> }
): Actor[] {
  const { count, seed, named, not = new Set<Id>() } = options;
  const r = rng(`followers:${fame.id}:${seed}`);
  const bonds = campOf(fame.id)?.people ?? {};
  return everybody()
    .filter((one) => !not.has(one.id) && (!named || signsWithName(one)))
    .map((one) => ({
      one,
      score:
        pullOf(one, fame) +
        (bonds[one.id] ? 1.5 : 0) +
        one.traits.techSavvy +
        one.traits.activity +
        r.next() * 3
    }))
    .toSorted((a, b) => b.score - a.score)
    .slice(0, count)
    .map(({ one }) => one);
}

/** The company the player is met as when they speak in their own name, unless they have a firm of their own. */
export function ledBy(text = ''): Id | undefined {
  const led = Object.values(seats.get().byId)
    .filter(({ status }) => status === 'active')
    .toSorted((a, b) => b.since - a.since);
  return (led.find(({ name }) => mentions(text, name)) ?? (currentCompany() ? undefined : led[0]))?.companyId;
}

/** The well-known name something is said for, and the strangers who follow it. Nobody for a small company. */
export async function comeUnder(
  nameId: Id | undefined,
  options: { count: number; seed: string; named?: boolean; not?: Set<Id>; lane?: Lane }
): Promise<{ fame: Fame; people: Actor[] } | undefined> {
  const fame = nameId ? await fameOf(getActor(nameId), options.lane) : undefined;
  return fame && { fame, people: followersOf(fame, options) };
}

/** Somebody who has paid the player's own company, and what they have been through with it. */
export interface Buyer {
  person: Actor;
  story: string;
}
let paid: () => Buyer[] = () => [];
/** Set by the module that takes the payments. */
export const setBuyers = (all: typeof paid): void => void (paid = all);
export const buyers = (): Buyer[] =>
  paid().map(({ person, story }) => ({ person: getActor(person.id) ?? person, story }));

let paidFrom: (address: string) => Buyer | undefined = () => undefined;
export const setBuyerAt = (find: typeof paidFrom): void => void (paidFrom = find);
/** Whoever has ever paid the player's own company from this address, happy with it or not. */
export const buyerAt = (address: string): Buyer | undefined => paidFrom(address);

export interface Name {
  id: Id;
  name: string;
  /** It exists only in this world. */
  own: boolean;
}

/** The names the player speaks for: the companies they lead or own, and their own firm. */
export function names(): Name[] {
  const firm = currentCompany();
  const list = roles().map(({ companyId, name, real }): Name => ({ id: companyId, name, own: !real }));
  return firm && firm.status !== 'dissolved' && !list.some(({ id }) => id === firm.id)
    ? [...list, { id: firm.id, name: firm.name, own: true }]
    : list;
}
