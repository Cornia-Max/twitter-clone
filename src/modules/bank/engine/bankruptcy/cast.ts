import { hash, rng } from '@/kernel/rng';
import { rememberActor } from '@/world/actors';
import { currentCompany } from '@/world/company';
import { getPlayer } from '@/world/player';
import { professional, surnameOf } from '../professional';
import type { Actor } from '@/contracts/actors';
import type { Ms } from '@/contracts/common';
import type { Attorney, Debtor } from './types';

/** Real bankruptcy courts, with the host of their public docket. The people in them are invented. */
export interface BankruptcyCourt {
  id: string;
  name: string;
  city: string;
  host: string;
  /** States and state codes it is in charge of here. */
  states: string[];
}
export const COURTS: BankruptcyCourt[] = [
  {
    id: 'deb',
    name: 'District of Delaware',
    city: 'Wilmington',
    host: 'ecf.deb.uscourts.gov',
    states: ['delaware', 'de']
  },
  {
    id: 'canb',
    name: 'Northern District of California',
    city: 'San Francisco',
    host: 'ecf.canb.uscourts.gov',
    states: ['california', 'ca']
  },
  {
    id: 'txsb',
    name: 'Southern District of Texas',
    city: 'Houston',
    host: 'ecf.txsb.uscourts.gov',
    states: ['texas', 'tx']
  },
  {
    id: 'flsb',
    name: 'Southern District of Florida',
    city: 'Miami',
    host: 'ecf.flsb.uscourts.gov',
    states: ['florida', 'fl']
  },
  {
    id: 'wawb',
    name: 'Western District of Washington',
    city: 'Seattle',
    host: 'ecf.wawb.uscourts.gov',
    states: ['washington', 'wa']
  },
  {
    id: 'mab',
    name: 'District of Massachusetts',
    city: 'Boston',
    host: 'ecf.mab.uscourts.gov',
    states: ['massachusetts', 'ma']
  },
  {
    id: 'nysb',
    name: 'Southern District of New York',
    city: 'New York',
    host: 'ecf.nysb.uscourts.gov',
    states: ['new york', 'ny']
  }
];

/** Where the company is registered or the person lives. People from abroad may file in New York. */
export function courtFor(debtor: Debtor): BankruptcyCourt {
  const place =
    (debtor === 'company' ? currentCompany()?.state : getPlayer()?.home.region)?.trim().toLowerCase() ?? '';
  return COURTS.find((c) => c.states.includes(place)) ?? COURTS.at(debtor === 'company' ? 0 : -1)!;
}

/** '26-11084': year and running number. Judges' names are invented. */
export function caseNumber(id: string, court: BankruptcyCourt, chapter: number, at: Ms): string {
  const year = new Date(at).getUTCFullYear() % 100;
  return `${year}-${court.id === 'deb' ? 10_000 + (hash(id) % 2_400) : (chapter === 11 ? 10_000 : 40_000) + (hash(id) % 9_000)}`;
}
export const judgeOf = (courtId: string, id: string): string =>
  professional(`bankruptcy-judge:${courtId}:${hash(id) % 5}`).name;

export function trusteeFor(id: string, court: BankruptcyCourt): Actor {
  const person = professional(`trustee:${court.id}:${hash(id) % 6}`);
  const last = person.name
    .split(' ')
    .at(-1)!
    .toLowerCase()
    .replace(/[^a-z]/g, '');
  return rememberActor({
    ...person,
    occupation: `bankruptcy trustee, ${court.name}`,
    headline:
      'Takes over the property of people and companies in chapter 7 and watches over chapter 11 cases.',
    voice: 'dry, exact, has heard every excuse; asks short questions and waits for the whole answer',
    interests: ['law', 'accounting'],
    handles: { ...person.handles, x: undefined, email: `trustee@${last}-trustee.com` }
  });
}

export function attorneysFor(court: BankruptcyCourt): Attorney[] {
  return [0, 1, 2].map((i) => {
    const seed = `bankruptcy-attorney:${court.id}:${i}`;
    const person = professional(seed);
    const last = surnameOf(person.name);
    const r = rng(seed);
    const firm =
      i === 0
        ? `Law Office of ${person.name}`
        : i === 1
          ? `${last} & Associates, P.C.`
          : `${last} Restructuring LLP`;
    const actor = rememberActor({
      ...person,
      occupation: `bankruptcy attorney at ${firm}`,
      headline: `Represents debtors before the bankruptcy court in ${court.city}.`,
      interests: ['law'],
      handles: {
        ...person.handles,
        x: undefined,
        email: `intake@${last.toLowerCase().replace(/[^a-z]/g, '')}-bankruptcy.com`
      }
    });
    return {
      id: `${court.id}:${i}`,
      actorId: actor.id,
      name: person.name,
      firm,
      city: court.city,
      feeCents:
        i === 0
          ? { 7: 165_000, 11: 1_500_000 }
          : i === 1
            ? { 7: 280_000, 11: 2_800_000 }
            : { 7: 650_000, 11: 7_500_000 },
      about: [
        `Works alone, ${r.int(9, 26)} years of consumer and small business cases. Files fast, answers in the evening.`,
        'Four lawyers. Small companies and their owners, often both at the same time.',
        'Twelve lawyers who do nothing but chapter 11. Writes plans that creditors sign.'
      ][i]
    };
  });
}
