import { DAY, HOUR } from '@/kernel/clock';
import type { Hazard, OwnedNode, Site, SiteBill } from '@/contracts/compute';
import type { Id, Ms } from '@/contracts/common';

/** Hours of an average month. */
export const MONTH_HOURS = 730;

/* -------------------------------------------------------- racks --------------------------------------------------- */

export interface Rack {
  number: number;
  /** Rack units. */
  height: number;
  /** Top to bottom. */
  nodes: OwnedNode[];
  ratedWatts: number;
  usedUnits: number;
  /** The tallest server that still fits. */
  largestGap: number;
}

export const rackHeight = (site: Pick<Site, 'kind'>): number => (site.kind === 'home' ? 24 : 42);

export function racksOf(site: Pick<Site, 'kind' | 'racks'>, nodes: OwnedNode[]): Rack[] {
  const height = rackHeight(site);
  return Array.from({ length: site.racks }, (_, i): Rack => {
    const here = nodes.filter((n) => n.rack === i + 1).sort((a, b) => a.unit - b.unit);
    let next = 1;
    let largestGap = 0;
    for (const n of here) {
      largestGap = Math.max(largestGap, n.unit - next);
      next = Math.max(next, n.unit + n.units);
    }
    return {
      number: i + 1,
      height,
      nodes: [...here].reverse(),
      ratedWatts: here.reduce((sum, n) => sum + n.watts, 0),
      usedUnits: here.reduce((sum, n) => sum + n.units, 0),
      largestGap: Math.max(largestGap, height + 1 - next)
    };
  });
}

/* --------------------------------------------------------- map ---------------------------------------------------- */

/** Same projection as the coastlines in land.ts. */
export const project = (lat: number, lon: number): { x: number; y: number } => ({
  x: ((lon + 180) * 1000) / 360,
  y: ((84 - lat) * 1000) / 360
});

/** The part of the map that holds the points, with some room around them and the shape of the panel. */
export function frameOf(
  points: { x: number; y: number }[],
  aspect: number
): [number, number, number, number] {
  const world: [number, number, number, number] = [0, 0, 1000, 1000 / aspect];
  if (!points.length) return world;
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const width = Math.max(180, (right - left) * 1.5, (bottom - top) * 1.6 * aspect);
  if (width >= 1000) return world;
  const height = width / aspect;
  const x = Math.min(1000 - width, Math.max(0, (left + right - width) / 2));
  return [x, Math.max(0, (top + bottom - height) / 2), width, height];
}

/* ------------------------------------------------------- hazards -------------------------------------------------- */

/** What concerns a site: its own incidents, and weather or grid trouble in its region. Not the neighbours' cages. */
export const concerns = (hazard: Hazard, site: Pick<Site, 'id' | 'regionId'>): boolean =>
  hazard.datacenterId ? hazard.datacenterId === site.id : hazard.regionId === site.regionId;

const RANK: Record<Hazard['severity'], number> = { minor: 0, moderate: 1, severe: 2, extreme: 3 };
export const worst = (hazards: Hazard[]): Hazard['severity'] | null =>
  hazards.reduce<Hazard['severity'] | null>(
    (max, h) => (max === null || RANK[h.severity] > RANK[max] ? h.severity : max),
    null
  );

/* ------------------------------------------------------ economics ------------------------------------------------- */

/** Hardware is worn out, or worth little, after four years. */
export const LIFETIME_MONTHS = 48;

export interface Economics {
  rentCents: number;
  /** Electricity of a whole month at the current draw. */
  energyCents: number;
  insuranceCents: number;
  /** Purchase price spread over the lifetime. */
  hardwareCents: number;
  totalCents: number;
  /** Rented-out servers, per hour, after the platform's fee. */
  incomeHourlyCents: number;
  /** What a GPU-hour costs when the cards run all month; null without cards. */
  perGpuHourCents: number | null;
}

export function economicsOf(
  site: Pick<Site, 'monthlyCents' | 'kwhCents' | 'insurance' | 'status'>,
  nodes: OwnedNode[],
  itKw: number,
  feeShare: number
): Economics {
  const rentCents = site.monthlyCents;
  const energyCents = itKw * MONTH_HOURS * site.kwhCents;
  const insuranceCents = site.insurance?.monthlyCents ?? 0;
  const hardwareCents = nodes.reduce((sum, n) => sum + n.costCents, 0) / LIFETIME_MONTHS;
  const totalCents = rentCents + energyCents + insuranceCents + hardwareCents;
  const live = (n: OwnedNode): number => n.gpuCount - (n.deadGpus?.length ?? 0);
  const gpus = nodes.reduce((sum, n) => sum + live(n), 0);
  return {
    rentCents,
    energyCents,
    insuranceCents,
    hardwareCents,
    totalCents,
    incomeHourlyCents: nodes.reduce(
      (sum, n) =>
        sum + (n.rental?.contract ? n.rental.contract.pricePerGpuCents * live(n) * (1 - feeShare) : 0),
      0
    ),
    perGpuHourCents: gpus ? totalCents / (gpus * MONTH_HOURS) : null
  };
}

/** One entry per bill and line kind, oldest first, for the stacked cost chart. */
export function billColumns(bills: SiteBill[]): {
  labels: string[];
  kinds: { name: string; cents: number[] }[];
} {
  const ordered = [...bills].sort((a, b) => a.at - b.at).slice(-12);
  const kindOf = (label: string): string =>
    /^Electricity/.test(label)
      ? 'Electricity'
      : /insurance/i.test(label)
        ? 'Insurance'
        : 'Space and contracts';
  const names = [...new Set(ordered.flatMap((b) => b.lines.map((l) => kindOf(l.label))))];
  return {
    labels: ordered.map((b) =>
      new Date(b.at).toLocaleDateString('en-US', { month: 'short', year: '2-digit' })
    ),
    kinds: names.map((name) => ({
      name,
      cents: ordered.map((b) =>
        b.lines.reduce((sum, l) => sum + (kindOf(l.label) === name ? l.amountCents : 0), 0)
      )
    }))
  };
}

/* ------------------------------------------------------ availability ---------------------------------------------- */

export interface NodeDay {
  at: Ms;
  /** Share of the measured node time that was up; null before the first server was installed. */
  share: number | null;
}

/** Availability of a group of servers, day by day, weighted by the time each of them existed. */
export function availability(
  nodes: Pick<OwnedNode, 'id' | 'installedAt'>[],
  upMs: (id: Id, from: Ms, to: Ms) => Ms,
  now: Ms,
  days: number
): { days: NodeDay[]; share: number | null } {
  const measure = (from: Ms, to: Ms): { up: number; all: number } =>
    nodes.reduce(
      (sum, n) => {
        const start = Math.max(from, n.installedAt);
        return start < to ? { up: sum.up + upMs(n.id, start, to), all: sum.all + to - start } : sum;
      },
      { up: 0, all: 0 }
    );
  const share = ({ up, all }: { up: number; all: number }): number | null =>
    all > 0 ? Math.min(1, up / all) : null;
  const today = new Date(now).setHours(0, 0, 0, 0);
  return {
    days: Array.from({ length: days }, (_, i) => {
      const at = new Date(today - (days - 1 - i) * DAY + 12 * HOUR).setHours(0, 0, 0, 0);
      return { at, share: share(measure(at, Math.min(now, at + DAY))) };
    }),
    share: share(measure(today - (days - 1) * DAY, now))
  };
}

/** '1.4 kW', '320 kW', '5 MW' */
export const kw = (value: number): string =>
  value >= 1000
    ? `${(value / 1000).toLocaleString('en-US', { maximumFractionDigits: 1 })} MW`
    : `${value.toLocaleString('en-US', { maximumFractionDigits: value < 100 ? 1 : 0 })} kW`;

/** Cents only matter for small amounts. */
export const dollars = (cents: number): string =>
  Math.abs(cents) >= 100_000
    ? (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
    : (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });

/** '$18.7K' on the axis of a chart. */
export const shortDollars = (value: number): string =>
  value.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    notation: 'compact',
    minimumFractionDigits: 0,
    maximumFractionDigits: 1
  });

/** 'node-04': the first number neither a server nor a planned installation has. */
export function freeHostname(taken: string[]): string {
  for (let i = 1; ; i++) {
    const name = `node-${String(i).padStart(2, '0')}`;
    if (!taken.some((t) => t === name || t.startsWith(`Install ${name} `))) return name;
  }
}
