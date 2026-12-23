import { clock, DAY } from '@/kernel/clock';
import { createSlice } from '@/kernel/slice';
import { belongsToPlayer } from '@/world/lookup';
import { getPlayer } from '@/world/player';
import { perUsd } from './money';
import { hallAt, PROVIDERS } from './providers';
import { tariffOf } from './tariffs';
import type { Bill, PowerOutage, Premises } from '@/contracts/bills';
import type { GeoPlace, Id, Ms } from '@/contracts/common';
import type { PaySource } from '@/contracts/money';
import type { Provider, Utility } from './providers';
import type { Line, Tariff } from './tariffs';

/** Where the player lives, as the companies there know it. */
export interface Dwelling {
  id: Id;
  place: GeoPlace;
  address: string;
  /** They moved in before the game began. */
  since: Ms;
  tenure: 'rent' | 'mortgage';
  landlordId?: Id;
}

/** A customer relationship: what is supplied, how it is paid, and what happens when it is not. */
export interface Account {
  id: Id;
  kind: Bill['kind'];
  issuer: string;
  issuerId?: Id;
  providerId?: string;
  number: string;
  meter?: string;
  /** The same company supplies gas too: one account, one bill. */
  also?: 'gas';
  currency: string;
  /** Rent, mortgage, premiums: a fixed amount in local money. */
  fixed?: { label: string; amount: number };
  /** Day of the month a period ends, 1 to 28. */
  day: number;
  openedAt: Ms;
  /** active; cut: nothing is supplied until everything overdue is paid; reconnecting: paid, the crew is on its way. */
  status: 'active' | 'cut' | 'reconnecting' | 'closed';
  since: Ms;
  backAt?: Ms;
  autopay?: PaySource;
  /** Added to the next bill. */
  fees: { label: string; amount: number }[];
  dwellingId: Id;
  premisesId?: Id;
  agreementId?: Id;
  /** Meter count when the account was opened. */
  meterStart: number;
  /** Last time the company asked about strange consumption. */
  askedAt?: Ms;
}

export interface LocalBill extends Bill {
  accountId: Id;
  currency: string;
  /** Local money per dollar on the day of the bill. */
  perUsd: number;
  lines: Line[];
  usage?: {
    quantity: number;
    unit: string;
    previous: number;
    current: number;
    peakShare: number;
    servers: number;
  };
  /** Consumption of this and earlier periods, oldest first. */
  history: { to: Ms; quantity: number }[];
  gas?: Pick<NonNullable<LocalBill['usage']>, 'quantity' | 'unit'> & { history: LocalBill['history'] };
  /** Total of the bill before, and how much of it had arrived when this one was printed. */
  before?: { total: number; paid: number };
  /** Nobody chases it until then: a dispute, or more time that was granted. */
  holdUntil?: Ms;
  dispute?: { reason: string; at: Ms; outcome?: string };
  /** Replaced by a payment arrangement or corrected. */
  replaced?: boolean;
  part?: { of: number; index: number };
  notified: string[];
}

export interface Policy {
  insurer: string;
  insurerId: Id;
  number: string;
  coverCents: number;
  deductibleCents: number;
  accountId: Id;
  since: Ms;
}

export interface Permit {
  id: Id;
  kind: 'power' | 'noise' | 'business';
  about: string;
  appliedAt: Ms;
  decideAt: Ms;
  status: 'pending' | 'granted' | 'refused';
  reason?: string;
}

export interface Complaint {
  id: Id;
  byId: Id;
  text: string;
  at: Ms;
}

export interface Petition {
  id: Id;
  byId: Id;
  demand: string;
  at: Ms;
  /** How many neighbours sign in the end. */
  reach: number;
  answeredAt?: Ms;
}

export const local = createSlice(
  'local',
  () => ({
    dwelling: null as Dwelling | null,
    /** When the last home was given up. Whoever moves in after that has no bills there from the time before. */
    movedAt: undefined as Ms | undefined,
    accounts: {} as Record<Id, Account>,
    bills: [] as LocalBill[],
    /** Companies found for places outside the table. */
    found: {} as Record<string, Provider>,
    /** Real daily mean temperatures seen at home. */
    weather: {} as Record<string, number>,
    outages: [] as PowerOutage[],
    /** Weather warnings that were thought about already. */
    warned: [] as string[],
    /** The noise of servers at home that the neighbours have already talked about. */
    heard: undefined as { watts: number; at: Ms } | undefined,
    /** Home servers this module switched off for lack of power. */
    dark: [] as Id[],
    premises: [] as Premises[],
    /** Contracts that move the player to another home once they begin. */
    moves: [] as {
      agreementId: Id;
      place: GeoPlace;
      address: string;
      landlordId: Id;
      rent: number;
      at: Ms;
    }[],
    policy: null as Policy | null,
    permits: [] as Permit[],
    complaints: [] as Complaint[],
    petitions: [] as Petition[],
    /** People of the town: who they are to the player. */
    town: { place: '', people: [] as { id: Id; role: string }[], at: 0 }
  }),
  {
    compact: (s) => ({
      ...s,
      bills: s.bills.slice(-160),
      outages: s.outages.slice(-20),
      warned: s.warned.slice(-40),
      complaints: s.complaints.slice(-30),
      petitions: s.petitions.slice(-10),
      weather: Object.fromEntries(Object.entries(s.weather).slice(-420))
    })
  }
);

// Where the player lives, with and without the number, never becomes part of a search.
belongsToPlayer('home', () =>
  [local.get().dwelling, ...local.get().moves].flatMap((home) => {
    const first = home?.address.split(',')[0].trim();
    return first ? [first, first.replace(/^\d+\w?\s+/, '')] : [];
  })
);

/** What the meter counted for servers at home, per day. `elsewhere`: what a circuit with a bill of its own counted, before everything at home went over one meter. */
export const meter = createSlice(
  'localMeter',
  () => ({
    at: 0,
    nodes: {} as Record<Id, number>,
    days: {} as Record<string, number>,
    elsewhere: {} as Record<string, number>
  }),
  {
    compact: (s) => ({
      ...s,
      days: Object.fromEntries(Object.entries(s.days).slice(-420)),
      elsewhere: Object.fromEntries(Object.entries(s.elsewhere).slice(-420))
    })
  }
);

export const accountById = (id: Id): Account | undefined => local.get().accounts[id];
export const billById = (id: Id): LocalBill | undefined => local.get().bills.find((bill) => bill.id === id);

export const providerById = (id: string | undefined): Provider | undefined =>
  id ? (PROVIDERS[id] ?? local.get().found[id] ?? (id === hall()?.id ? hall() : undefined)) : undefined;
export const hall = (): Provider | undefined => {
  const { dwelling } = local.get();
  return dwelling ? hallAt(dwelling.place) : undefined;
};
export const providerOf = (account: Pick<Account, 'providerId'>): Provider | undefined =>
  providerById(account.providerId);

export const UTILITY_KINDS: Utility[] = ['electricity', 'gas', 'water', 'internet', 'mobile'];
export const isUtility = (kind: Bill['kind']): kind is Utility => (UTILITY_KINDS as string[]).includes(kind);

/** Accounts of the present home, in the order bills are usually sorted. */
export const homeAccounts = (s = local.get()): Account[] =>
  Object.values(s.accounts).filter(
    (account) => account.dwellingId === s.dwelling?.id && !account.premisesId && account.status !== 'closed'
  );
export const homeAccount = (kind: Bill['kind']): Account | undefined =>
  homeAccounts().find((account) => account.kind === kind || account.also === kind);

export const accountsAt = (providerId: string, s = local.get()): Account[] =>
  Object.values(s.accounts)
    .filter((account) => account.providerId === providerId)
    .sort((a, b) => Number(a.status === 'closed') - Number(b.status === 'closed'));

export const billsOf = (accountId: Id, s = local.get()): LocalBill[] =>
  s.bills.filter((bill) => bill.accountId === accountId).sort((a, b) => b.issuedAt - a.issuedAt);

export const isDue = (bill: LocalBill): boolean => bill.status !== 'paid' && !bill.replaced;
export const owedOn = (accountId: Id, s = local.get()): LocalBill[] => billsOf(accountId, s).filter(isDue);

export const tariffFor = (account: Account, kind: Bill['kind'] = account.kind): Tariff | undefined => {
  const place = local.get().dwelling?.place ?? getPlayer()?.home;
  return account.providerId && isUtility(kind) && place
    ? tariffOf(account.providerId, kind, place.countryCode)
    : undefined;
};

export const portalUrl = ({ portal, entry }: Provider, path = ''): string =>
  `https://${portal}${path || entry}`;

/** Today's rate, or the one a bill was printed with. */
export const rateFor = (account: Account): number => perUsd(account.currency);

/* --------------------------------------------------------- dates -------------------------------------------------- */

/** Building one takes a hundred times as long as using it, and a skipped month asks for thousands of dates. */
let formatter: { timeZone: string; format: Intl.DateTimeFormat } | undefined;
const formatFor = (timeZone: string): Intl.DateTimeFormat => {
  if (formatter?.timeZone !== timeZone)
    formatter = {
      timeZone,
      format: new Intl.DateTimeFormat('en-US', {
        timeZone,
        hourCycle: 'h23',
        year: 'numeric',
        month: 'numeric',
        day: 'numeric',
        hour: 'numeric',
        minute: 'numeric',
        second: 'numeric'
      })
    };
  return formatter.format;
};
const offsetAt = (at: Ms, timeZone: string): Ms => {
  const parts = formatFor(timeZone).formatToParts(at);
  const n = (type: string): number => Number(parts.find((part) => part.type === type)?.value);
  return (
    Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'), n('minute'), n('second')) -
    Math.floor(at / 1000) * 1000
  );
};

const homeZone = (): string =>
  local.get().dwelling?.place.timezone ?? getPlayer()?.home.timezone ?? 'America/New_York';

/** An hour of a calendar day where the player lives. */
export function onDay(year: number, month: number, day: number, hour: number): Ms {
  const guess = Date.UTC(year, month, day, hour);
  return guess - offsetAt(guess - offsetAt(guess, homeZone()), homeZone());
}

export function dateAt(at: Ms): { year: number; month: number; day: number; hour: number; weekday: number } {
  const date = new Date(at + offsetAt(at, homeZone()));
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth(),
    day: date.getUTCDate(),
    hour: date.getUTCHours(),
    weekday: date.getUTCDay()
  };
}

/** Meters are read and bills printed in the morning. */
const PRINTED = 8;
/** The next end of a period after `at`. `months` steps from there. */
export function cycleEnd({ day }: Pick<Account, 'day'>, at: Ms, months = 0): Ms {
  const { year, month } = dateAt(at);
  const here = onDay(year, month, day, PRINTED);
  return onDay(year, month + (here > at ? 0 : 1) + months, day, PRINTED);
}

/** The same hour some days later, moved out of the night. */
export function inOfficeHours(at: Ms): Ms {
  const { year, month, day, hour, weekday } = dateAt(at);
  if (hour >= 9 && hour < 17 && weekday % 6 !== 0) return at;
  const next = hour < 9 ? day : day + 1;
  const start = onDay(year, month, next, 9) + (at % (3 * 3_600_000));
  const { weekday: lands } = dateAt(start);
  return lands === 6 ? start + 2 * DAY : lands === 0 ? start + DAY : start;
}

/** A time people here would meet at: the full hour, and never in the night. */
export function inWakingHours(at: Ms): Ms {
  const { year, month, day, hour } = dateAt(at);
  return hour < 8 ? onDay(year, month, day, 10) : onDay(year, month, day, Math.min(hour, 20));
}

export const now = (): Ms => clock.now();
