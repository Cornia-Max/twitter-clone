import { DAY } from '@/kernel/clock';
import { dayKey } from './ledger';
import { emptyDay, flows } from './state';
import type { Ms } from '@/contracts/common';
import type { DayTotal } from './state';

/** Totals per day, week or month for the charts, next to the same length of time before. */

export type RangeId = '7d' | '4w' | '3m' | '12m' | 'mtd' | 'qtd' | 'ytd' | 'all';
export const RANGES: { id: RangeId; label: string }[] = [
  { id: '7d', label: 'Last 7 days' },
  { id: '4w', label: 'Last 4 weeks' },
  { id: '3m', label: 'Last 3 months' },
  { id: '12m', label: 'Last 12 months' },
  { id: 'mtd', label: 'Month to date' },
  { id: 'qtd', label: 'Quarter to date' },
  { id: 'ytd', label: 'Year to date' },
  { id: 'all', label: 'All time' }
];
export type Grain = 'day' | 'week' | 'month';

export interface Bucket {
  from: Ms;
  to: Ms;
  total: DayTotal;
}
export interface Period {
  from: Ms;
  to: Ms;
  previousFrom: Ms;
  buckets: Bucket[];
  previous: Bucket[];
  sum: DayTotal;
  previousSum: DayTotal;
}

const midnight = (at: Ms): Date => {
  const d = new Date(at);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
};
const shift = (d: Date, days: number): Date => new Date(d.getFullYear(), d.getMonth(), d.getDate() + days);

export function startOf(range: RangeId, now: Ms, firstDay: Ms): Ms {
  const today = midnight(now);
  const y = today.getFullYear();
  const m = today.getMonth();
  const start = {
    '7d': shift(today, -6),
    '4w': shift(today, -27),
    '3m': new Date(y, m - 3, today.getDate() + 1),
    '12m': new Date(y - 1, m, today.getDate() + 1),
    mtd: new Date(y, m, 1),
    qtd: new Date(y, m - (m % 3), 1),
    ytd: new Date(y, 0, 1),
    all: midnight(Math.min(firstDay, now - 6 * DAY))
  }[range];
  return start.getTime();
}

function add(sum: DayTotal, day: DayTotal | undefined): void {
  if (day) for (const key of Object.keys(sum) as (keyof DayTotal)[]) sum[key] += day[key];
}

function bucketsOf(from: Date, days: number, grain: Grain, live: boolean): Bucket[] {
  const { days: totals } = flows.get();
  const buckets: Bucket[] = [];
  for (let i = 0; i < days; i++) {
    const day = shift(from, i);
    const last = buckets.at(-1);
    const starts =
      !last ||
      grain === 'day' ||
      (grain === 'week' ? i % 7 === 0 : day.getMonth() !== new Date(last.from).getMonth());
    const bucket = starts ? { from: day.getTime(), to: 0, total: emptyDay() } : last;
    if (starts) buckets.push(bucket);
    bucket.to = shift(day, 1).getTime();
    add(bucket.total, totals[dayKey(day.getTime() + DAY / 2, live)]);
  }
  return buckets;
}
const sumOf = (buckets: Bucket[]): DayTotal => {
  const sum = emptyDay();
  for (const { total } of buckets) add(sum, total);
  return sum;
};

export function periodOf(range: RangeId, grain: Grain, live: boolean, now: Ms, firstDay: Ms = now): Period {
  const from = new Date(startOf(range, now, firstDay));
  const days = Math.max(1, Math.round((midnight(now).getTime() - from.getTime()) / DAY) + 1);
  const before = shift(from, -days);
  const buckets = bucketsOf(from, days, grain, live);
  const previous = bucketsOf(before, days, grain, live);
  return {
    from: from.getTime(),
    to: now,
    previousFrom: before.getTime(),
    buckets,
    previous,
    sum: sumOf(buckets),
    previousSum: sumOf(previous)
  };
}

export const defaultGrain = (range: RangeId): Grain =>
  range === '12m' || range === 'all' ? 'month' : range === 'ytd' || range === '3m' ? 'week' : 'day';

/** '+8.3%'; null when there is nothing to compare with. */
export const change = (now: number, before: number): number | null =>
  before > 0 ? ((now - before) / before) * 100 : null;

/** Running total of today and yesterday by the hour, up to now. */
export function today(
  live: boolean,
  now: Ms
): { today: Point[]; yesterday: Point[]; sum: number; before: number } {
  const start = midnight(now).getTime();
  const starts = [start, shift(new Date(start), -1).getTime()];
  const hours = [new Array<number>(25).fill(0), new Array<number>(25).fill(0)];
  for (const p of flows.get().payments) {
    if (p.at < starts[1] - DAY) break;
    if (p.live !== live || p.status !== 'succeeded') continue;
    const which = p.at >= starts[0] ? 0 : p.at >= starts[1] ? 1 : -1;
    if (which < 0) continue;
    hours[which][Math.min(24, Math.ceil((p.at - starts[which]) / (DAY / 24)))] += p.amountCents;
  }
  const passed = (now - start) / (DAY / 24);
  const run = (row: number[], until: number): Point[] => {
    let sum = 0;
    return row
      .slice(0, until + 1)
      .map((cents, hour) => ({ x: start + hour * (DAY / 24), y: (sum += cents) }));
  };
  const line = run(hours[0], Math.floor(passed));
  const sum = hours[0].reduce((a, b) => a + b, 0);
  line.push({ x: now, y: sum });
  const yesterday = run(hours[1], 24);
  return { today: line, yesterday, sum, before: hours[1].reduce((a, b) => a + b, 0) };
}
interface Point {
  x: number;
  y: number;
}
