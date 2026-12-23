import { describe, expect, it } from 'vitest';
import { canMake } from './render/furniture';
import { besidePerson, findPath, walkGrid } from './path';
import { collides, halfExtents } from './plan';
import { planOf, roomOf } from './rooms';
import type { PlaceKind } from '@/contracts/outside';

const KINDS: PlaceKind[] = [
  'home',
  'office',
  'datacenter',
  'bank',
  'court',
  'notary',
  'government',
  'cafe',
  'restaurant',
  'venue',
  'shop',
  'airport',
  'hotel',
  'street',
  'other'
];
const SEEDS = Array.from({ length: 40 }, (_, i) => `place-${i}`);

const ROOMS: [string, PlaceKind, string][] = [
  ...KINDS.map((kind): [string, PlaceKind, string] => [kind, kind, '']),
  ['the seat of a government', 'government', 'seat:'],
  ['a hearing', 'government', 'hearing:'],
  ['a cell', 'government', 'cell:'],
  ['a border', 'airport', 'on:border:'],
  ['a plane', 'other', 'on:plane:'],
  ['a train', 'other', 'on:train:'],
  ['a bus', 'other', 'on:bus:'],
  ['a cab', 'other', 'on:cab:'],
  ['a warehouse', 'other', 'property:'],
  ['a plot', 'other', 'plot:']
];

describe.each(ROOMS)('%s', (_, kind, what) => {
  const plans = SEEDS.map((seed) => planOf(kind, what + seed));

  it('is the same room for the same seed and a different one for another', () => {
    expect(roomOf(kind, 'a')).toEqual(structuredClone(roomOf(kind, 'a')));
    const looks = plans.map((p) => JSON.stringify([p.style, p.items.map((i) => [i.kind, i.variant])]));
    expect(new Set(looks).size).toBe(SEEDS.length);
  });

  it('names every spot once, has a door and somewhere for others to be', () => {
    for (const { spots } of plans) {
      expect(new Set(spots.map((s) => s.id)).size).toBe(spots.length);
      expect(new Set(spots.map((s) => s.label)).size).toBe(spots.length);
      expect(spots.filter((s) => s.kind === 'door')).toHaveLength(1);
      expect(spots.filter((s) => s.kind !== 'door' && s.kind !== 'object').length).toBeGreaterThanOrEqual(2);
    }
  });

  it('never puts furniture into furniture', () => {
    for (const { items, seed } of plans) {
      const things = items.filter((i) => i.solid);
      for (const [i, a] of things.entries())
        for (const b of things.slice(i + 1))
          expect(collides(a, b), `${seed}: ${a.kind} and ${b.kind}`).toBe(false);
    }
  });

  it('can be walked: from the door to every spot', () => {
    for (const p of plans) {
      const grid = walkGrid(p);
      const door = p.spots.find((s) => s.kind === 'door')!;
      for (const spot of p.spots) {
        const way = findPath(grid, [door.x, door.z], spot.from);
        expect(way, `${p.seed}: ${spot.id}`).not.toBeNull();
        const end = way!.at(-1)!;
        expect(Math.hypot(end[0] - spot.from[0], end[1] - spot.from[1])).toBeLessThan(0.2);
        expect(Math.hypot(spot.from[0] - spot.x, spot.from[1] - spot.z)).toBeLessThan(2.1);
      }
    }
  });
});

describe('walking', () => {
  const p = planOf('cafe', 'walk');
  const grid = walkGrid(p);

  it('stays on free floor', () => {
    const door = p.spots.find((s) => s.kind === 'door')!;
    const way = findPath(grid, [door.x, door.z], p.spots.find((s) => s.id === 'counter')!.from)!;
    for (let i = 1; i < way.length; i++)
      for (let t = 0; t <= 1; t += 0.05) {
        const x = way[i - 1][0] + (way[i][0] - way[i - 1][0]) * t;
        const z = way[i - 1][1] + (way[i][1] - way[i - 1][1]) * t;
        const c = Math.floor((x - grid.x0) / 0.125);
        const r = Math.floor((z - grid.z0) / 0.125);
        expect(grid.free[r * grid.cols + c]).toBe(1);
      }
  });

  it('ends in front of somebody at talking distance, not on top of them', () => {
    const door = p.spots.find((s) => s.kind === 'door')!;
    for (const spot of p.spots.filter((s) => s.kind === 'counter')) {
      const at = besidePerson(grid, [door.x, door.z], spot)!;
      const distance = Math.hypot(at[0] - spot.x, at[1] - spot.z);
      expect(distance).toBeGreaterThan(0.7);
      expect(distance).toBeLessThan(2.5);
    }
  });
});

it('talks to customers from their own side of the counter', () => {
  for (const kind of ['cafe', 'shop', 'bank', 'hotel', 'airport'] as const)
    for (const p of SEEDS.slice(0, 20).map((seed) => planOf(kind, seed))) {
      const grid = walkGrid(p);
      const door = p.spots.find((s) => s.kind === 'door')!;
      const staff = p.spots.filter((s) => s.kind === 'counter');
      for (const guest of p.spots.filter((s) => s.kind === 'stand' && s.top)) {
        const at = besidePerson(grid, door.from, guest)!;
        const nearest = Math.min(...staff.map((s) => Math.hypot(s.x - at[0], s.z - at[1])));
        const own = Math.hypot(guest.x - at[0], guest.z - at[1]);
        expect(nearest, `${kind} ${guest.id}`).toBeGreaterThan(Math.min(own, 0.9));
      }
    }
});

it('makes room for every machine of a data centre', () => {
  expect(planOf('datacenter', 'big', 40).bays.length).toBeGreaterThanOrEqual(40);
});

it('knows how to build everything it plans', () => {
  const missing = new Set(
    ROOMS.flatMap(([, kind, what]) =>
      SEEDS.flatMap((seed) => planOf(kind, what + seed).items.map((i) => i.kind))
    ).filter((kind) => !canMake(kind))
  );
  expect([...missing]).toEqual([]);
});

it('has a chair under everybody who sits in a vehicle, and one of them is the player', () => {
  for (const what of ['plane', 'train', 'bus', 'cab'])
    for (const p of SEEDS.map((seed) => planOf('other', `on:${what}:${seed}`))) {
      const chairs = p.items.filter(({ kind }) => kind === 'cabinSeats');
      for (const { id, x, z } of p.spots.filter((s) => s.seat)) {
        const under = chairs.some((c) => {
          const [hx, hz] = halfExtents(c);
          return Math.abs(c.x - x) < hx && Math.abs(c.z - z) < hz;
        });
        expect(under, `${what} ${id}`).toBe(true);
      }
      expect(p.spots.filter((s) => s.role === 'the player')).toHaveLength(1);
    }
});
