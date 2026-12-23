import { rng } from '@/kernel/rng';
import type { Feeder } from '@/contracts/compute';
import type { GeoPlace } from '@/contracts/common';
import type { GridStudy } from '@/contracts/property';

/*
 * What a utility says to somebody who wants a lot of power. Lead times: pad-mounted transformers 30 to 65 weeks, medium
 * voltage switchgear 52 to 80 weeks, power transformers 128 weeks (Wood Mackenzie 2025, contractors' lists 2026).
 */

const KV: Record<string, number> = { US: 13.8, CA: 13.8, JM: 24, GB: 11, DE: 10, FR: 20, AU: 11 };

/** The line a building hangs on. Nobody publishes these for a street: a sensible one, always the same for a place. */
export function feederAt(place: GeoPlace, street: string, utility: { id: string; name: string }): Feeder {
  // Everybody within about 1.5 km shares a line.
  const cell = `${(Math.round(place.lat / 0.014) * 0.014).toFixed(3)},${(Math.round(place.lon / 0.018) * 0.018).toFixed(3)}`;
  const r = rng(`feeder:${cell}`);
  const kv = KV[place.countryCode.toUpperCase()] ?? 11;
  const limitKw = Math.round((kv * 1.73 * r.pick([300, 400, 400, 560]) * 0.95) / 50) * 50;
  const number = r.int(2, 14);
  // '2nd Street' stays whole: '2nd' alone is no name.
  const area =
    (/^\d/.test(street)
      ? street
      : street.replace(/\b(street|road|avenue|boulevard|lane|drive|st|rd|ave)\b\.?/gi, '')
    ).trim() || place.city;
  return {
    id: `feeder:${cell}`,
    name: `${area} ${number}`,
    substation: {
      name: `${area} substation`,
      lat: place.lat + r.float(-0.012, 0.012),
      lon: place.lon + r.float(-0.015, 0.015),
      km: Math.round(r.float(0.7, 4.6) * 10) / 10
    },
    utilityId: utility.id,
    utility: utility.name,
    kv,
    limitKw,
    othersKw: Math.round((limitKw * r.float(0.55, 0.84)) / 10) * 10,
    homes: r.int(6, 34) * 100,
    ...(r.chance(0.6) && {
      sensitive: r.pick([
        'a clinic with an old generator',
        'a dialysis centre',
        'a pumping station',
        'a primary school',
        'a cold store'
      ])
    })
  };
}

/** Transformer lead times, weeks. */
export function transformerWeeks(kva: number, seed = ''): number {
  const r = rng(`transformer:${seed}:${kva}`);
  const [low, high] = kva <= 500 ? [18, 34] : kva <= 2500 ? [30, 58] : kva <= 10_000 ? [52, 80] : [110, 140];
  return Math.round(low + (high - low) * r.next());
}

/** What can be had in this street, what has to be built for the rest, what it costs and how long it takes. */
export function study(
  feeder: Feeder,
  input: {
    id: string;
    kw: number;
    contractKw: number;
    transformerKva: number;
    secondFeeder: boolean;
    ownTransformer: boolean;
    /** Wages against the big markets. */
    level: number;
  }
): Pick<GridStudy, 'nowKw' | 'offeredKw' | 'works' | 'costCents' | 'weeks'> {
  const { id, kw, contractKw, transformerKva, secondFeeder, ownTransformer, level } = input;
  // Planners keep a tenth of every line for faults next door.
  const spare = Math.max(0, feeder.limitKw * 0.9 - feeder.othersKw);
  const existing = transformerKva * 0.95;
  const nowKw = Math.round(Math.max(contractKw, Math.min(existing, contractKw + spare)) / 10) * 10;
  const works: GridStudy['works'] = [];
  const add = (title: string, usd: number, weeks: number, why: string): void =>
    void works.push({ title, costCents: Math.round((usd * level) / 100) * 10_000, weeks, why });
  if (kw > existing) {
    const kva = Math.ceil((kw * 1.05) / 0.95 / 100) * 100;
    if (ownTransformer)
      add(
        `Test and connect your own ${kva.toLocaleString('en-US')} kVA transformer`,
        9000 + kva * 6,
        5,
        'Delivered by you, checked by us'
      );
    else
      add(
        `Transformer, ${kva.toLocaleString('en-US')} kVA`,
        14_000 + kva * 68,
        transformerWeeks(kva, id),
        'Factory lead time'
      );
  }
  const more = kw - contractKw;
  if (more > spare) {
    if (kw > feeder.limitKw * 0.8)
      add(
        `New bay and transformer at ${feeder.substation.name}`,
        2_400_000 + kw * 210,
        transformerWeeks(Math.max(11_000, kw), id),
        `${feeder.name} carries ${feeder.limitKw.toLocaleString('en-US')} kW in all`
      );
    add(
      `Stronger line from ${feeder.substation.name}, ${feeder.substation.km} km`,
      feeder.substation.km * 890_000,
      Math.round(22 + feeder.substation.km * 7),
      `${Math.round(feeder.othersKw).toLocaleString('en-US')} of ${feeder.limitKw.toLocaleString('en-US')} kW are used on a hot evening`
    );
  }
  if (secondFeeder)
    add(
      'Second feed from another substation',
      (feeder.substation.km + 1.4) * 760_000,
      Math.round(30 + feeder.substation.km * 6),
      'So that one fault does not reach you'
    );
  if (!works.length) add('New meter and contract', 2200, 3, 'No work on the network');
  return {
    nowKw,
    offeredKw: kw,
    works,
    costCents: works.reduce((sum, work) => sum + work.costCents, 0),
    // Different crews work side by side; the longest of them decides, plus switching on.
    weeks: Math.max(...works.map(({ weeks }) => weeks)) + (works.length > 1 ? 2 : 0)
  };
}
