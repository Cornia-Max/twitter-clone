import { DAY, HOUR } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { SEVERITIES } from './impact';
import type { RegionSpec } from '../regions';
import type { Hazard } from '@/contracts/compute';
import type { Ms } from '@/contracts/common';

export type SimulatedKind = Exclude<Hazard['kind'], 'hardware_failure' | 'maintenance'>;
export const KINDS: SimulatedKind[] = [
  'storm',
  'hurricane',
  'flood',
  'heatwave',
  'winter_storm',
  'wildfire',
  'earthquake',
  'grid_failure',
  'fiber_cut',
  'cooling_failure'
];
/** Kinds the live feeds (NWS, NHC, USGS) report; those are not invented where the feeds are listening. */
export const WEATHER: SimulatedKind[] = [
  'storm',
  'hurricane',
  'flood',
  'heatwave',
  'winter_storm',
  'wildfire'
];

/** Cooling plant failures per facility and year that are noticed outside the plant room. */
const COOLING_PER_YEAR = 0.12;

/** Seasonal weight with a yearly mean of 1. `peak` is the day of the year, `width` how concentrated the season is. */
function season(day: number, peak: number, width: number): number {
  const angle = (2 * Math.PI * (day - peak)) / 365.25;
  const shape = (a: number): number => Math.exp(width * Math.cos(a));
  let mean = 0;
  for (let i = 0; i < 24; i++) mean += shape((2 * Math.PI * i) / 24) / 24;
  return shape(angle) / mean;
}
const dayOfYear = (at: Ms): number => (at - Date.UTC(new Date(at).getUTCFullYear(), 0, 1)) / DAY;

/** Expected number of events of a kind in a region on one day. */
export function dailyRate(region: RegionSpec, kind: SimulatedKind, at: Ms): number {
  const perYear = kind === 'cooling_failure' ? COOLING_PER_YEAR : (region.risk[kind] ?? 0);
  // South of the equator the year is turned around.
  const day = dayOfYear(at) + (region.lat < -5 ? 182.6 : 0);
  const weight = {
    storm: () => season(day, 185, 1.6),
    hurricane: () => season(day, 253, 7),
    flood: () => season(day, 200, 0.6),
    heatwave: () => season(day, 200, 5),
    winter_storm: () => season(day, 25, 5),
    wildfire: () => season(day, 245, 3),
    grid_failure: () => season(day, 200, 0.4),
    earthquake: () => 1,
    fiber_cut: () => season(day, 200, 0.5),
    cooling_failure: () => season(day, 200, 0.8)
  }[kind]();
  return (perYear * weight) / 365.25;
}

const DURATION: Record<SimulatedKind, [hours: number, spread: number]> = {
  storm: [5, 0.5],
  hurricane: [30, 0.4],
  flood: [30, 0.6],
  heatwave: [96, 0.4],
  winter_storm: [22, 0.5],
  wildfire: [90, 0.6],
  earthquake: [6, 0.6],
  grid_failure: [2, 0.9],
  fiber_cut: [6, 0.5],
  cooling_failure: [3, 0.6]
};

const TITLE: Record<SimulatedKind, [minor: string, moderate: string, severe: string, extreme: string]> = {
  storm: ['Thunderstorms', 'Strong thunderstorms', 'Severe thunderstorms', 'Destructive windstorm'],
  hurricane: ['Tropical storm', 'Category 1 hurricane', 'Category 3 hurricane', 'Category 4 hurricane'],
  flood: ['Localised flooding', 'Flooding', 'Major flooding', 'Catastrophic flooding'],
  heatwave: ['Hot spell', 'Heatwave', 'Extreme heat', 'Record heat'],
  winter_storm: ['Snow and ice', 'Winter storm', 'Severe winter storm', 'Crippling ice storm'],
  wildfire: ['Wildfire smoke', 'Wildfire', 'Fast-moving wildfire', 'Major wildfire'],
  earthquake: ['M 4.8 earthquake', 'M 5.6 earthquake', 'M 6.4 earthquake', 'M 7.2 earthquake'],
  grid_failure: ['Voltage sag', 'Power outage', 'Substation failure', 'Regional blackout'],
  fiber_cut: ['Fiber cut', 'Fiber cut', 'Major fiber cut', 'Multiple fiber cuts'],
  cooling_failure: ['Chiller fault', 'Cooling unit failure', 'Chilled water loss', 'Cooling plant failure']
};
const DETAIL: Record<SimulatedKind, string> = {
  storm: 'Lightning and gusts are tripping lines across the area.',
  hurricane: 'Hurricane-force winds, storm surge and heavy rain are reaching the area.',
  flood: 'Heavy rain has pushed rivers and storm drains over capacity.',
  heatwave: 'High temperatures push cooling plants and the grid towards their limits.',
  winter_storm: 'Snow, wind and ice accumulation are affecting roads and power lines.',
  wildfire: 'The utility may de-energise lines, and smoke is loading air filters.',
  earthquake: 'Shaking was felt across the area. Facilities are being inspected.',
  grid_failure: 'The utility reports a fault on the feed serving the area.',
  fiber_cut: 'A carrier reports damage to a cable on the main route; a splicing crew is on its way.',
  cooling_failure: 'A chilled water unit serving part of the data hall has failed.'
};
/** Infrastructure events belong to a facility, weather to a place. */
const IN_FACILITY: SimulatedKind[] = ['cooling_failure'];

export interface HazardDraft {
  key: string;
  kind: SimulatedKind;
  severity: Hazard['severity'];
  title: string;
  detail: string;
  startsAt: Ms;
  endsAt: Ms;
}

/** Everything that begins in a region on a UTC day. The same world, region and day always give the same list. */
export function hazardsOn(seed: string, region: RegionSpec, day: number): HazardDraft[] {
  const start = day * DAY;
  const out: HazardDraft[] = [];
  for (const kind of KINDS) {
    const r = rng(`${seed}:hazard:${region.id}:${kind}:${day}`);
    // One event of a kind per day at most; the rates are far below that.
    if (!r.chance(1 - Math.exp(-dailyRate(region, kind, start + DAY / 2)))) continue;
    const severity = r.weighted([
      { item: SEVERITIES[0], weight: 52 },
      { item: SEVERITIES[1], weight: 33 },
      { item: SEVERITIES[2], weight: 12.5 },
      { item: SEVERITIES[3], weight: 2.5 }
    ]);
    const level = SEVERITIES.indexOf(severity);
    const startsAt = start + Math.floor(r.next() * DAY);
    const [hours, spread] = DURATION[kind];
    const name = TITLE[kind][level];
    out.push({
      key: `${region.id}:${kind}:${day}`,
      kind,
      severity,
      title:
        region.kind === 'home' && IN_FACILITY.includes(kind)
          ? 'Air conditioner failure'
          : IN_FACILITY.includes(kind)
            ? `${name} in ${region.name}`
            : `${name} near ${region.city}`,
      detail:
        region.kind === 'home' && IN_FACILITY.includes(kind)
          ? 'The air conditioner of the room with the servers has stopped working.'
          : DETAIL[kind],
      startsAt,
      endsAt: startsAt + Math.round(hours * (0.6 + level * 0.35) * Math.exp(r.gauss(0, spread)) * HOUR)
    });
  }
  return out.sort((a, b) => a.startsAt - b.startsAt);
}
