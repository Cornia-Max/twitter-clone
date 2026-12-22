import { rng } from '@/kernel/rng';
import { flatArea, industrialTiles, middle, ringArea, tileOf, toMetres, within } from './tiles';
import type { Tile, TileFeature } from './tiles';
import type { GeoPlace } from '@/contracts/common';

/** A building or a free piece of ground that is really there. Whoever is in it stays unknown: only anonymous ones count. */
export interface Spot {
  key: string;
  lat: number;
  lon: number;
  /** Metres east and north of the middle. */
  outline: [number, number][];
  areaM2: number;
  street: string;
  number?: string;
  /** Metres to the nearest homes. */
  homesM: number;
  zone: 'industrial' | 'commercial' | 'other';
  land: boolean;
}

type Ring = [number, number][];

const ringsOf = (features: TileFeature[] = [], wanted: (class_: string) => boolean): Ring[] =>
  features.filter(({ tags }) => wanted(String(tags.class))).flatMap(({ shapes }) => shapes);
const metres = (a: [number, number], b: [number, number]): number => {
  const east = 111_320 * Math.cos((a[1] * Math.PI) / 180);
  return Math.hypot((a[0] - b[0]) * east, (a[1] - b[1]) * 110_574);
};
/** Distance of a point to a line, metres. */
function toLine(point: [number, number], line: Ring): number {
  const flat = toMetres(line, { lon: point[0], lat: point[1] });
  let least = Infinity;
  for (let i = 0; i < flat.length; i++) {
    const [ax, ay] = flat[i];
    const [bx, by] = flat[Math.min(i + 1, flat.length - 1)];
    const length = (bx - ax) ** 2 + (by - ay) ** 2;
    const t = length ? Math.min(1, Math.max(0, -(ax * (bx - ax) + ay * (by - ay)) / length)) : 0;
    least = Math.min(least, Math.hypot(ax + t * (bx - ax), ay + t * (by - ay)));
  }
  return least;
}

/** Junction names and motorways are no address. */
const ROADS = new Set([
  'minor',
  'service',
  'tertiary',
  'secondary',
  'primary',
  'trunk',
  'street',
  'residential'
]);
function addressAt(point: [number, number], tile: Tile): { street: string; number?: string } {
  let street = '';
  let least = 220;
  for (const { tags, shapes } of tile.transportation_name ?? []) {
    const name = String(tags['name:latin'] ?? tags.name ?? '');
    if (!name || !ROADS.has(String(tags.class)) || tags.subclass === 'junction') continue;
    for (const line of shapes) {
      const away = toLine(point, line) * (tags.class === 'service' ? 1.6 : 1);
      if (away < least) [least, street] = [away, name];
    }
  }
  let number: string | undefined;
  let near = 45;
  for (const { tags, shapes } of tile.housenumber ?? [])
    for (const [at] of shapes) {
      const away = metres(point, at);
      if (away < near) [near, number] = [away, String(tags.housenumber).split(/[;,]/)[0]];
    }
  return { street, number };
}

/** Everything in one tile that could be offered as a hall, a yard or a plot. */
export function spotsIn(tile: Tile, x: number, y: number, seed: string): Spot[] {
  const industrial = ringsOf(tile.landuse, (c) => c === 'industrial');
  const commercial = ringsOf(tile.landuse, (c) => c === 'commercial' || c === 'retail');
  const closed = ringsOf(
    tile.landuse,
    (c) => !['industrial', 'commercial', 'retail', 'garages', 'railway'].includes(c)
  );
  const named = (tile.poi ?? []).flatMap(({ shapes }) => shapes.flat());
  // Outer rings turn clockwise once north is up; courtyards turn the other way.
  const buildings = (tile.building ?? [])
    .flatMap(({ shapes }) => shapes)
    .map((ring) => ({ ring, area: -ringArea(ring), mid: middle(ring) }))
    .filter(({ area }) => area > 20);
  const zoneOf = (point: [number, number]): Spot['zone'] =>
    industrial.some((ring) => within(point, ring))
      ? 'industrial'
      : commercial.some((ring) => within(point, ring))
        ? 'commercial'
        : 'other';
  const houses = buildings
    .filter(({ area, mid }) => area < 260 && zoneOf(mid) === 'other')
    .map(({ mid }) => mid);
  const homesFrom = (point: [number, number]): number =>
    Math.round(
      Math.max(
        12,
        houses.reduce((least, house) => Math.min(least, metres(point, house)), 900)
      )
    );

  const halls = buildings
    .filter(({ area, ring, mid }) => {
      if (area < 550 || area > 45_000 || ring.length > 60) return false;
      const own = tileOf(mid[1], mid[0], 14);
      if (own.x !== x || own.y !== y) return false;
      if (closed.some((r) => within(mid, r)) || named.some((poi) => within(poi, ring))) return false;
      return zoneOf(mid) !== 'other';
    })
    .map(({ ring, area, mid }): Spot => {
      const place = { lon: mid[0], lat: mid[1] };
      return {
        key: `${mid[1].toFixed(5)},${mid[0].toFixed(5)}`,
        ...place,
        outline: toMetres(ring, place).map(([e, n]) => [Math.round(e * 10) / 10, Math.round(n * 10) / 10]),
        areaM2: Math.round(area),
        ...addressAt(mid, tile),
        homesM: homesFrom(mid),
        zone: zoneOf(mid),
        land: false
      };
    });

  const r = rng(`${seed}:${x}:${y}:plots`);
  const plots: Spot[] = [];
  for (const area of industrial) {
    if (Math.abs(ringArea(area)) < 6000) continue;
    const xs = area.map(([a]) => a);
    const ys = area.map(([, b]) => b);
    for (let i = 0; i < 14 && plots.length < 3; i++) {
      const mid: [number, number] = [
        r.float(Math.min(...xs), Math.max(...xs)),
        r.float(Math.min(...ys), Math.max(...ys))
      ];
      const own = tileOf(mid[1], mid[0], 14);
      if (own.x !== x || own.y !== y) continue;
      const [wide, deep, turn] = [r.int(38, 95), r.int(45, 130), r.float(0, Math.PI / 2)];
      const place = { lon: mid[0], lat: mid[1] };
      const outline = [
        [-wide / 2, -deep / 2],
        [wide / 2, -deep / 2],
        [wide / 2, deep / 2],
        [-wide / 2, deep / 2]
      ].map(([e, n]): [number, number] => [
        Math.round((e * Math.cos(turn) - n * Math.sin(turn)) * 10) / 10,
        Math.round((e * Math.sin(turn) + n * Math.cos(turn)) * 10) / 10
      ]);
      const yard = toMetres(area, place);
      if (!outline.every((corner) => within(corner, yard))) continue;
      const taken = buildings.some(({ ring }) => {
        if (metres(mid, middle(ring)) > 260) return false;
        const flat = toMetres(ring, place);
        return flat.some((point) => within(point, outline)) || outline.some((corner) => within(corner, flat));
      });
      const { street } = addressAt(mid, tile);
      if (taken || !street) continue;
      plots.push({
        key: `${mid[1].toFixed(5)},${mid[0].toFixed(5)}`,
        ...place,
        outline,
        areaM2: Math.round(Math.abs(flatArea(outline))),
        street,
        homesM: homesFrom(mid),
        zone: 'industrial',
        land: true
      });
    }
  }
  return [...halls.filter(({ street }) => street), ...plots];
}

/** Real buildings and free ground around a place, one entry per outline. */
export async function spotsAround(place: Pick<GeoPlace, 'lat' | 'lon'>, seed: string): Promise<Spot[]> {
  const tiles = await industrialTiles(place);
  const all = tiles.flatMap(({ x, y, tile }) => spotsIn(tile, x, y, seed));
  return [...new Map(all.map((spot) => [spot.key, spot])).values()];
}

/** Bounding box of an outline, metres. */
export const extentOf = (outline: [number, number][]): { wide: number; deep: number } => ({
  wide: Math.max(...outline.map(([x]) => x)) - Math.min(...outline.map(([x]) => x)),
  deep: Math.max(...outline.map(([, y]) => y)) - Math.min(...outline.map(([, y]) => y))
});
