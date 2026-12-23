import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { rng } from '@/kernel/rng';
import { onTask, pendingTasks, schedule } from '@/kernel/scheduler';
import { provide, tryService } from '@/kernel/services';
import { mirror } from '@/mirror';
import { record } from '@/world/journal';
import { localName } from '@/world/local-names';
import { fullName } from '@/world/personas';
import { playerName } from '@/world/player';
import { ringPlayer } from '@/world/ringing';
import { cutKinds, editAccount, published } from './billing';
import { levy } from './civic';
import { dayKey, meanC, rentLevel, spaceLevel, usualC } from './home';
import { currencyOf, perUsd, refreshRates, signOf } from './money';
import * as notices from './notices';
import { businessBankAt, hallAt, PROVIDERS, suppliersAt } from './providers';
import { dateAt, homeAccount, local } from './state';
import { appetite, homePower, household, readServers } from './usage';
import type { Bill, LocalOffice, LocalityService, PowerOutage } from '@/contracts/bills';
import type { Provider } from './providers';
import type {} from '@/contracts/crime';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { HazardItem } from '@/contracts/mirror';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'local.outage': { cause: string; hours: number; line?: boolean; stolen?: boolean; homes?: number };
    'local.crew': { outageId: Id };
    'local.powerBack': { outageId: Id };
  }
}

export const outage = (): PowerOutage | undefined =>
  local.get().outages.findLast(({ endedAt, line }) => !endedAt && !line);
export const lineOutage = (): PowerOutage | undefined =>
  local.get().outages.findLast(({ endedAt, line }) => !endedAt && line);

const homeSites = () => (tryService('datacenter')?.sites() ?? []).filter(({ kind }) => kind === 'home');
/** Batteries and a generator carry a house through an outage, not through an unpaid bill with a sealed meter. */
const carriedBy = (site: { generatorHours: number; upsMinutes: number }): boolean =>
  !cutKinds().includes('electricity') &&
  (clock.now() - (outage()?.startedAt ?? 0)) / HOUR < site.generatorHours + site.upsMinutes / 60;
/** What the player bought against this day: whatever still works at home while the street is dark. */
function spare(): { house: boolean; servers: boolean; line: boolean } {
  const own = tryService('crime')?.spare() ?? { house: false, servers: false, line: false };
  const sites = homeSites();
  return {
    house: own.house || (Boolean(outage()) && sites.some(carriedBy)),
    servers: own.servers,
    line: own.line || sites.some(({ fibreCarriers }) => fibreCarriers > 1)
  };
}

export function cutOff(): Bill['kind'][] {
  const kinds = new Set(cutKinds());
  const own = spare();
  if (outage() && !own.house) kinds.add('electricity');
  if (lineOutage()) kinds.add('internet');
  if (own.line) kinds.delete('internet');
  // The router hangs on the same socket as everything else.
  if (kinds.has('electricity')) kinds.add('internet');
  if (tryService('crime')?.crowded()) kinds.add('mobile');
  return [...kinds];
}

/* ------------------------------------------------------ servers -------------------------------------------------- */

/** Without power the player's own machines at home are dark, and come back with it. */
export function followPower(): void {
  const center = tryService('datacenter');
  if (!center) return;
  const dead = Boolean(outage()) || cutKinds().includes('electricity');
  const own = spare();
  // Servers behind a dead line run on, and nobody reaches them.
  const cut = !own.line && (Boolean(lineOutage()) || cutKinds().includes('internet'));
  const { dark } = local.get();
  for (const site of center.sites().filter(({ kind }) => kind === 'home')) {
    const nodes = center.nodes(site.id);
    const carried = own.servers || (Boolean(outage()) && carriedBy(site));
    center.reach?.(site.id, cut ? 'Network unreachable: the internet line at home is dead' : null);
    if (dead && !carried) {
      const running = nodes.filter(
        ({ id, status }) => status !== 'stopped' && status !== 'terminated' && !dark.includes(id)
      );
      for (const { id } of running) center.power(id, 'off', 'No power at home');
      // Somebody pressed the button although nothing comes out of the wall.
      for (const { id, status } of nodes)
        if (dark.includes(id) && status !== 'stopped') center.power(id, 'off', 'No power at home');
      if (running.length) local.set((s) => void s.dark.push(...running.map(({ id }) => id)));
    } else if ((!dead || carried) && dark.length) {
      for (const { id, status } of nodes)
        if (dark.includes(id) && status === 'stopped') center.power(id, 'on');
      local.set((s) => void (s.dark = s.dark.filter((id) => !nodes.some((node) => node.id === id))));
    }
  }
}

/* ------------------------------------------------------ outages -------------------------------------------------- */

/** Unplanned interruptions a home sees in a year, storms not counted. */
const A_YEAR: Record<string, number> = {
  US: 1.1,
  CA: 1.3,
  GB: 0.5,
  JM: 9,
  TT: 5,
  BB: 4,
  NG: 160,
  KE: 30,
  GH: 40,
  ZA: 26,
  IN: 34,
  MX: 4,
  BR: 6,
  DE: 0.2,
  JP: 0.1,
  SG: 0.02
};
const CAUSES = [
  'a faulty transformer',
  'a tree on the line',
  'damaged underground cable',
  'a vehicle that hit a pole',
  'a failed switch at the substation'
];

onTask('local.outage', ({ cause, hours, line, stolen, homes }, { at }) => {
  const account = homeAccount(line ? 'internet' : 'electricity');
  if (!account || (line ? lineOutage() : outage())) return;
  const r = rng(`outage:${at}`);
  const entry: PowerOutage = {
    id: newId('outage'),
    startedAt: at,
    // Companies are wrong about this as often as not.
    expectedAt: Math.ceil((at + hours * r.float(0.6, 1.25) * HOUR) / (15 * MINUTE)) * 15 * MINUTE,
    cause,
    ...(line && { line }),
    ...(stolen && { stolen })
  };
  local.set((s) => void s.outages.push(entry));
  schedule('local.powerBack', { outageId: entry.id }, { at: at + hours * HOUR });
  if (account.status === 'active')
    (line ? notices.lineDown : notices.outage)(account, cause, entry.expectedAt, at + 9 * MINUTE, homes);
  // A cable cannot be switched back on: a crew has to pull a new one, and says so when it is there.
  if (stolen && hours > 3)
    schedule('local.crew', { outageId: entry.id }, { at: at + hours * r.float(0.45, 0.65) * HOUR });
  record({
    text: `The ${line ? 'internet and phone line' : 'power'} went out in ${playerName()}'s street: ${cause}.`,
    public: true,
    weight: 0.12,
    at,
    key: entry.id
  });
  bus.emit('local.supply', { at });
});

onTask('local.crew', ({ outageId }, { at }) => {
  const entry = local.get().outages.find(({ id }) => id === outageId);
  const account = homeAccount(entry?.line ? 'internet' : 'electricity');
  if (!entry || entry.endedAt || account?.status !== 'active') return;
  const back = pendingTasks('local.powerBack').find(({ payload }) => payload.outageId === outageId)?.at;
  // By now they know what is missing, and are closer to the truth.
  const expectedAt = Math.ceil(((back ?? entry.expectedAt) + 20 * MINUTE) / (15 * MINUTE)) * 15 * MINUTE;
  local.set((s) => {
    const mine = s.outages.find(({ id }) => id === outageId);
    if (mine) mine.expectedAt = expectedAt;
  });
  notices.crewThere(account, expectedAt, at);
});

onTask('local.powerBack', ({ outageId }, { at }) => {
  const entry = local.get().outages.find(({ id }) => id === outageId);
  if (!entry || entry.endedAt) return;
  local.set((s) => {
    const mine = s.outages.find(({ id }) => id === outageId);
    if (mine) mine.endedAt = at;
  });
  const account = homeAccount(entry.line ? 'internet' : 'electricity');
  if (account?.status === 'active') (entry.line ? notices.lineBack : notices.outageOver)(account, at);
  bus.emit('local.supply', { at });
});

/** Rolls the ordinary trouble of a day in advance, so an absence sees as much of it as a day at the screen. */
function planDay(day: Ms): void {
  const { dwelling, warned } = local.get();
  const key = `day:${dayKey(day)}`;
  if (!dwelling || warned.includes(key)) return;
  local.set((s) => void s.warned.push(key));
  const r = rng(`${dwelling.id}:${key}`);
  if (!r.chance(Math.min(0.9, (A_YEAR[dwelling.place.countryCode.toUpperCase()] ?? 3) / 365))) return;
  schedule(
    'local.outage',
    { cause: r.pick(CAUSES), hours: Math.min(14, r.pareto(0.6, 1.3)) },
    { at: day + r.float(0, 24) * HOUR }
  );
}

const STRENGTH: Record<HazardItem['severity'], number> = {
  minor: 0.02,
  moderate: 0.08,
  severe: 0.32,
  extreme: 0.7
};
const CUTS_POWER =
  /wind|storm|hurricane|tornado|cyclone|ice|blizzard|snow|flood|thunder|fire|quake|earthquake/i;

/** Real weather warnings for the place where the player lives, thought about once each. */
async function watchSky(at: Ms): Promise<void> {
  const { dwelling } = local.get();
  const account = homeAccount('electricity');
  if (!dwelling) return;
  const { lat, lon } = dwelling.place;
  const [sky, hazards] = await Promise.all([mirror.weather(lat, lon), mirror.hazards(lat, lon)]);
  if (sky?.daily.length)
    local.set((s) => {
      for (const { at: day, minC, maxC } of sky.daily)
        if (day <= at + DAY / 2) s.weather[dayKey(day + 12 * HOUR)] = Math.round((minC + maxC) * 5) / 10;
    });
  for (const hazard of hazards) {
    const near =
      hazard.lat === undefined ||
      hazard.lon === undefined ||
      Math.hypot(hazard.lat - lat, (hazard.lon - lon) * Math.cos((lat * Math.PI) / 180)) <
        (hazard.kind === 'quake' ? 1 : 2.5);
    if (!near || !CUTS_POWER.test(`${hazard.kind} ${hazard.title}`) || local.get().warned.includes(hazard.id))
      continue;
    if ((hazard.endsAt ?? Infinity) < at) continue;
    local.set((s) => void s.warned.push(hazard.id));
    const r = rng(`${dwelling.id}:${hazard.id}`);
    if (account?.status === 'active' && (hazard.severity === 'severe' || hazard.severity === 'extreme'))
      notices.stormAhead(account, hazard.title, at);
    if (!r.chance(STRENGTH[hazard.severity])) continue;
    const from = Math.max(at + 10 * MINUTE, hazard.startsAt);
    const until = Math.max(from + HOUR, Math.min(hazard.endsAt ?? Infinity, from + DAY));
    schedule(
      'local.outage',
      { cause: hazard.title.toLowerCase(), hours: r.float(1.5, 7) * (hazard.severity === 'extreme' ? 6 : 1) },
      { at: from + r.next() * (until - from), key: `local:storm:${hazard.id}` }
    );
  }
}

/* -------------------------------------------------- strange consumption ------------------------------------------ */

const ASK_AGAIN = 60 * DAY;

/** A house that suddenly uses as much as a shop: the company wants to know. */
function noticeUsage(at: Ms): void {
  const account = homeAccount('electricity');
  if (account?.status !== 'active' || at - (account.askedAt ?? 0) < ASK_AGAIN) return;
  const { usual, lately } = appetite(at);
  if (lately < usual * 1.9 || lately - usual < 14) return;
  editAccount(account.id, (draft) => void (draft.askedAt = at));
  const { hour, weekday } = dateAt(at);
  if (account.issuerId && weekday % 6 && hour >= 9 && hour < 18 && clock.now() - at < HOUR)
    ringPlayer({
      actorId: account.issuerId,
      as: {
        name:
          localName(`meter:${account.id}`, local.get().dwelling?.place.countryCode ?? 'US')?.name ??
          fullName(`meter:${account.id}`),
        role: 'customer operations'
      },
      subject: 'Your electricity use',
      why: `The meter at ${local.get().dwelling?.address} counted about ${lately.toFixed(0)} kWh a day over the last week; that home normally uses about ${usual.toFixed(0)}. They want to find out why: a fault, a leak to earth, or equipment such as servers. If it is equipment, the connection may need an upgrade and an electrical permit from the city, and a different rate may fit better. Friendly and matter-of-fact, nobody is accused of anything.`
    });
  notices.strangeUsage(account, usual, lately, at);
}

/* ------------------------------------------------------- rounds -------------------------------------------------- */

const LOOK_EVERY = 25 * MINUTE;
let lookedAt = 0;

/** Every minute while somebody is there. */
export function lookAround(at: Ms): void {
  if (!local.get().dwelling) return;
  readServers(at);
  planDay(Math.floor(at / DAY) * DAY + DAY);
  followPower();
  if (at - lookedAt < LOOK_EVERY) return;
  lookedAt = at;
  noticeUsage(at);
  void watchSky(at);
  void refreshRates(at);
}

export function catchUpPower(from: Ms, to: Ms): void {
  readServers(to);
  for (let day = Math.floor(from / DAY) * DAY + DAY; day <= to + DAY; day += DAY) planDay(day);
}

export const followSupply = (): Unsubscribe => bus.on('local.supply', followPower);

/** Mean outside temperature today, for the portal. */
export const todayC = (at: Ms): number | undefined => {
  const home = household();
  return home && meanC(home, at);
};

/* ------------------------------------------- what a place is like, for builders ----------------------------------- */

const officeOf = ({ id, name, short, domain, mail, colour }: Provider): LocalOffice => ({
  id,
  name,
  short,
  domain,
  mail,
  colour
});

/** Coldest and warmest week of the usual year. */
function climate(place: Parameters<LocalityService['climate']>[0]): { meanC: number; swingC: number } {
  const year = Date.UTC(2026, 0, 19);
  const [winter, summer] = [usualC(place, year), usualC(place, year + 182.6 * DAY)];
  return { meanC: (winter + summer) / 2, swingC: Math.abs(summer - winter) / 2 };
}

provide('locality', {
  rentLevel,
  spaceLevel,
  climate,
  currency: currencyOf,
  perUsd,
  cash: (amount, currency) =>
    `${amount < 0 ? '-' : ''}${signOf(currency)}${Math.abs(amount).toLocaleString('en-US', {
      maximumFractionDigits: Math.abs(amount) >= 1000 ? 0 : 2,
      minimumFractionDigits: Math.abs(amount) >= 1000 ? 0 : 2
    })}`,
  utility: (place) => {
    const id = suppliersAt(place).electricity;
    return id ? officeOf(PROVIDERS[id]) : undefined;
  },
  townHall: (place) => officeOf(hallAt(place)),
  bank: (place) => officeOf(businessBankAt(place)),
  cutHome: ({ cause, hours, at, line, stolen, homes }) =>
    void schedule(
      'local.outage',
      { cause, hours, line, stolen, homes },
      { at: at ?? clock.now(), key: line ? 'local:line' : 'local:street' }
    ),
  home: () => local.get().dwelling?.place,
  homePower,
  levy: ({ kind, label, dollars, at = clock.now(), days }) => {
    const bill = levy(kind, label, dollars, at, days);
    return bill && published(bill);
  },
  neighbours: () => local.get().town.people,
  // The town knows bills and outages, so it is only loaded from here when it is needed.
  meetNeighbours: () => import('./town').then(({ castTown }) => castTown(clock.now(), true))
});
