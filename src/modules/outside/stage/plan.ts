import { rng } from '@/kernel/rng';
import { reachable, walkGrid } from './path';
import type { PlaceKind } from '@/contracts/outside';
import type { Rng } from '@/kernel/rng';
import type { Spot } from './types';

/**
 * What a room is made of, in metres, without any drawing: x to the right, z towards the viewer, y up, the origin in the
 * middle of the floor. The back wall lies at -z, the left wall at -x; the two near walls are cut away. An angle of 0
 * looks along +z, a quarter turn along +x.
 */
export type Wall = 'back' | 'left' | 'front' | 'right';

export const FACE: Record<Wall, number> = { back: 0, left: Math.PI / 2, front: Math.PI, right: -Math.PI / 2 };

export type FloorMaterial =
  | 'oak'
  | 'walnut'
  | 'herringbone'
  | 'concrete'
  | 'terrazzo'
  | 'marble'
  | 'carpet'
  | 'tile'
  | 'raised'
  | 'paving';

export type WallMaterial = 'plaster' | 'brick' | 'concrete' | 'panel' | 'wainscot' | 'tile' | 'metal';

/** Colours and materials that belong together in one room. */
export interface Style {
  floor: FloorMaterial;
  floorTint: string;
  wall: WallMaterial;
  wallTint: string;
  /** One wall may be different. */
  accentWall?: { wall: Wall; material: WallMaterial; tint: string };
  wood: string;
  metal: string;
  fabric: string;
  fabric2: string;
  accent: string;
  stone: string;
  lampWarmth: number;
  /** It drives, rolls or flies: no skirting, no window sills, no heating under them. */
  vehicle?: boolean;
}

export interface Opening {
  wall: Wall;
  kind: 'window' | 'door' | 'glazing' | 'shopfront' | 'lift' | 'arch';
  /** Centre along the wall: x on back and front walls, z on side walls. */
  at: number;
  width: number;
  sill: number;
  head: number;
  /** Panes across and down. */
  panes: [number, number];
  /** Curtains, blinds or nothing. */
  dress?: 'curtain' | 'blind';
}

export interface Item {
  kind: string;
  x: number;
  z: number;
  /** Height of its underside above the floor. */
  y: number;
  rot: number;
  w: number;
  d: number;
  h: number;
  /** Any number: the furniture maker picks shape details from it. */
  variant: number;
  tint?: string;
  text?: string;
  /** Blocks the way. */
  solid: boolean;
  /** Seats may slide a little under the table they belong to. */
  under?: number;
  /** Tapping it means this spot. */
  spotId?: string;
}

export interface SpotPlace extends Spot {
  x: number;
  z: number;
  face: number;
  /** Height of the seat; absent for somebody who stands. */
  seat?: number;
  /** Height of the table or counter in front, where hands rest. */
  top?: number;
  /** What to look at when nobody talks. */
  look?: [number, number, number];
  /** Where one stands before sitting down, and where paths end. */
  from: [number, number];
}

export interface Bay {
  x: number;
  z: number;
  rot: number;
}

export interface Plan {
  kind: PlaceKind;
  seed: string;
  w: number;
  d: number;
  h: number;
  outdoor: boolean;
  /** Compass direction the back wall lies in, in degrees. */
  heading: number;
  /** Side angle of the camera away from straight on, in degrees: 45 looks into the corner. */
  view: number;
  style: Style;
  openings: Opening[];
  items: Item[];
  spots: SpotPlace[];
  bays: Bay[];
  description: string;
}

type ItemOptions = Partial<
  Pick<Item, 'y' | 'variant' | 'tint' | 'text' | 'solid' | 'under' | 'spotId'> & {
    /** Keep clear in front, for whoever uses it. */
    clear: number;
  }
>;
type SpotOptions = Partial<Pick<SpotPlace, 'seat' | 'top' | 'look' | 'role'>> & { from?: [number, number] };

const facing = (rot: number): [number, number] => [Math.sin(rot), Math.cos(rot)];

/** Half extents of a rotated footprint along x and z. */
export function halfExtents(item: Pick<Item, 'w' | 'd' | 'rot'>): [number, number] {
  const c = Math.abs(Math.cos(item.rot));
  const s = Math.abs(Math.sin(item.rot));
  return [(item.w * c + item.d * s) / 2, (item.w * s + item.d * c) / 2];
}

/** How deep two footprints lie in each other, 0 when they do not touch. */
export function overlap(a: Item, b: Item): number {
  const [ax, az] = halfExtents(a);
  const [bx, bz] = halfExtents(b);
  const x = ax + bx - Math.abs(a.x - b.x);
  const z = az + bz - Math.abs(a.z - b.z);
  return x > 0 && z > 0 ? Math.min(x, z) : 0;
}

const apartInHeight = (a: Item, b: Item): boolean => a.y >= b.y + b.h - 0.01 || b.y >= a.y + a.h - 0.01;

/** Whether two things stand in each other. A chair may be pushed a hand's breadth under its table. */
export function collides(a: Item, b: Item): boolean {
  if (apartInHeight(a, b) || Math.min(a.h, b.h) < 0.03) return false;
  return overlap(a, b) > Math.max(a.under ?? 0, b.under ?? 0) + 0.012;
}

/** Collects the furniture and the named places of one room and refuses what does not fit. */
export class Planner {
  readonly items: Item[] = [];
  readonly spots: SpotPlace[] = [];
  readonly openings: Opening[] = [];
  readonly bays: Bay[] = [];
  outdoor = false;
  view = 45;
  /** Set when something that has to be there does not fit: this attempt is thrown away. */
  failed = false;
  private readonly keepClear: Item[] = [];

  constructor(
    readonly r: Rng,
    public w: number,
    public d: number,
    public h: number,
    public style: Style
  ) {}

  /** Length of a wall. */
  span(wall: Wall): number {
    return wall === 'back' || wall === 'front' ? this.w : this.d;
  }

  open(opening: Omit<Opening, 'panes'> & { panes?: [number, number] }): void {
    this.openings.push({ panes: [1, 1], ...opening });
  }

  /** The point `out` metres into the room from a wall, `at` along it. */
  wallPoint(wall: Wall, at: number, out: number): [number, number] {
    if (wall === 'back') return [at, -this.d / 2 + out];
    if (wall === 'front') return [at, this.d / 2 - out];
    if (wall === 'left') return [-this.w / 2 + out, at];
    return [this.w / 2 - out, at];
  }

  private make(
    kind: string,
    x: number,
    z: number,
    rot: number,
    size: [number, number, number],
    o: ItemOptions
  ): Item {
    const [w, d, h] = size;
    return {
      kind,
      x,
      z,
      rot,
      w,
      d,
      h,
      y: o.y ?? 0,
      variant: o.variant ?? this.r.int(0, 9999),
      tint: o.tint,
      text: o.text,
      solid: o.solid ?? (o.y ?? 0) < 1.7,
      under: o.under,
      spotId: o.spotId
    };
  }

  /** Whether the thing stands inside the room without touching anything. */
  private fits(item: Item): boolean {
    const [hx, hz] = halfExtents(item);
    const inside = Math.abs(item.x) + hx <= this.w / 2 + 0.011 && Math.abs(item.z) + hz <= this.d / 2 + 0.011;
    return inside && !this.items.some((other) => other.solid === item.solid && collides(item, other));
  }

  /** Puts something down if there is room for it. Nice to have: nothing happens when there is not. */
  add(
    kind: string,
    x: number,
    z: number,
    rot: number,
    size: [number, number, number],
    o: ItemOptions = {}
  ): Item | null {
    const item = this.make(kind, x, z, rot, size, o);
    if (!this.fits(item)) return null;
    if (item.solid && this.keepClear.some((zone) => collides(item, zone))) return null;
    if (o.clear) {
      const [fx, fz] = facing(rot);
      const out = (size[1] + o.clear) / 2;
      const zone = this.make(kind, x + fx * out, z + fz * out, rot, [size[0], o.clear, 2], { solid: false });
      if (this.items.some((other) => other.solid && collides(zone, other))) return null;
      this.keepClear.push(zone);
    }
    this.items.push(item);
    return item;
  }

  /** The room makes no sense without it. */
  must(...args: Parameters<Planner['add']>): Item {
    const item = this.add(...args);
    if (item) return item;
    this.failed = true;
    return this.make(...(args as [string, number, number, number, [number, number, number]]), {});
  }

  /** Against a wall, looking into the room. */
  against(
    wall: Wall,
    at: number,
    kind: string,
    size: [number, number, number],
    o: ItemOptions & { gap?: number } = {}
  ): Item | null {
    const [x, z] = this.wallPoint(wall, at, size[1] / 2 + (o.gap ?? 0.01));
    return this.add(kind, x, z, FACE[wall], size, o);
  }

  /** Hung on a wall unless a window or door is in the way. */
  hang(
    wall: Wall,
    at: number,
    y: number,
    kind: string,
    size: [number, number, number],
    o: ItemOptions = {}
  ): Item | null {
    const blocked = this.openings.some(
      (hole) =>
        hole.wall === wall &&
        Math.abs(hole.at - at) < (hole.width + size[0]) / 2 + 0.08 &&
        y < hole.head + 0.05 &&
        y + size[2] > hole.sill - 0.05
    );
    if (blocked || Math.abs(at) + size[0] / 2 > this.span(wall) / 2 - 0.05) return null;
    return this.against(wall, at, kind, size, { y, solid: false, gap: 0.004, ...o });
  }

  /** Something small on top of something else, in the coordinates of its carrier. */
  on(
    carrier: Item,
    dx: number,
    dz: number,
    kind: string,
    size: [number, number, number],
    o: ItemOptions & { turn?: number } = {}
  ): Item {
    const c = Math.cos(carrier.rot);
    const s = Math.sin(carrier.rot);
    const item = this.make(
      kind,
      carrier.x + dx * c + dz * s,
      carrier.z - dx * s + dz * c,
      carrier.rot + (o.turn ?? 0),
      size,
      { ...o, y: o.y ?? carrier.y + carrier.h, solid: false }
    );
    this.items.push(item);
    return item;
  }

  spot(
    id: string,
    label: string,
    kind: Spot['kind'],
    x: number,
    z: number,
    face: number,
    o: SpotOptions = {}
  ): SpotPlace {
    const { from, role, ...rest } = o;
    const place: SpotPlace = {
      id,
      label,
      kind,
      ...(role && { role }),
      x,
      z,
      face,
      ...rest,
      from: from ?? [Number.NaN, 0]
    };
    this.spots.push(place);
    return place;
  }

  /** A chair and the person's place on it. `null` when it does not fit. */
  seat(
    id: string,
    label: string,
    chair: string,
    x: number,
    z: number,
    face: number,
    o: SpotOptions & ItemOptions & { size?: [number, number, number]; must?: boolean } = {}
  ): SpotPlace | null {
    const { size = [0.48, 0.5, 0.84], must, role, seat = 0.46, top, look, from, ...itemOptions } = o;
    const item = this.add(chair, x, z, face, size, { under: 0.3, spotId: id, ...itemOptions });
    if (!item) {
      if (must) this.failed = true;
      return null;
    }
    return this.spot(id, label, 'seat', x, z, face, { role, seat, top, look, from });
  }

  /** The way in and out, on a wall. */
  door(wall: Wall, at: number, o: Partial<Opening> = {}): void {
    const width = o.width ?? 0.95;
    this.open({ wall, kind: 'door', at, width, sill: 0, head: 2.1, ...o });
    const [x, z] = this.wallPoint(wall, at, 0.55);
    this.keepClear.push(this.make('door', x, z, FACE[wall], [width + 0.2, 1.1, 2], { solid: false }));
    this.spot('door', 'the door', 'door', x, z, FACE[wall] + Math.PI, { from: [x, z] });
  }

  /** Nothing solid may stand here. */
  reserve(x: number, z: number, w: number, d: number): void {
    this.keepClear.push(this.make('way', x, z, 0, [w, d, 2], { solid: false }));
  }
}

/** Swaps the two walls one sees, which doubles the number of different rooms. */
function transpose(plan: Plan): void {
  const turn = (rot: number): number => Math.PI / 2 - rot;
  const swap: Record<Wall, Wall> = { back: 'left', left: 'back', front: 'right', right: 'front' };
  [plan.w, plan.d] = [plan.d, plan.w];
  plan.view = 90 - plan.view;
  for (const hole of plan.openings) hole.wall = swap[hole.wall];
  if (plan.style.accentWall) plan.style.accentWall.wall = swap[plan.style.accentWall.wall];
  for (const thing of [...plan.items, ...plan.bays]) {
    [thing.x, thing.z] = [thing.z, thing.x];
    thing.rot = turn(thing.rot);
  }
  for (const spot of plan.spots) {
    [spot.x, spot.z] = [spot.z, spot.x];
    spot.face = turn(spot.face);
    spot.from = [spot.from[1], spot.from[0]];
    if (spot.look) spot.look = [spot.look[2], spot.look[1], spot.look[0]];
  }
}

/** Finds the free floor next to every place that can really be walked to from the door. */
function connect(plan: Plan): boolean {
  const grid = walkGrid(plan);
  const door = plan.spots.find((spot) => spot.kind === 'door');
  if (!door) return false;
  const free = reachable(grid, door.x, door.z);
  if (!free) return false;
  for (const spot of plan.spots) {
    const [fx, fz] = facing(spot.face);
    const explicit = !Number.isNaN(spot.from[0]);
    const wish: [number, number] = !explicit
      ? spot.seat
        ? [spot.x + fz * 0.5, spot.z - fx * 0.5]
        : [spot.x, spot.z]
      : spot.from;
    const found = free.nearest(wish[0], wish[1], spot.x, spot.z, explicit ? 2 : spot.seat ? 1.15 : 0.6);
    if (!found) return false;
    spot.from = found;
    if (!spot.seat) [spot.x, spot.z] = found;
  }
  return true;
}

export type Draw = (r: Rng, options: { racks: number }) => { planner: Planner; describe: string };

/** Draws until a room holds together: everything that belongs there fits and can be walked to. */
export function plan(kind: PlaceKind, seed: string, draw: Draw, racks = 0): Plan {
  let last: Plan | undefined;
  for (let attempt = 0; attempt < 60; attempt++) {
    const r = rng(`stage:${kind}:${seed}:${attempt}`);
    const { planner, describe } = draw(r, { racks });
    const { w, d, h, outdoor, view, style, openings, items, spots, bays } = planner;
    const result: Plan = {
      kind,
      seed,
      w,
      d,
      h,
      outdoor,
      heading: 180 + r.float(-50, 50),
      view,
      style: { ...style, accentWall: style.accentWall && { ...style.accentWall } },
      openings,
      items,
      spots,
      bays,
      description: describe
    };
    last = result;
    if (planner.failed || !connect(result)) continue;
    if (r.chance(0.5)) transpose(result);
    return result;
  }
  return last!;
}
