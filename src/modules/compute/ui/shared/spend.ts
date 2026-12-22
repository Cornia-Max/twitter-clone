import { DAY, HOUR } from '@/kernel/clock';
import type { UsageRecord } from '@/contracts/compute';
import type { Id, Ms } from '@/contracts/common';

export type SpendKind = UsageRecord['kind'];
export interface SpendSeries {
  kind: SpendKind;
  points: { x: Ms; y: number }[];
}

/** Start of the bucket in the reader's own time zone, so days are days. */
export function bucketStart(at: Ms, bucket: 'hour' | 'day'): Ms {
  const date = new Date(at);
  if (bucket === 'hour') date.setMinutes(0, 0, 0);
  else date.setHours(0, 0, 0, 0);
  return date.getTime();
}

function buckets(from: Ms, to: Ms, bucket: 'hour' | 'day'): Ms[] {
  const out: Ms[] = [];
  // Half a step past the start of the next one lands inside it whatever daylight saving does to its length.
  for (let at = bucketStart(from, bucket); at < to;) {
    out.push(at);
    at = bucketStart(at + (bucket === 'hour' ? HOUR : 1.5 * DAY), bucket);
  }
  return out;
}

/** Cents per bucket for each kind of usage that occurs, empty buckets included. */
export function spendSeries(
  usage: UsageRecord[],
  range: { from: Ms; to: Ms; bucket: 'hour' | 'day' }
): SpendSeries[] {
  const starts = buckets(range.from, range.to, range.bucket);
  const sums = new Map<string, number>();
  const kinds: SpendKind[] = (['gpu', 'storage', 'network_volume'] as const).filter((kind) =>
    usage.some((u) => u.kind === kind && u.cents > 0)
  );
  for (const u of usage) {
    const key = `${u.kind}:${bucketStart(Math.max(u.at, range.from), range.bucket)}`;
    sums.set(key, (sums.get(key) ?? 0) + u.cents);
  }
  return kinds.map((kind) => ({
    kind,
    points: starts.map((x) => ({ x, y: sums.get(`${kind}:${x}`) ?? 0 }))
  }));
}

export interface ResourceSpend {
  id: Id;
  name: string;
  kind: SpendKind;
  skuId?: string;
  seconds: number;
  cents: number;
}
/** One line per machine or volume and kind, dearest first. */
export function spendByResource(usage: UsageRecord[]): ResourceSpend[] {
  const rows = new Map<string, ResourceSpend>();
  for (const u of usage) {
    const key = `${u.resourceId}:${u.kind}`;
    const row = rows.get(key) ?? {
      id: u.resourceId,
      name: u.resourceName,
      kind: u.kind,
      skuId: u.skuId,
      seconds: 0,
      cents: 0
    };
    row.name = u.resourceName;
    row.seconds += u.seconds;
    row.cents += u.cents;
    rows.set(key, row);
  }
  return [...rows.values()].sort((a, b) => b.cents - a.cents);
}

export const totalCents = (usage: { cents: number }[]): number => usage.reduce((sum, u) => sum + u.cents, 0);

/** Text for a cell of a CSV file; formulas are defused because spreadsheets run them. */
const cell = (value: string | number): string => {
  const text = String(value);
  const safe = /^[=+\-@]/.test(text) && typeof value === 'string' ? `'${text}` : text;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
export const toCsv = (rows: (string | number)[][]): string =>
  rows.map((row) => row.map(cell).join(',')).join('\n');
