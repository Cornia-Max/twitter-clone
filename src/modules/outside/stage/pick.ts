import { halfExtents } from './plan';
import type { Item, Plan } from './plan';
import type { StageTarget } from './types';

/** A line of sight: from the eye through the finger. */
export interface Ray {
  from: readonly [number, number, number];
  way: readonly [number, number, number];
}

export type Hit = { target: StageTarget } | { floor: [number, number] };

/** Somebody to tap: where they are and how high the head is. */
export interface Body {
  id: string;
  x: number;
  z: number;
  low: number;
  high: number;
}

/** Distance along the ray at which it enters an item's box, or null. */
function enter({ from, way }: Ray, item: Item, grow = 0): number | null {
  const [s, c] = [Math.sin(item.rot), Math.cos(item.rot)];
  const [dx, dz] = [from[0] - item.x, from[2] - item.z];
  const o = [dx * c - dz * s, from[1] - item.y, dx * s + dz * c];
  const d = [way[0] * c - way[2] * s, way[1], way[0] * s + way[2] * c];
  const low = [-item.w / 2 - grow, -grow, -item.d / 2 - grow];
  const high = [item.w / 2 + grow, item.h + grow, item.d / 2 + grow];
  let [near, far] = [0, Infinity];
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-9) {
      if (o[i] < low[i] || o[i] > high[i]) return null;
      continue;
    }
    const [a, b] = [(low[i] - o[i]) / d[i], (high[i] - o[i]) / d[i]];
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
  }
  return near <= far ? near : null;
}

/** Closest approach of the ray to an upright person: [distance along the ray, distance beside]. */
function pass({ from, way }: Ray, body: Body): [number, number] {
  let best: [number, number] = [Infinity, Infinity];
  for (let i = 0; i <= 8; i++) {
    const p = [body.x, body.low + ((body.high - body.low) * i) / 8, body.z];
    const along = way.reduce((sum, w, k) => sum + w * (p[k] - from[k]), 0);
    const beside = Math.hypot(...way.map((w, k) => from[k] + w * along - p[k]));
    if (beside < best[1]) best = [along, beside];
  }
  return best;
}

/** What lies under a finger. `slack` widens people and spots for fingers on small screens, in metres. */
export function pick(
  plan: Plan,
  ray: Ray,
  bodies: readonly Body[],
  racks: readonly string[],
  slack = 0
): Hit | null {
  let hit: Hit | null = null;
  let nearest = Infinity;
  for (const body of bodies) {
    const [along, beside] = pass(ray, body);
    if (beside < 0.24 + slack && along - 0.2 < nearest)
      [hit, nearest] = [{ target: { kind: 'person', id: body.id } }, along - 0.2];
  }
  // Faces show over desks and through counter glass: whoever is under the finger is meant.
  if (hit) return hit;
  for (const item of plan.items) {
    if (item.h < 0.03 || item.y > 2.3) continue;
    const at = enter(ray, item);
    if (at === null || at >= nearest) continue;
    const bay =
      item.kind === 'rack' ? plan.bays.findIndex((b) => Math.hypot(b.x - item.x, b.z - item.z) < 0.1) : -1;
    if (bay >= 0 && racks[bay]) [hit, nearest] = [{ target: { kind: 'rack', id: racks[bay] } }, at];
    else {
      const spot = item.spotId ?? spotNear(plan, item.x, item.z, Math.max(...halfExtents(item)) + 0.55);
      [hit, nearest] = [spot ? { target: { kind: 'spot', id: spot } } : { floor: [item.x, item.z] }, at];
    }
  }
  const down = ray.way[1] < -1e-4 ? -ray.from[1] / ray.way[1] : Infinity;
  if (down < nearest) {
    const [x, z] = [ray.from[0] + ray.way[0] * down, ray.from[2] + ray.way[2] * down];
    if (Math.abs(x) <= plan.w / 2 && Math.abs(z) <= plan.d / 2) {
      const spot = spotNear(plan, x, z, 0.3 + slack);
      return spot ? { target: { kind: 'spot', id: spot } } : { floor: [x, z] };
    }
    return null;
  }
  return hit;
}

function spotNear(plan: Plan, x: number, z: number, within: number): string | undefined {
  let best: string | undefined;
  let far = within;
  for (const spot of plan.spots) {
    const d = Math.hypot(spot.x - x, spot.z - z);
    if (d < far) [best, far] = [spot.id, d];
  }
  return best;
}
