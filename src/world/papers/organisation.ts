import { tryService } from '@/kernel/services';
import { getActor } from '@/world/actors';
import { companies } from '@/world/company';
import { holdings } from '@/world/holdings';
import { roleIn, roles, workAddressOf } from '@/world/inname';
import { usd } from '@/world/money';
import { officeKnown } from '@/world/offices';
import { playerName } from '@/world/player';
import { knownFacts } from '@/world/public-facts';
import { activeSeat } from '@/world/seats';
import { hash } from '@/kernel/rng';
import { longDay } from './dates';
import type { Id } from '@/contracts/common';
import type { Company } from '@/contracts/company';
import type { Role } from '@/world/inname';

/**
 * An organisation the player runs without having founded it, in the shape the papers know. Its papers belong to this game
 * alone: every number on them is one that cannot exist, and `printPaper` writes across them what they are.
 */

/** Whatever was not founded by the player here. When in doubt a paper is marked. */
export const isOrganisation = ({ id }: Pick<Company, 'id'>): boolean => !companies.get().items[id];

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
/** 'MW-GAME-KQTR-71': letters where every office has digits. */
export const gameNumber = (what: string, companyId: Id): string => {
  let n = hash(`${what}:${companyId}`);
  const letters = Array.from({ length: 4 }, () => {
    const letter = LETTERS[n % LETTERS.length];
    n = Math.floor(n / LETTERS.length);
    return letter;
  }).join('');
  return `MW-GAME-${letters}-${10 + (hash(`${companyId}:${what}`) % 90)}`;
};
/** No tax office has ever given out a number that begins with 00. */
export const gameTaxNumber = (companyId: Id): string =>
  `00-${String(hash(`tax:${companyId}`) % 10_000_000).padStart(7, '0')}`;

/** Never empty when anything is known: whoever asks for a paper asks where the company sits. */
export const officeOf = (companyId: Id): string => {
  const place = officeKnown(companyId)?.place;
  const town = place && [...new Set([place.city, place.region, place.country])].filter(Boolean).join(', ');
  const known = town || knownFacts(companyId)?.facts.offices[0] || getActor(companyId)?.location;
  if (known) return known;
  // A small company that was bought: its post goes to the one it belongs to.
  const parent = holdings.get().items[companyId]?.parent;
  const seat = parent && parent.companyId !== companyId ? officeOf(parent.companyId) : '';
  return seat && `c/o ${parent!.name}, ${seat}`;
};

/** The country it sits in, when that is known not to be America: suppliers there get another tax form. */
export function abroadIn(companyId: Id): string | undefined {
  const said = officeKnown(companyId)?.place.country || officeOf(companyId).split(',').pop()?.trim() || '';
  return countries().has(said.toLowerCase()) && !/^(united states|u\.?s\.?a?\.?)/i.test(said)
    ? said
    : undefined;
}
let named: Set<string> | undefined;
function countries(): Set<string> {
  if (named) return named;
  const names = new Intl.DisplayNames('en', { type: 'region', fallback: 'none' });
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  named = new Set(['uk', 'england', 'scotland', 'czech republic', 'turkey']);
  for (const a of letters)
    for (const b of letters) {
      const name = names.of(a + b);
      if (name) named.add(name.toLowerCase());
    }
  // Also a state of America, where it is meant without a country.
  named.delete('georgia');
  return named;
}

export function organisationOf(companyId: Id): Company | undefined {
  const role = roleIn(companyId);
  if (!role) return undefined;
  const actor = getActor(companyId);
  const inside = tryService('hq')?.inside(companyId);
  const facts = knownFacts(companyId)?.facts;
  return {
    id: companyId,
    name: role.name,
    legalName: role.name,
    type: 'C Corporation',
    state: '',
    status: 'active',
    sector: inside?.sector ?? facts?.sector ?? '',
    description: inside?.description ?? facts?.description ?? actor?.bio ?? '',
    logoUrl: inside?.logoUrl ?? actor?.avatarUrl,
    domain: role.domain,
    address: officeOf(companyId),
    filedAt: role.since,
    fileNumber: gameNumber('file', companyId),
    ein: gameTaxNumber(companyId),
    sharesAuthorized: 0,
    holders: []
  };
}
export const organisations = (): Company[] =>
  roles().flatMap(({ companyId }) => organisationOf(companyId) ?? []);

const NUMBER_NAMES: Record<string, string> = {
  customers: 'Customers',
  revenue: 'Revenue a month',
  costs: 'Costs a month',
  staff: 'Staff',
  growthPercent: 'Growth a month'
};

export interface PublicFigure {
  label: string;
  value: string;
  /** Who published it, with the address, or that it is worked out. */
  from: string;
}
/** What is publicly known, with who said it. Nothing worked out is passed off as published. */
export function figuresOf(companyId: Id): PublicFigure[] {
  const file = knownFacts(companyId);
  if (!file) return [];
  const { facts, sources } = file;
  const from = (kind: string, source: number | null, basis: string): string => {
    const page = source === null ? undefined : sources[source - 1];
    return kind === 'public' && page ? `Published: ${page.title}, ${page.url}` : `Estimate: ${basis}`;
  };
  return [
    ...facts.numbers
      .filter(({ of }) => of !== 'cash')
      .map(({ of, value, kind, source, basis }) => ({
        label: NUMBER_NAMES[of] ?? of,
        value:
          of === 'revenue' || of === 'costs'
            ? usd(value * 100, { compact: true })
            : of === 'growthPercent'
              ? `${value}%`
              : `${value.toLocaleString('en-US')}${of === 'customers' ? ` ${facts.unit}` : ''}`,
        from: from(kind, source, basis)
      })),
    ...facts.others.map(({ label, value, kind, source, basis }) => ({
      label,
      value,
      from: from(kind, source, basis)
    }))
  ];
}

/** Two digits: what stands on a paper does not change with every payment. */
export function cashText(companyId: Id): string | undefined {
  const cash = tryService('hq')?.cash(companyId);
  if (!cash || cash <= 0) return undefined;
  const step = 10 ** (Math.floor(Math.log10(cash)) - 1);
  return usd(Math.floor(cash / step) * step, { compact: true });
}

export interface Officer {
  name: string;
  title: string;
  /** Up to how much, in words. */
  signs: string;
}
export const limitText = ({ aloneCents, seated }: Role): string =>
  seated
    ? `alone up to ${usd(aloneCents, { compact: true })}, above that with the board`
    : 'alone, without a limit';

/** The player, and people who only exist in this world. */
export function officersOf(companyId: Id): Officer[] {
  const role = roleIn(companyId);
  if (!role) return [];
  const leads = (tryService('hq')?.staff(companyId) ?? [])
    .filter(({ lead }) => lead)
    .flatMap(({ actorId, title }) => {
      const actor = getActor(actorId);
      return actor && !actor.real
        ? [{ name: actor.name, title, signs: 'together with one other officer' }]
        : [];
    });
  return [{ name: playerName(), title: role.title, signs: limitText(role) }, ...leads.slice(0, 7)];
}
export const boardOf = (companyId: Id): { name: string; role: string }[] =>
  (activeSeat(companyId)?.board ?? []).flatMap(({ id, role }) => {
    const actor = getActor(id);
    return actor && !actor.real ? [{ name: actor.name, role }] : [];
  });

/** What may be told to somebody who asks the company. Nothing of the player's own life or firms. */
export function organisationFacts(company: Company): [string, string | undefined][] {
  const role = roleIn(company.id);
  if (!role) return [];
  const facts = knownFacts(company.id)?.facts;
  return [
    ['Company', company.name],
    ['Status', 'active, in good standing'],
    ['Founded', facts?.founded ?? undefined],
    ['File number', company.fileNumber],
    ['EIN (tax number)', company.ein],
    ['Head office', company.address],
    ['Offices', (tryService('hq')?.inside(company.id)?.offices ?? facts?.offices)?.join(', ')],
    [
      'May sign',
      officersOf(company.id)
        .slice(0, 4)
        .map(({ name, title, signs }) => `${name}, ${title}: ${signs}`)
        .join('; ')
    ],
    [
      'Board',
      boardOf(company.id)
        .map(({ name, role: what }) => `${name} (${what})`)
        .join('; ')
    ],
    ['Email', workAddressOf(role)],
    ['Website', company.domain && `https://${company.domain}`],
    ['What the company does', company.description],
    ['Products', facts?.products.map(({ name }) => name).join(', ')],
    ['Investors known to the public', facts?.investors.join(', ')],
    ['Money the company has', cashText(company.id)],
    ['Insurance', 'liability, cyber and directors, all in force'],
    ['Written by', `${playerName()}, ${role.title}, since ${longDay(role.since)}`]
  ];
}
