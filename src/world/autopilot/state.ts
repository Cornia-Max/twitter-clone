import { clock, DAY } from '@/kernel/clock';
import { createSlice } from '@/kernel/slice';
import { inHomeTime } from '@/world/brief';
import type { Cents, Id, Ms } from '@/contracts/common';
import type { Area, Ask, DaySum, LogLine, Pilot, Word } from './types';

export const autopilot = createSlice(
  'autopilot',
  () => ({
    pilots: {} as Record<Id, Pilot>,
    /** Newest first. */
    log: [] as LogLine[],
    asks: [] as Ask[],
    chat: {} as Record<Id, Word[]>,
    days: [] as DaySum[],
    /** Conversations somebody wrote in since it was turned on: `gmail:<thread>`. */
    talks: {} as Record<string, Ms>
  }),
  {
    compact: (s) => ({
      ...s,
      log: s.log.slice(0, 400),
      asks: s.asks.filter(({ status }, i) => status === 'open' || i < 60),
      chat: Object.fromEntries(Object.entries(s.chat).map(([id, words]) => [id, words.slice(-60)])),
      days: s.days.slice(0, 120),
      talks: Object.fromEntries(Object.entries(s.talks).filter(([, at]) => clock.now() - at < 14 * DAY)),
      pilots: Object.fromEntries(
        Object.entries(s.pilots).map(([id, p]) => [
          id,
          { ...p, handled: Object.fromEntries(Object.entries(p.handled).slice(-400)) }
        ])
      )
    })
  }
);

/** Who is thinking right now, and what went wrong. Not kept. */
export const thinking = createSlice(
  'autopilot_now',
  () => ({ looking: {} as Record<Id, boolean>, talking: {} as Record<Id, boolean> }),
  { persist: false }
);

export const pilotOf = (companyId: Id): Pilot | undefined => autopilot.get().pilots[companyId];
export const running = (s = autopilot.get()): Pilot[] =>
  Object.values(s.pilots)
    .filter(({ on }) => on)
    .sort((a, b) => a.since - b.since);
export const usePilot = (companyId: Id): Pilot | undefined =>
  autopilot.use((s) => ({ one: s.pilots[companyId] })).one;

export const changePilot = (companyId: Id, recipe: (p: Pilot) => void): void =>
  autopilot.set((s) => {
    const p = s.pilots[companyId];
    if (p) recipe(p);
  });
export const lineOf = (id: Id): LogLine | undefined => autopilot.get().log.find((l) => l.id === id);
export const changeLine = (id: Id, change: Partial<LogLine>): void =>
  autopilot.set((s) => {
    const line = s.log.find((l) => l.id === id);
    if (line) Object.assign(line, change);
  });
export const askOf = (id: Id): Ask | undefined => autopilot.get().asks.find((a) => a.id === id);

/** The newest question about a matter. */
export const askFor = (matter: Id): Ask | undefined => autopilot.get().asks.find((a) => a.matter === matter);

/** Still the same stretch of work as when it was thought of. */
export const isOn = (companyId: Id, run: Id): boolean => {
  const p = pilotOf(companyId);
  return !!p?.on && p.run === run;
};

/** What counts against the limit of today. */
export const usedToday = (companyId: Id): Cents => spentOn(companyId, undefined, undefined, true);

/** '2027-01-04', by the clock at home. */
export const dayKey = (at: Ms): string => {
  const [month, day, year] = inHomeTime(at, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).split('/');
  return `${year}-${month}-${day}`;
};

/** What it has spent on one day of this world, planned things included. `all`: what it promised to pay as well. */
export const spentOn = (
  companyId: Id,
  day = dayKey(clock.now()),
  log = autopilot.get().log,
  all = false
): Cents =>
  log.reduce(
    (sum, l) =>
      l.companyId === companyId &&
      !l.approved &&
      (l.status === 'done' || l.status === 'planned') &&
      dayKey(l.doneAt ?? l.at) === day
        ? sum + l.cents + (all ? (l.promised ?? 0) : 0)
        : sum,
    0
  );

export const AREAS: { id: Area; label: string; what: string }[] = [
  { id: 'mail', label: 'Mail and deals', what: 'Answers, haggles, signs, says no' },
  { id: 'customers', label: 'Customers', what: 'Answers and refunds' },
  { id: 'bills', label: 'Bills', what: 'Pays what is due, disputes what is wrong' },
  { id: 'hiring', label: 'Hiring', what: 'Talks to applicants, makes offers' },
  { id: 'posts', label: 'Posts', what: 'Writes as the company on X' },
  { id: 'website', label: 'Website', what: 'Repairs it when it breaks' },
  { id: 'papers', label: 'Papers', what: 'Hands in what somebody asks for' },
  { id: 'desk', label: 'Staff and orders', what: 'Gives orders, decides on plans' }
];
