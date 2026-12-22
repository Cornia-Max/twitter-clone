import { describe, expect, it } from 'vitest';
import { pick } from './pick';
import { planOf } from './rooms';
import type { Body, Ray } from './pick';

const EYE = [4, 7, 9] as const;

const towards = (x: number, y: number, z: number): Ray => {
  const way = [x - EYE[0], y - EYE[1], z - EYE[2]];
  const long = Math.hypot(...way);
  return { from: EYE, way: [way[0] / long, way[1] / long, way[2] / long] };
};
const body = (id: string, x: number, z: number): Body => ({ id, x, z, low: 0.1, high: 1.8 });

describe('what lies under a finger', () => {
  const plan = planOf('bank', '1');

  it('finds a person by the head and by the feet', () => {
    for (const y of [0.2, 1.0, 1.7])
      expect(pick(plan, towards(1, y, 0.5), [body('ada', 1, 0.5)], [])).toEqual({
        target: { kind: 'person', id: 'ada' }
      });
  });

  it('takes the nearer of two people in line', () => {
    const ray = towards(0, 1.2, 0);
    const near = body('near', ray.from[0] + ray.way[0] * 6, ray.from[2] + ray.way[2] * 6);
    const hit = pick(plan, ray, [body('far', 0, 0), { ...near, high: 4 }], []);
    expect(hit).toEqual({ target: { kind: 'person', id: 'near' } });
  });

  it('reaches people behind the counter glass', () => {
    const teller = plan.spots.find((s) => s.kind === 'counter')!;
    expect(pick(plan, towards(teller.x, 1.5, teller.z), [body('teller', teller.x, teller.z)], [])).toEqual({
      target: { kind: 'person', id: 'teller' }
    });
  });

  it('is more forgiving for fingers than for a mouse', () => {
    const beside = towards(1.4, 1, 0.5);
    expect(pick(plan, beside, [body('ada', 1, 0.5)], [])).not.toEqual({
      target: { kind: 'person', id: 'ada' }
    });
    expect(pick(plan, beside, [body('ada', 1, 0.5)], [], 0.25)).toEqual({
      target: { kind: 'person', id: 'ada' }
    });
  });

  it('says nothing next to the room', () => {
    expect(pick(plan, towards(30, 0, 2), [], [])).toBeNull();
    expect(pick(plan, { from: EYE, way: [0, 1, 0] }, [], [])).toBeNull();
  });

  it('gives a free point of the floor, or the spot that is there', () => {
    let floors = 0;
    let spots = 0;
    for (let x = -4; x <= 4; x += 0.5)
      for (let z = -2.5; z <= 2.5; z += 0.5) {
        const hit = pick(plan, towards(x, 0, z), [], []);
        if (hit && 'floor' in hit) floors++;
        else if (hit) {
          spots++;
          expect(plan.spots.some((s) => s.id === hit.target.id)).toBe(true);
        }
      }
    expect(floors).toBeGreaterThan(10);
    expect(spots).toBeGreaterThan(10);
  });

  it('knows the racks that are really there', () => {
    const hall = planOf('datacenter', '1', 6);
    const bay = hall.bays[1];
    const from: Ray['from'] = [bay.x + Math.sin(bay.rot) * 0.9, 1.4, bay.z + Math.cos(bay.rot) * 0.9];
    const ray: Ray = { from, way: [-Math.sin(bay.rot), 0, -Math.cos(bay.rot)] };
    expect(pick(hall, ray, [], ['a', 'b', 'c'])).toEqual({ target: { kind: 'rack', id: 'b' } });
    const other = pick(hall, ray, [], ['a']);
    expect(other && 'target' in other && other.target.kind).not.toBe('rack');
  });
});
