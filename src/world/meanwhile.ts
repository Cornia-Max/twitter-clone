import { bus } from '@/kernel/bus';
import { clock, HOUR } from '@/kernel/clock';
import { pendingTasks } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { createSlice } from '@/kernel/slice';
import { skip } from '@/kernel/skip';
import { invoiceTroubles } from './account-desk/bills';
import { agreements } from './agreements';
import { notifications } from './comms';
import { headlines } from './headlines';
import { controls } from './holdings';
import { phoneTalks } from './autopilot/calls/state';
import { sumSince } from './autopilot/daily';
import { HOME, pathOf } from './autopilot/notice';
import { autopilot } from './autopilot/state';
import { money } from './money';
import type { OsNotification } from '@/contracts/comms';
import type { DeliveredOrder } from '@/contracts/system';
import type { Bill } from '@/contracts/bills';
import type { Cents, Ms } from '@/contracts/common';
import type { TaskMap } from '@/kernel/scheduler';

/* What a skip brings: what the player can know beforehand, and what has happened when it is over. */

/* ------------------------------------------------------ before ---------------------------------------------------- */

export type DueKind = 'appointment' | 'bill' | 'deadline' | 'alarm' | 'delivery' | 'payday' | 'credits';
const GPU_CLOUDS = { spheron: 'Spheron', runpod: 'Runpod', vast: 'Vast.ai' } as const;
export interface Due {
  kind: DueKind;
  title: string;
  at: Ms;
}

/** Only what stands on some screen of the player already, without the bills of the home: see `homeBills`. */
export function comingUp(from: Ms, to: Ms): Due[] {
  const inside = (at: Ms | undefined): at is Ms => at !== undefined && at > from && at <= to;
  const found: Due[] = [];
  const add = (kind: DueKind, title: string, at: Ms | undefined): void => {
    if (inside(at) && !found.some((d) => d.at === at && d.title === title)) found.push({ kind, title, at });
  };
  const tasks = (type: string): Ms[] => pendingTasks(type as keyof TaskMap).map(({ at }) => at);

  for (const visit of tryService('outside')?.visits() ?? [])
    if (visit.status === 'open') add('appointment', visit.title, visit.at ?? visit.until);
  for (const event of tryService('calendar')?.events({ from, to }) ?? [])
    add('appointment', event.title, event.startsAt);
  for (const sub of Object.values(money.get().subscriptions))
    if (sub.status !== 'canceled') add('bill', `${sub.merchant} ${sub.plan}`.trim(), sub.nextAt);
  for (const agreement of Object.values(agreements.get().items))
    if (agreement.status === 'signed')
      for (const duty of agreement.obligations)
        if (duty.by === 'player' && duty.status === 'open') add('deadline', duty.text, duty.dueAt);
  const cloud = tryService('cloud');
  for (const [id, name] of Object.entries(GPU_CLOUDS) as [keyof typeof GPU_CLOUDS, string][])
    if (cloud && !cloud.autoPay(id).enabled)
      add('credits', `the last of your ${name} credits`, cloud.runsOutAt(id) ?? undefined);
  for (const at of tasks('law.due')) add('deadline', 'A deadline in court', at);
  for (const at of tasks('basics.alarm')) add('alarm', 'Alarm', at);
  for (const at of tasks('basics.timer')) add('alarm', 'Timer', at);
  for (const at of tasks('shopping.parcel')) add('delivery', 'A parcel', at);
  for (const at of tasks('people.payday')) add('payday', 'Payday', at);
  return found.sort((a, b) => a.at - b.at);
}

const NAMES: Record<DueKind, [one: string, many: string]> = {
  appointment: ['appointment', 'appointments'],
  deadline: ['deadline', 'deadlines'],
  bill: ['bill', 'bills'],
  credits: ['GPU account out of credits', 'GPU accounts out of credits'],
  payday: ['payday', 'paydays'],
  delivery: ['parcel', 'parcels'],
  alarm: ['alarm', 'alarms']
};

/** 'Dentist, 2 deadlines, 3 bills, 1 alarm': what the player would miss by name, the rest as a number. */
export function dueInWords(due: Due[]): string {
  return (Object.keys(NAMES) as DueKind[])
    .flatMap((kind) => {
      const of = due.filter((d) => d.kind === kind);
      if (!of.length) return [];
      if (kind !== 'alarm' && of.length === 1) return [of[0].title];
      return [`${of.length} ${NAMES[kind][of.length === 1 ? 0 : 1]}`];
    })
    .join(', ');
}

const BILL_NAMES: Partial<Record<Bill['kind'], (issuer: string) => string>> = {
  rent: (issuer) => `rent to ${issuer}`,
  mortgage: (issuer) => `mortgage, ${issuer}`,
  tax: (issuer) => `tax, ${issuer}`,
  fine: (issuer) => `fine from ${issuer}`,
  mobile: (issuer) => `mobile phone, ${issuer}`,
  other: (issuer) => issuer
};
const billName = ({ kind, issuer }: Pick<Bill, 'kind' | 'issuer'>): string =>
  BILL_NAMES[kind]?.(issuer) ?? `${kind} from ${issuer}`;

export interface HomeBills {
  /** 'rent to Ruth W. (J$136,000.00), electricity from JPS (2 times about J$15,603.50) and 3 more' */
  words: string;
  count: number;
  cents: Cents;
  /** Everything of it is paid without the player. */
  autopay: boolean;
}
/** What living there will cost until then. Null when nothing comes due. */
export function homeBills(to: Ms): HomeBills | null {
  const bills = tryService('local')?.coming(to) ?? [];
  if (!bills.length) return null;
  const groups = new Map<string, { price: string; cents: Cents; times: number }>();
  for (const bill of bills) {
    const name = billName(bill);
    const known = groups.get(name);
    if (known) Object.assign(known, { times: known.times + 1, cents: known.cents + bill.amountCents });
    else groups.set(name, { price: bill.price, cents: bill.amountCents, times: 1 });
  }
  const named = [...groups].sort(([, a], [, b]) => b.cents - a.cents);
  const most = named.length > 4 ? 3 : 4;
  const words = named
    .slice(0, most)
    .map(([name, { price, times }]) => `${name} (${times > 1 ? `${times} times about ` : ''}${price})`);
  return {
    words: joined(named.length > most ? [...words, `${named.length - most} more`] : words),
    count: bills.length,
    cents: bills.reduce((sum, { amountCents }) => sum + amountCents, 0),
    autopay: bills.every(({ autopay }) => autopay)
  };
}
const joined = (words: string[]): string =>
  words.length < 2 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;

/** Police, fire engines and ambulances that are on their way because of the player. */
export const helpUnderWay = (from: Ms, to: Ms): { name: string; at: Ms }[] =>
  (tryService('emergency')?.units() ?? [])
    .filter(({ arrivesAt }) => arrivesAt > from && arrivesAt <= to)
    .map(({ name, arrivesAt }) => ({ name, at: arrivesAt }))
    .sort((a, b) => a.at - b.at);

/* ------------------------------------------------------- while ---------------------------------------------------- */

const parcels = createSlice('meanwhile', () => ({ arrived: [] as DeliveredOrder[] }), { persist: false });
bus.on('world.skipping', () => parcels.set(() => ({ arrived: [] })));
bus.on('order.delivered', (order) => {
  if (skip.get().now) parcels.set((s) => void s.arrived.push(order));
});

/** What reached the phone since `from`, newest first. */
export const useArrivals = (from: Ms, most: number): OsNotification[] =>
  notifications.use((s) => {
    const found: OsNotification[] = [];
    for (const item of s.items) {
      if (item.at >= from) found.push(item);
      if (found.length >= most) break;
    }
    return found.sort((a, b) => b.at - a.at);
  });

/* ------------------------------------------------------- after ---------------------------------------------------- */

export interface AppNews {
  appId: string;
  count: number;
  /** The newest one, which is also where a tap leads. */
  newest: OsNotification;
  /** All of them say the same: an alarm that rang every morning. */
  same: boolean;
}
export interface MoneyNews {
  inCents: Cents;
  outCents: Cents;
  /** The largest movements, by name. */
  biggest: { name: string; cents: Cents }[];
  declined: number;
}
/** What gets worse by itself until the player does something about it. */
export interface Trouble {
  title: string;
  detail: string;
  appId: string;
  path: string;
}
export interface Missed {
  title: string;
  at: Ms;
  appId: string;
  path: string;
}
/** What the industry did, and what the player's own people finished. */
export interface IndustryNews {
  title: string;
  at: Ms;
  /** Who did it, for the picture. */
  actorId?: string;
  own: boolean;
  open: { appId: string; path: string } | { url: string };
}
/** What Autopilot has done in that time for one company. */
export interface Deputy {
  name: string;
  decided: number;
  open: number;
  spentCents: Cents;
  /** Its last few decisions, in its own words. */
  did: string[];
  appId: string;
  path: string;
}
export interface Recap {
  deputies: Deputy[];
  industry: IndustryNews[];
  trouble: Trouble[];
  apps: AppNews[];
  money: MoneyNews | null;
  deliveries: { title: string; at: Ms }[];
  missed: Missed[];
}

export function moneyBetween(from: Ms, to: Ms): MoneyNews | null {
  const txns = money.get().txns.filter(({ at }) => at > from && at <= to);
  const names = new Map<string, Cents>();
  const news: MoneyNews = { inCents: 0, outCents: 0, biggest: [], declined: 0 };
  for (const txn of txns) {
    if (txn.status === 'declined') news.declined++;
    // From one own account to another nothing is lost or gained.
    if (txn.status === 'declined' || txn.category === 'transfer' || !txn.amountCents) continue;
    if (txn.amountCents > 0) news.inCents += txn.amountCents;
    else news.outCents -= txn.amountCents;
    names.set(txn.merchant, (names.get(txn.merchant) ?? 0) + txn.amountCents);
  }
  if (!names.size && !news.declined) return null;
  news.biggest = [...names]
    .map(([name, cents]) => ({ name, cents }))
    .sort((a, b) => Math.abs(b.cents) - Math.abs(a.cents))
    .slice(0, 3);
  return news;
}

const dayOf = (at: Ms): string => new Date(at).toLocaleDateString('en-US', { month: 'long', day: 'numeric' });
const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

function troubles(from: Ms, to: Ms): Trouble[] {
  const found: Trouble[] = [];
  for (const one of tryService('local')?.arrears() ?? []) {
    const home = one.kind === 'rent' || one.kind === 'mortgage';
    const owed = `${one.price} was due on ${dayOf(one.dueAt)}`;
    const next =
      one.stage === 'cut'
        ? home
          ? `The locks were changed on ${dayOf(one.at ?? to)}`
          : `Cut off since ${dayOf(one.at ?? to)}`
        : one.stage === 'final'
          ? home
            ? `Pay before ${dayOf(one.at ?? to)} or leave`
            : `Will be cut off on ${dayOf(one.at ?? to)}`
          : one.stage === 'collections'
            ? 'With a debt collector'
            : '';
    found.push({
      title: `${capital(billName(one))} not paid`,
      detail: [next, owed].filter(Boolean).join('. '),
      appId: 'bank',
      path: `/transfer/bills/${encodeURIComponent(`bill:${one.billId}`)}`
    });
  }
  for (const agreement of Object.values(agreements.get().items))
    for (const duty of agreement.obligations)
      if (
        duty.by === 'player' &&
        duty.status === 'missed' &&
        duty.dueAt &&
        duty.dueAt > from &&
        duty.dueAt <= to
      )
        found.push({
          title: `Not done for ${agreement.counterpartyName}`,
          detail: `${duty.text}. It was due on ${dayOf(duty.dueAt)}`,
          ...(agreement.handshake
            ? { appId: 'partners', path: `/with/${encodeURIComponent(agreement.counterpartyId)}` }
            : { appId: 'docusign', path: `/agreements/${agreement.id}` })
        });
  return [...invoiceTroubles(from, to), ...found];
}

const INDUSTRY = new Set(['ai', 'model', 'gpu', 'compute', 'chips', 'chip', 'llm']);
/** Releases, court cases, purchases, leaks and outages among the AI labs, and everything an own company announced. */
export function industryNews(from: Ms, to: Ms): IndustryNews[] {
  const seen = new Set<string>();
  const all = headlines
    .get()
    .items.filter(({ at }) => at > from && at <= to)
    .map((one) => ({ one, own: !!one.actorId && controls(one.actorId) }))
    .filter(({ one, own }) => own || one.tags.some((tag) => INDUSTRY.has(tag.toLowerCase())))
    .filter(({ one }) => !seen.has(one.title) && seen.add(one.title))
    .sort(
      (a, b) => Number(b.own) - Number(a.own) || b.one.importance - a.one.importance || b.one.at - a.one.at
    );
  // A month of an own busy company must not hide that somebody else brought out a model.
  const own = all.filter((news) => news.own).slice(0, 4);
  const models = all.filter((news) => !news.own && news.one.kind === 'model_release').slice(0, 5);
  const first = new Set([...own, ...models]);
  return [...first, ...all.filter((news) => !first.has(news))].slice(0, 12).map(({ one, own }) => ({
    title: one.title,
    at: one.at,
    ...(one.actorId && { actorId: one.actorId }),
    own,
    open: one.url
      ? { url: one.url }
      : { appId: 'x', path: `/search?q=${encodeURIComponent(aboutWhat(one.title))}` }
  }));
}
/** The name in a headline, which is what people write about: 'OpenAI releases GPT-5.7' is found under GPT-5.7. */
const aboutWhat = (title: string): string =>
  title.match(
    /(?:releases|launches|announces|adds|unveils|ships) (.{2,40}?)(?:[,.:]| for | to | with |$)/
  )?.[1] ?? title.split(/\s+/).slice(0, 3).join(' ');

export function recap(from: Ms, to: Ms = clock.now()): Recap {
  const apps = new Map<string, AppNews>();
  for (const item of notifications.get().items) {
    if (item.at <= from || item.at > to || item.read) continue;
    const known = apps.get(item.appId);
    if (!known) apps.set(item.appId, { appId: item.appId, count: 1, newest: item, same: true });
    else {
      known.count++;
      known.same &&= item.title === known.newest.title;
      if (item.at > known.newest.at) known.newest = item;
    }
  }
  const missed: Missed[] = [];
  const miss = (one: Missed): void => {
    if (one.at > from && one.at <= to && !missed.some((m) => m.title === one.title && m.at === one.at))
      missed.push(one);
  };
  for (const visit of tryService('outside')?.visits() ?? [])
    if (visit.status === 'missed')
      miss({
        // Whoever came unasked had no appointment.
        title: visit.arrival ? visit.title.replace(/ (is|are) here$/, ' $1 gone again') : visit.title,
        at: visit.at ?? visit.until ?? 0,
        appId: 'outside',
        path: `/visit/${visit.id}`
      });
  // Autopilot sat in for the player: that was no missed appointment.
  const held = (title: string, at: Ms): boolean =>
    phoneTalks.get().talks.some(
      ({ about, at: on, lines }) =>
        !!lines.length &&
        // The calendar puts who it is with behind it, the call where they are from.
        !!about?.startsWith(title.replace(/, [^,]*$/, '')) &&
        Math.abs(on - at) < HOUR
    );
  /** An appointment in person: the visit knows whether they came. */
  const wasThere = (link = ''): boolean => {
    const id = /^outside:\/visit\/(.+)$/.exec(link)?.[1];
    const visit =
      id &&
      tryService('outside')
        ?.visits()
        .find((one) => one.id === id);
    return !!visit && ['done', 'here', 'cancelled'].includes(visit.status);
  };
  for (const event of tryService('calendar')?.events({ from, to }) ?? [])
    // What is still going on can be made in time.
    if (event.endsAt <= to && !held(event.title, event.startsAt) && !wasThere(event.link))
      miss({
        title: event.title,
        at: event.startsAt,
        appId: 'calendar',
        path: `/event/${event.id.replace('@', '/')}`
      });
  const deputies = Object.values(autopilot.get().pilots).flatMap(({ companyId, name }): Deputy[] => {
    const { decided, open, spentCents, lines } = sumSince(companyId, from);
    const did = lines.filter(({ status }) => status === 'done').map(({ what }) => what.replace(/\.+$/, ''));
    return decided || open
      ? [
          {
            name,
            decided,
            open,
            spentCents,
            did: did.slice(0, 4),
            appId: HOME,
            path: pathOf(companyId)
          }
        ]
      : [];
  });
  return {
    deputies,
    industry: industryNews(from, to),
    trouble: troubles(from, to),
    apps: [...apps.values()].sort((a, b) => b.count - a.count || b.newest.at - a.newest.at),
    money: moneyBetween(from, to),
    deliveries: parcels
      .get()
      .arrived.filter(({ at }) => at > from && at <= to)
      .map(({ items, at }) => ({
        title: items[0]
          ? items[0].title + (items.length > 1 ? ` and ${items.length - 1} more` : '')
          : 'A parcel',
        at
      })),
    missed: missed.sort((a, b) => a.at - b.at)
  };
}
