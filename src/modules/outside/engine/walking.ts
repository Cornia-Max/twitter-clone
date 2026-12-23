import { tryService } from '@/kernel/services';
import { clock } from '@/kernel/clock';
import { metresBetween } from './geo';
import { currentPlace, homePlace, outside } from './state';
import type { Point, Spot } from './geo';

/* Buildings are solid. Everything here is in metres around a local origin. */

export type Ring = Point[];

interface Solid {
  rings: Ring[];
  box: [number, number, number, number];
}

const CELL = 24;
const RADIUS = 0.45;

function inside(rings: Ring[], [x, y]: Point): boolean {
  let odd = false;
  for (const ring of rings)
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) odd = !odd;
    }
  return odd;
}

/** Nearest point on any edge. */
function nearestEdge(rings: Ring[], [x, y]: Point): { at: Point; distance: number } {
  let best = { at: [x, y] as Point, distance: Infinity };
  for (const ring of rings)
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [ax, ay] = ring[j];
      const [bx, by] = ring[i];
      const dx = bx - ax;
      const dy = by - ay;
      const length = dx * dx + dy * dy;
      const t = length ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / length)) : 0;
      const at: Point = [ax + dx * t, ay + dy * t];
      const distance = Math.hypot(x - at[0], y - at[1]);
      if (distance < best.distance) best = { at, distance };
    }
  return best;
}

export class Obstacles {
  private cells = new Map<string, Solid[]>();
  private known = new Set<string>();
  size = 0;

  /** The same building arrives once per tile it touches; `key` keeps it single. */
  add(key: string, rings: Ring[]): void {
    if (this.known.has(key) || !rings[0]?.length) return;
    this.known.add(key);
    const xs = rings[0].map(([x]) => x);
    const ys = rings[0].map(([, y]) => y);
    const box: Solid['box'] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    const solid = { rings, box };
    for (let cx = Math.floor((box[0] - 1) / CELL); cx <= Math.floor((box[2] + 1) / CELL); cx++)
      for (let cy = Math.floor((box[1] - 1) / CELL); cy <= Math.floor((box[3] + 1) / CELL); cy++) {
        const cell = `${cx},${cy}`;
        const list = this.cells.get(cell);
        if (list) list.push(solid);
        else this.cells.set(cell, [solid]);
      }
    this.size++;
  }

  private near([x, y]: Point): Solid[] {
    return this.cells.get(`${Math.floor(x / CELL)},${Math.floor(y / CELL)}`) ?? [];
  }

  /** How far a point is inside a wall, with the way out. Null when there is room for a person. */
  private hit(at: Point, radius: number): { at: Point; distance: number; within: boolean } | null {
    let worst: { at: Point; distance: number; within: boolean } | null = null;
    for (const { rings, box } of this.near(at)) {
      if (
        at[0] < box[0] - radius ||
        at[0] > box[2] + radius ||
        at[1] < box[1] - radius ||
        at[1] > box[3] + radius
      )
        continue;
      const within = inside(rings, at);
      const edge = nearestEdge(rings, at);
      if (!within && edge.distance >= radius) continue;
      if (!worst || within || edge.distance < worst.distance) worst = { ...edge, within };
    }
    return worst;
  }

  blocked = (at: Point, radius = RADIUS): boolean => !!this.hit(at, radius);

  /** One step: walks, slides along walls, or stays. */
  step(from: Point, [dx, dy]: Point): Point {
    const wanted: Point = [from[0] + dx, from[1] + dy];
    if (!this.blocked(wanted)) return wanted;
    // Somebody who starts inside a building (it was drawn after they got there) is let out.
    if (this.blocked(from)) return this.free(from);
    const wall = this.hit(wanted, RADIUS);
    if (wall && !wall.within && wall.distance > 1e-6) {
      const [nx, ny] = [(wanted[0] - wall.at[0]) / wall.distance, (wanted[1] - wall.at[1]) / wall.distance];
      const pushed: Point = [wall.at[0] + nx * (RADIUS + 0.01), wall.at[1] + ny * (RADIUS + 0.01)];
      if (!this.blocked(pushed)) return pushed;
    }
    for (const slide of [
      [dx, 0],
      [0, dy]
    ] as Point[]) {
      const at: Point = [from[0] + slide[0], from[1] + slide[1]];
      if ((slide[0] || slide[1]) && !this.blocked(at)) return at;
    }
    return from;
  }

  /** The nearest spot with room to stand. */
  free(at: Point, reach = 90): Point {
    if (!this.blocked(at)) return at;
    for (let r = 0.5; r < reach; r += r < 8 ? 0.5 : 1.5)
      for (let i = 0; i < 24; i++) {
        const angle = (i / 24) * 2 * Math.PI;
        const candidate: Point = [at[0] + Math.sin(angle) * r, at[1] + Math.cos(angle) * r];
        if (!this.blocked(candidate, 0.9)) return candidate;
      }
    return at;
  }

  /** Is there an unobstructed straight line for a walker? */
  clear(a: Point, b: Point, radius = RADIUS): boolean {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const steps = Math.ceil(length / 0.6);
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      if (this.blocked([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], radius)) return false;
    }
    return true;
  }

  /** How far one sees from a point in a direction (radians clockwise from north) before a wall. */
  sight(from: Point, angle: number, reach: number): number {
    for (let d = 0.5; d < reach; d += 0.5)
      if (this.blocked([from[0] + Math.sin(angle) * d, from[1] + Math.cos(angle) * d], 0.3)) return d;
    return reach;
  }

  /** A walk around the buildings, straightened. Null when there is none within the area. */
  path(from: Point, goal: Point): Point[] | null {
    const start = this.free(from);
    const end = this.free(goal);
    if (this.clear(start, end)) return [end];
    const size = Math.max(1.5, Math.hypot(end[0] - start[0], end[1] - start[1]) / 130);
    const margin = 60;
    const min: Point = [Math.min(start[0], end[0]) - margin, Math.min(start[1], end[1]) - margin];
    const width = Math.ceil((Math.abs(end[0] - start[0]) + 2 * margin) / size);
    const height = Math.ceil((Math.abs(end[1] - start[1]) + 2 * margin) / size);
    const cellOf = ([x, y]: Point): number =>
      Math.min(width - 1, Math.max(0, Math.round((x - min[0]) / size))) +
      width * Math.min(height - 1, Math.max(0, Math.round((y - min[1]) / size)));
    const pointOf = (cell: number): Point => [
      min[0] + (cell % width) * size,
      min[1] + Math.floor(cell / width) * size
    ];
    const goalCell = cellOf(end);
    const [gx, gy] = [goalCell % width, Math.floor(goalCell / width)];
    const guess = (cell: number): number => {
      const dx = Math.abs((cell % width) - gx);
      const dy = Math.abs(Math.floor(cell / width) - gy);
      return Math.max(dx, dy) + 0.414 * Math.min(dx, dy);
    };
    const cost = new Float64Array(width * height).fill(Infinity);
    const came = new Int32Array(width * height).fill(-1);
    const open = new Heap();
    const first = cellOf(start);
    cost[first] = 0;
    open.push(first, guess(first));
    const solid = new Int8Array(width * height);
    const isSolid = (cell: number): boolean => {
      if (!solid[cell]) solid[cell] = this.blocked(pointOf(cell), 0.7) ? 1 : -1;
      return solid[cell] === 1;
    };
    for (let rounds = 0; open.size && rounds < 60_000; rounds++) {
      const cell = open.pop();
      if (cell === goalCell) break;
      const cx = cell % width;
      const cy = Math.floor(cell / width);
      for (let dx = -1; dx <= 1; dx++)
        for (let dy = -1; dy <= 1; dy++) {
          const nx = cx + dx;
          const ny = cy + dy;
          if ((!dx && !dy) || nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const next = nx + ny * width;
          if (next !== goalCell && isSolid(next)) continue;
          if (dx && dy && (isSolid(cx + dx + cy * width) || isSolid(cx + (cy + dy) * width))) continue;
          const spent = cost[cell] + (dx && dy ? 1.414 : 1);
          if (spent >= cost[next]) continue;
          cost[next] = spent;
          came[next] = cell;
          open.push(next, spent + guess(next));
        }
    }
    if (came[goalCell] < 0) return null;
    const cells: Point[] = [end];
    for (let cell = came[goalCell]; cell >= 0 && cell !== first; cell = came[cell]) cells.push(pointOf(cell));
    cells.reverse();
    const straight: Point[] = [];
    let at = start;
    for (let i = 0; i < cells.length;) {
      let far = i;
      while (far + 1 < cells.length && this.clear(at, cells[far + 1], 0.5)) far++;
      straight.push(cells[far]);
      at = cells[far];
      i = far + 1;
    }
    return straight;
  }
}

/** Binary heap of cells, cheapest first. */
class Heap {
  private items: [number, number][] = [];
  get size(): number {
    return this.items.length;
  }
  push(cell: number, priority: number): void {
    const { items } = this;
    let i = items.push([cell, priority]) - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (items[parent][1] <= items[i][1]) break;
      [items[parent], items[i]] = [items[i], items[parent]];
      i = parent;
    }
  }
  pop(): number {
    const { items } = this;
    const [top] = items[0];
    const last = items.pop()!;
    if (items.length) {
      items[0] = last;
      for (let i = 0; ;) {
        const left = 2 * i + 1;
        let small = i;
        if (left < items.length && items[left][1] < items[small][1]) small = left;
        if (left + 1 < items.length && items[left + 1][1] < items[small][1]) small = left + 1;
        if (small === i) break;
        [items[small], items[i]] = [items[i], items[small]];
        i = small;
      }
    }
    return top;
  }
}

/** The player's feet moved. They are at a named place until they are clearly away from it. */
/** Behind a locked door nobody takes a step outside. */
const locked = (): boolean => !!tryService('justice')?.held();

export function walkedTo(spot: Spot, heading: number): void {
  if (locked()) return;
  const place = currentPlace();
  const home = homePlace();
  outside.set((s) => {
    s.spot = { ...spot, heading };
    if (s.indoors) {
      s.indoors = false;
      s.outSince = clock.now();
    }
    if (place.kind !== 'street' && metresBetween(place, spot) > 45) {
      s.place = {
        ...home,
        ...place,
        ...spot,
        id: 'street',
        name: 'Outdoors',
        kind: 'street',
        category: undefined,
        address: undefined
      };
      s.since = clock.now();
    } else if (s.place?.id === 'street') Object.assign(s.place, spot);
    if (metresBetween(home, spot) < 10 && s.place?.kind === 'street') {
      s.place = home;
      s.since = clock.now();
    }
  });
}

/** Through the front door, in or out. */
export function goIndoors(indoors: boolean): void {
  if (locked()) return;
  outside.set((s) => {
    s.indoors = indoors;
    if (indoors) {
      s.place = homePlace();
      s.spot = null;
    } else s.outSince = clock.now();
    s.since = clock.now();
  });
}
