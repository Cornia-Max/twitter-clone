import { areaText } from './state';
import type { Rng } from '@/kernel/rng';
import type { CheckKind, Fault, Listing } from '@/contracts/property';

type Units = Parameters<typeof areaText>[1];
type Shape = Pick<Listing, 'kind' | 'footprintM2' | 'lotM2' | 'built' | 'powerKw'>;

const length = (metres: number, units: Units): string =>
  units === 'imperial' ? `${Math.round(metres * 3.281)} ft` : `${metres} m`;

/** What goes wrong with industrial property, how likely, what it costs per building, and which report finds it. */
const COMMON: {
  shows: CheckKind | 'visit';
  chance: (one: Shape, year: number) => number;
  text: (one: Shape, r: Rng, units: Units) => string;
  usd: (one: Shape, r: Rng) => number;
  days: [number, number];
}[] = [
  {
    shows: 'structure',
    chance: ({ built = 2010 }, year) => Math.min(0.6, (year - built) / 75),
    text: ({ footprintM2 }, r, units) =>
      `The roof leaks on about ${areaText(footprintM2 * r.float(0.1, 0.4), units)} and the insulation there is wet`,
    usd: ({ footprintM2 }, r) => footprintM2 * r.float(18, 60),
    days: [8, 25]
  },
  {
    shows: 'structure',
    chance: () => 0.26,
    text: (_, r, units) => {
      const kn = r.int(7, 11) / 2;
      return units === 'imperial'
        ? `The slab carries only ${Math.round(kn * 20.885)} pounds per square foot, racks and batteries need 250`
        : `The slab carries only ${kn} kN/m², racks and batteries need 12`;
    },
    usd: ({ footprintM2 }, r) => 24_000 + footprintM2 * r.float(20, 48),
    days: [14, 30]
  },
  {
    shows: 'structure',
    chance: ({ built = 2010 }) => (built < 1986 ? 0.55 : 0.03),
    text: () => 'Asbestos in the cladding and around old pipes',
    usd: ({ footprintM2 }, r) => 15_000 + footprintM2 * r.float(25, 70),
    days: [15, 45]
  },
  {
    shows: 'structure',
    chance: () => 0.2,
    text: () => 'The sprinkler main fails its pressure test',
    usd: (_, r) => r.float(18_000, 65_000),
    days: [5, 18]
  },
  {
    shows: 'soil',
    chance: ({ built = 1990, kind }) => (kind === 'land' ? 0.34 : built < 1990 ? 0.38 : 0.12),
    text: (_, r) =>
      r.pick([
        'Solvents in the groundwater from an earlier user',
        'Diesel in the soil around a buried tank nobody registered',
        'Lead and slag in the fill under the yard'
      ]),
    usd: ({ lotM2 }, r) => 40_000 + lotM2 * r.float(9, 55),
    days: [30, 110]
  },
  {
    shows: 'soil',
    chance: ({ kind }) => (kind === 'land' ? 0.36 : 0.08),
    text: (_, r, units) => `Soft clay down to ${length(r.int(4, 12), units)}, heavy machines need piles`,
    usd: ({ lotM2 }, r) => 60_000 + lotM2 * r.float(14, 40),
    days: [15, 40]
  },
  {
    shows: 'survey',
    chance: () => 0.22,
    text: (_, r, units) =>
      `The fence stands ${length(r.int(6, 34) / 10, units)} on the neighbour's ground, and part of the yard with it`,
    usd: (_, r) => r.float(12_000, 48_000),
    days: [5, 25]
  },
  {
    shows: 'survey',
    chance: () => 0.24,
    text: (_, r, units) =>
      `The floor lies ${units === 'imperial' ? `${r.int(1, 7) * 4} inches` : `${r.int(1, 7) * 10} cm`} below the level of the flood that is expected once in a hundred years`,
    usd: ({ footprintM2 }, r) => 30_000 + footprintM2 * r.float(12, 34),
    days: [8, 30]
  },
  {
    shows: 'title',
    chance: () => 0.17,
    text: (_, r) =>
      r.pick([
        'An old mortgage was paid off but never struck from the register',
        'A contractor registered a claim over an unpaid bill',
        'One of three heirs has not agreed to the sale'
      ]),
    usd: (_, r) => r.float(8000, 42_000),
    days: [10, 60]
  },
  {
    shows: 'title',
    chance: () => 0.16,
    text: () => 'The neighbour has the right to drive across the yard, day and night',
    usd: (_, r) => r.float(15_000, 70_000),
    days: [0, 10]
  },
  {
    shows: 'visit',
    chance: () => 0.3,
    text: (_, r) =>
      r.pick([
        'Pallets of somebody else\u2019s goods fill a third of the hall',
        'Truck brakes and a night shift next door until two in the morning',
        'Rust runs down two columns by the dock',
        'Copper has been stolen from the switch room'
      ]),
    usd: (_, r) => r.float(4000, 30_000),
    days: [2, 12]
  }
];

export function faultsOf(
  one: Shape,
  realKw: number,
  r: Rng,
  year: number,
  id: string,
  units: Units
): Fault[] {
  const found = COMMON.filter(({ chance }) => r.chance(chance(one, year)))
    .filter(({ shows }) => one.kind !== 'land' || (shows !== 'structure' && shows !== 'visit'))
    .slice(0, 5)
    .map((fault, i): Fault => ({
      id: `${id}:f${i}`,
      shows: fault.shows,
      text: fault.text(one, r, units),
      costUsd: Math.round(fault.usd(one, r) / 500) * 500,
      days: r.int(...fault.days)
    }));
  if (realKw < one.powerKw * 0.92)
    found.push({
      id: `${id}:kw`,
      shows: 'grid',
      text: `The utility allows ${realKw} kW at this meter, not ${one.powerKw} kW as advertised`,
      costUsd: Math.round((one.powerKw - realKw) * 160),
      days: 0
    });
  return found;
}
