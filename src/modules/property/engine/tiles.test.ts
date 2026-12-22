import { describe, expect, it } from 'vitest';
import { spotsIn } from './footprint';
import { decodeTile, flatArea, ringArea, tileOf, within } from './tiles';
import type { Tile, TileFeature } from './tiles';

const M_LAT = 1 / 110_574;
const at = { lat: 40.8, lon: -73.9 };
const M_LON = 1 / (111_320 * Math.cos((at.lat * Math.PI) / 180));
/** A rectangle in metres around an offset, clockwise with north up as the tiles have it. */
const box = (east: number, north: number, wide: number, deep: number): [number, number][] =>
  [
    [-wide / 2, -deep / 2],
    [-wide / 2, deep / 2],
    [wide / 2, deep / 2],
    [wide / 2, -deep / 2]
  ].map(([x, y]) => [at.lon + (east + x) * M_LON, at.lat + (north + y) * M_LAT]);
const area = (ring: [number, number][], tags: TileFeature['tags'] = {}): TileFeature => ({
  type: 3,
  shapes: [ring],
  tags
});

const { x, y } = tileOf(at.lat, at.lon, 14);
const tile = (extra: Partial<Tile> = {}): Tile => ({
  landuse: [area(box(0, 0, 900, 900), { class: 'industrial' })],
  building: [area(box(0, 0, 60, 40)), area(box(200, 0, 50, 30)), area(box(0, 300, 12, 10))],
  transportation_name: [
    { type: 2, shapes: [box(0, 60, 400, 2)], tags: { class: 'minor', name: 'Dock Street' } }
  ],
  housenumber: [{ type: 1, shapes: [[[at.lon, at.lat + 25 * M_LAT]]], tags: { housenumber: '118' } }],
  poi: [],
  ...extra
});

describe('buildings from the map', () => {
  it('measures a footprint', () => {
    expect(Math.abs(ringArea(box(0, 0, 60, 40)))).toBeCloseTo(2400, 0);
    expect(
      flatArea([
        [0, 0],
        [10, 0],
        [10, 5],
        [0, 5]
      ])
    ).toBe(50);
    expect(
      within(
        [5, 2],
        [
          [0, 0],
          [10, 0],
          [10, 5],
          [0, 5]
        ]
      )
    ).toBe(true);
  });
  it('offers halls in industrial areas with street and number, not sheds', () => {
    const halls = spotsIn(tile(), x, y, 's').filter(({ land }) => !land);
    expect(halls.map(({ areaM2 }) => areaM2).sort()).toEqual([1500, 2400]);
    expect(halls.find(({ areaM2 }) => areaM2 === 2400)).toMatchObject({
      street: 'Dock Street',
      number: '118',
      zone: 'industrial'
    });
  });
  it('leaves out every building with a named occupant', () => {
    const halls = spotsIn(
      tile({ poi: [{ type: 1, shapes: [[[at.lon, at.lat]]], tags: { name: 'Real Company' } }] }),
      x,
      y,
      's'
    );
    expect(halls.some(({ areaM2, land }) => !land && areaM2 === 2400)).toBe(false);
  });
  it('puts plots only where nothing stands', () => {
    const plots = spotsIn(tile(), x, y, 's').filter(({ land }) => land);
    expect(plots.length).toBeGreaterThan(0);
    for (const plot of plots)
      expect(Math.hypot((plot.lon - at.lon) / M_LON, (plot.lat - at.lat) / M_LAT)).toBeGreaterThan(20);
  });
  it('reads a vector tile', () => {
    // One layer "a" with a point feature at 25,17 tagged class=x, written by hand after the specification.
    const feature = [0x12, 2, 0, 0, 0x18, 1, 0x22, 3, 9, 50, 34];
    const layer = [
      0x0a,
      1,
      97,
      0x12,
      feature.length,
      ...feature,
      0x1a,
      5,
      99,
      108,
      97,
      115,
      115,
      0x22,
      3,
      0x0a,
      1,
      120,
      0x28,
      0x80,
      0x20,
      0x78,
      2
    ];
    const [point] = decodeTile(new Uint8Array([0x1a, layer.length, ...layer]), 0, 0, 0, ['a']).a;
    expect(point.tags).toEqual({ class: 'x' });
    expect(point.shapes[0][0][0]).toBeCloseTo((25 / 4096) * 360 - 180, 6);
  });
});
