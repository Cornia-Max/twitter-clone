import { halfExtents } from './plan';
import type { Plan } from './plan';

/** Walking: a grid over the floor, what can be reached on it, and the shortest natural way from here to there. */

const CELL = 0.125;
/** Half the width a person needs. */
const BODY = 0.18;

export interface Grid {
  cols: number;
  rows: number;
  x0: number;
  z0: number;
  free: Uint8Array;
}

export type Point = [number, number];

export function walkGrid(plan: Pick<Plan, 'w' | 'd' | 'items'>): Grid {
  const cols = Math.ceil(plan.w / CELL);
  const rows = Math.ceil(plan.d / CELL);
  const x0 = -plan.w / 2;
  const z0 = -plan.d / 2;
  const free = new Uint8Array(cols * rows).fill(1);
  const block = (left: number, right: number, back: number, front: number): void => {
    const c0 = Math.max(0, Math.ceil((left - x0) / CELL - 0.5));
    const c1 = Math.min(cols - 1, Math.floor((right - x0) / CELL - 0.5));
    const r0 = Math.max(0, Math.ceil((back - z0) / CELL - 0.5));
    const r1 = Math.min(rows - 1, Math.floor((front - z0) / CELL - 0.5));
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) free[r * cols + c] = 0;
  };
  for (let c = 0; c < cols; c++)
    for (let r = 0; r < rows; r++) {
      const x = (c + 0.5) * CELL;
      const z = (r + 0.5) * CELL;
      if (Math.min(x, plan.w - x, z, plan.d - z) < BODY) free[r * cols + c] = 0;
    }
  for (const item of plan.items) {
    if (!item.solid || item.y > 1.6) continue;
    const [hx, hz] = halfExtents(item);
    block(item.x - hx - BODY, item.x + hx + BODY, item.z - hz - BODY, item.z + hz + BODY);
  }
  return { cols, rows, x0, z0, free };
}

const centre = (grid: Grid, index: number): Point => [
  grid.x0 + ((index % grid.cols) + 0.5) * CELL,
  grid.z0 + (Math.floor(index / grid.cols) + 0.5) * CELL
];

/** The free cell closest to a point, or -1. */
export function cellNear(grid: Grid, x: number, z: number, within = 1.2, allowed = grid.free): number {
  const col = Math.floor((x - grid.x0) / CELL);
  const row = Math.floor((z - grid.z0) / CELL);
  const reach = Math.ceil(within / CELL);
  let best = -1;
  let bestAt = within * within;
  for (let r = Math.max(0, row - reach); r <= Math.min(grid.rows - 1, row + reach); r++)
    for (let c = Math.max(0, col - reach); c <= Math.min(grid.cols - 1, col + reach); c++) {
      const index = r * grid.cols + c;
      if (!allowed[index]) continue;
      const [cx, cz] = centre(grid, index);
      const distance = (cx - x) ** 2 + (cz - z) ** 2;
      if (distance < bestAt) [best, bestAt] = [index, distance];
    }
  return best;
}

const STEPS = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, Math.SQRT2],
  [1, -1, Math.SQRT2],
  [-1, 1, Math.SQRT2],
  [-1, -1, Math.SQRT2]
] as const;

function eachNeighbour(grid: Grid, index: number, visit: (next: number, cost: number) => void): void {
  const col = index % grid.cols;
  const row = Math.floor(index / grid.cols);
  for (const [dc, dr, cost] of STEPS) {
    const c = col + dc;
    const r = row + dr;
    if (c < 0 || r < 0 || c >= grid.cols || r >= grid.rows) continue;
    const next = r * grid.cols + c;
    if (!grid.free[next]) continue;
    if (dc && dr && !(grid.free[row * grid.cols + c] && grid.free[r * grid.cols + col])) continue;
    visit(next, cost);
  }
}

export interface Reach {
  /** The reachable floor closest to a wish, no further than `within` from the anchor. */
  nearest(x: number, z: number, anchorX: number, anchorZ: number, within: number): Point | null;
  /** Metres on foot to there, round whatever is in the way. */
  walk(to: Point): number;
}

export function reachable(grid: Grid, x: number, z: number): Reach | null {
  const start = cellNear(grid, x, z, 0.6);
  if (start < 0) return null;
  const far = new Float32Array(grid.free.length).fill(Infinity);
  const queue = [start];
  far[start] = 0;
  for (let i = 0; i < queue.length; i++)
    eachNeighbour(grid, queue[i], (next, step) => {
      const total = far[queue[i]] + step;
      if (total >= far[next] - 1e-3) return;
      far[next] = total;
      queue.push(next);
    });
  return {
    nearest(wishX, wishZ, anchorX, anchorZ, within) {
      let best: Point | null = null;
      let bestAt = Infinity;
      for (let i = 0; i < far.length; i++) {
        if (far[i] === Infinity) continue;
        const point = centre(grid, i);
        if (Math.hypot(point[0] - anchorX, point[1] - anchorZ) > within) continue;
        const distance = Math.hypot(point[0] - wishX, point[1] - wishZ);
        if (distance < bestAt) [best, bestAt] = [point, distance];
      }
      return best;
    },
    walk(to) {
      const cell = cellNear(grid, to[0], to[1], 0.6);
      return cell < 0 ? Infinity : far[cell] * CELL;
    }
  };
}

function clearLine(grid: Grid, a: Point, b: Point): boolean {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const steps = Math.ceil(length / (CELL / 2));
  for (let i = 0; i <= steps; i++) {
    const t = steps ? i / steps : 0;
    const c = Math.floor((a[0] + (b[0] - a[0]) * t - grid.x0) / CELL);
    const r = Math.floor((a[1] + (b[1] - a[1]) * t - grid.z0) / CELL);
    if (c < 0 || r < 0 || c >= grid.cols || r >= grid.rows || !grid.free[r * grid.cols + c]) return false;
  }
  return true;
}

/** Points to walk through, start and goal included; `null` when there is no way. */
export function findPath(grid: Grid, from: Point, to: Point): Point[] | null {
  const start = cellNear(grid, from[0], from[1], 1.6);
  const goal = cellNear(grid, to[0], to[1], 1.6);
  if (start < 0 || goal < 0) return null;
  const cost = new Float32Array(grid.free.length).fill(Infinity);
  const guess = new Float32Array(grid.free.length);
  const back = new Int32Array(grid.free.length).fill(-1);
  const closed = new Uint8Array(grid.free.length);
  const [gx, gz] = centre(grid, goal);
  const heap: number[] = [];
  const less = (a: number, b: number): boolean => guess[heap[a]] < guess[heap[b]];
  const swap = (a: number, b: number): void => void ([heap[a], heap[b]] = [heap[b], heap[a]]);
  const push = (index: number): void => {
    heap.push(index);
    for (let i = heap.length - 1; i > 0;) {
      const parent = (i - 1) >> 1;
      if (!less(i, parent)) break;
      swap(i, parent);
      i = parent;
    }
  };
  const pop = (): number => {
    const top = heap[0];
    const end = heap.pop()!;
    if (heap.length) {
      heap[0] = end;
      for (let i = 0; ;) {
        let small = i;
        for (const child of [2 * i + 1, 2 * i + 2])
          if (child < heap.length && less(child, small)) small = child;
        if (small === i) break;
        swap(i, small);
        i = small;
      }
    }
    return top;
  };
  cost[start] = 0;
  push(start);
  while (heap.length) {
    const at = pop();
    if (closed[at]) continue;
    closed[at] = 1;
    if (at === goal) break;
    eachNeighbour(grid, at, (next, step) => {
      const total = cost[at] + step;
      if (total >= cost[next]) return;
      cost[next] = total;
      back[next] = at;
      const [x, z] = centre(grid, next);
      guess[next] = total + Math.hypot(x - gx, z - gz) / CELL;
      push(next);
    });
  }
  if (start !== goal && back[goal] < 0) return null;
  const cells: Point[] = [];
  for (let at = goal; at >= 0; at = back[at]) cells.push(centre(grid, at));
  cells.reverse();

  const way: Point[] = [cells[0]];
  for (let i = 0; i < cells.length - 1;) {
    let far = cells.length - 1;
    while (far > i + 1 && !clearLine(grid, cells[i], cells[far])) far--;
    way.push(cells[far]);
    i = far;
  }
  return way;
}

export const pathLength = (way: Point[]): number =>
  way.slice(1).reduce((sum, [x, z], i) => sum + Math.hypot(x - way[i][0], z - way[i][1]), 0);

/**
 * Floor next to somebody, in front of them if possible, at talking distance,
 * and on the side one comes from: nobody walks round a counter to talk to a customer.
 */
export function besidePerson(
  grid: Grid,
  from: Point,
  person: { x: number; z: number; face: number },
  taken: Point[] = []
): Point | null {
  const reach = reachable(grid, from[0], from[1]);
  if (!reach) return null;
  let best: Point | null = null;
  let bestScore = Infinity;
  for (let i = 0; i < 16; i++)
    for (const distance of [1.05, 1.35, 1.7]) {
      const turn = (i / 16) * Math.PI * 2;
      const x = person.x + Math.sin(person.face + turn) * distance;
      const z = person.z + Math.cos(person.face + turn) * distance;
      const point = reach.nearest(x, z, x, z, 0.14);
      if (!point || taken.some((t) => Math.hypot(t[0] - point[0], t[1] - point[1]) < 0.6)) continue;
      const aside = 1 - Math.cos(turn);
      const score = aside * 1.6 + distance + reach.walk(point) * 0.9;
      if (score < bestScore) [best, bestScore] = [point, score];
    }
  return best ?? reach.nearest(person.x, person.z, person.x, person.z, 2.4);
}
