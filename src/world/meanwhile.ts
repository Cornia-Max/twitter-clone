import { bus } from '@/kernel/bus';
import { clock } from '@/kernel/clock';
import { pendingTasks } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { createSlice } from '@/kernel/slice';
import { skip } from '@/kernel/skip';
import { agreements } from './agreements';
import { notifications } from './comms';
import { money } from './money';
import type { OsNotification } from '@/contracts/comms';
import type { DeliveredOrder } from '@/contracts/system';
import type { Cents, Ms } from '@/contracts/common';
import type { TaskMap } from '@/kernel/scheduler';

/* What a skip brings: what the player can know beforehand, and what has happened when it is over. */

/* ------------------------------------------------------ before ---------------------------------------------------- */

export type DueKind = 'appointment' | 'bill' | 'deadline' | 'alarm' | 'delivery' | 'payday';
export interface Due {
  kind: DueKind;
  title: string;
  at: Ms;
}

/** Only what stands on some screen of the player already. Nobody is told about the storm beforehand. */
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
  for (const bill of tryService('local')?.bills() ?? [])
    if (bill.status === 'open') add('bill', bill.issuer, bill.dueAt);
  for (const sub of Object.values(money.get().subscriptions))
    if (sub.status !== 'canceled') add('bill', `${sub.merchant} ${sub.plan}`.trim(), sub.nextAt);
  for (const agreement of Object.values(agreements.get().items))
    if (agreement.status === 'signed')
      for (const duty of agreement.obligations)
        if (duty.by === 'player' && duty.status === 'open') add('deadline', duty.text, duty.dueAt);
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
}
export interface MoneyNews {
  inCents: Cents;
  outCents: Cents;
  /** The largest movements, by name. */
  biggest: { name: string; cents: Cents }[];
  declined: number;
}
export interface Missed {
  title: string;
  at: Ms;
  appId: string;
  path: string;
}
export interface Recap {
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

export function recap(from: Ms, to: Ms = clock.now()): Recap {
  const apps = new Map<string, AppNews>();
  for (const item of notifications.get().items) {
    if (item.at <= from || item.at > to || item.read) continue;
    const known = apps.get(item.appId);
    if (!known) apps.set(item.appId, { appId: item.appId, count: 1, newest: item });
    else {
      known.count++;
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
        title: visit.title,
        at: visit.at ?? visit.until ?? 0,
        appId: 'outside',
        path: `/visit/${visit.id}`
      });
  for (const event of tryService('calendar')?.events({ from, to }) ?? [])
    // What is still going on can be made in time.
    if (event.endsAt <= to)
      miss({
        title: event.title,
        at: event.startsAt,
        appId: 'calendar',
        path: `/event/${event.id.replace('@', '/')}`
      });
  return {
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
