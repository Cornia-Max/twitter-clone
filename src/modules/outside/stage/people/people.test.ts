import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { planOf } from '../rooms';
import { buildBody, MODEL_HEIGHT } from './body';
import { Cast, PLAYER } from './cast';
import { PEOPLE, traitsOf } from './looks';
import type { PlaceKind } from '@/contracts/outside';
import type { Figure, Look, StageTarget } from '../types';

const OUTFITS: Look['outfit'][] = ['casual', 'smart', 'suit', 'robe', 'apron', 'hi_vis', 'uniform', 'lab'];
const look = (seed: string, more: Partial<Look> = {}): Look => ({
  seed,
  outfit: 'casual',
  presents: 'neutral',
  age: 'middle',
  ...more
});

describe('looks', () => {
  it('are the same for the same seed', () => {
    expect(traitsOf(look('ada'))).toEqual(traitsOf(look('ada')));
  });

  it('differ from person to person', () => {
    const crowd = Array.from({ length: 60 }, (_, i) => traitsOf(look(`crowd-${i}`)));
    expect(new Set(crowd.map((t) => JSON.stringify(t))).size).toBe(60);
    expect(new Set(crowd.map((t) => t.hair)).size).toBeGreaterThan(5);
    expect(new Set(crowd.map((t) => t.skin)).size).toBeGreaterThan(5);
    for (const t of crowd) {
      expect(t.height).toBeGreaterThan(1.45);
      expect(t.height).toBeLessThan(2.05);
    }
  });

  it('keep the person when only the clothes change', () => {
    const [a, b] = [traitsOf(look('ada')), traitsOf(look('ada', { outfit: 'suit' }))];
    expect([b.skin, b.hair, b.height]).toEqual([a.skin, a.hair, a.height]);
  });
});

describe('what is said about somebody', () => {
  const said = (words: string, more: Partial<Look> = {}) =>
    traitsOf(look('ada', { outfit: 'smart', words, ...more }));
  it('is what they wear', () => {
    const teller = said('teller at the left window, in a navy blazer');
    expect([teller.top, teller.colors.top]).toEqual(['blazer', '#22304a']);
    const guard = said('security guard by the red door, in a white short-sleeved shirt and black trousers');
    expect([guard.top, guard.colors.top, guard.colors.bottom]).toEqual(['shirt', '#f0f0ec', '#1f2024']);
    const suit = said('manager in a charcoal suit and red tie', { outfit: 'suit' });
    expect([suit.top, suit.colors.top, suit.colors.bottom, suit.tie]).toEqual([
      'jacket',
      '#3a3d42',
      '#3a3d42',
      true
    ]);
    expect(said('customer with grey hair in a bun and round glasses')).toMatchObject({
      hair: '#a5a29c',
      hairStyle: 'bun',
      glasses: 'round'
    });
    expect(said('bald man with a short white beard', { presents: 'masculine' })).toMatchObject({
      hairStyle: 'bald',
      beard: 'short'
    });
    expect(said('woman in a yellow dress', { presents: 'feminine' })).toMatchObject({
      bottom: 'dress',
      colors: { top: '#d8ad3f' }
    });
  });
  it('leaves the rest alone, and everything when nothing is said about their looks', () => {
    const plain = traitsOf(look('ada', { outfit: 'smart' }));
    expect(said('branch manager')).toEqual(plain);
    expect(said('driver by the red car')).toEqual(plain);
    expect(said('the man at the blue door in a hurry')).toEqual(plain);
    const blazer = said('teller in a navy blazer');
    expect([blazer.skin, blazer.hair, blazer.height]).toEqual([plain.skin, plain.hair, plain.height]);
    // A uniform stays a uniform: only its colour can be told.
    expect(said('officer in a dark blue shirt', { outfit: 'police' }).top).toBe(
      traitsOf(look('ada', { outfit: 'police' })).top
    );
  });
});

it('makes the people of a street fit the country, with everybody in it', () => {
  const dark = (country?: string): number =>
    Array.from({ length: 400 }, (_, i) => traitsOf(look(`street-${i}`, { country }))).filter(({ skin }) =>
      PEOPLE.slice(4).some((one) => one.skin === skin)
    ).length / 400;
  expect(dark('JM')).toBeGreaterThan(0.75);
  expect(dark('NO')).toBeLessThan(0.25);
  expect(dark('NO')).toBeGreaterThan(0.03);
  expect(dark('US')).toBeGreaterThan(0.3);
  expect(dark('US')).toBeLessThan(0.6);
  // The player's own choice stays.
  expect(traitsOf(look('me', { skin: 2, hair: 'locs' }))).toMatchObject({
    skin: PEOPLE[2].skin,
    hairStyle: 'locs'
  });
});

describe.each(OUTFITS)('a body in %s', (outfit) => {
  it.each(['feminine', 'masculine'] as const)('is sound (%s)', (presents) => {
    const { geometry } = buildBody(traitsOf(look(`body-${outfit}`, { outfit, presents })), 'body');
    const position = geometry.getAttribute('position');
    const weight = geometry.getAttribute('skinWeight');
    const bone = geometry.getAttribute('skinIndex');
    let bad = 0;
    for (let i = 0; i < position.count; i++) {
      const sum = weight.getX(i) + weight.getY(i) + weight.getZ(i) + weight.getW(i);
      if (!Number.isFinite(position.getX(i) + position.getY(i) + position.getZ(i))) bad++;
      if (Math.abs(sum - 1) > 0.02 || bone.getX(i) > 40) bad++;
    }
    expect(bad).toBe(0);
    geometry.computeBoundingBox();
    const { min, max } = geometry.boundingBox!;
    expect(min.y).toBeGreaterThan(-0.02);
    expect(max.y).toBeGreaterThan(MODEL_HEIGHT - 0.12);
    expect(max.y).toBeLessThan(MODEL_HEIGHT + 0.25);
    expect((geometry.index?.count ?? 0) / 3).toBeLessThan(40000);
  });
});

describe('a room full of people', () => {
  const stage = (kind: PlaceKind, seed: string) => {
    const plan = planOf(kind, seed, 6);
    const material = new THREE.MeshBasicMaterial();
    const arrived: StageTarget[] = [];
    const scene = new THREE.Scene();
    const cast = new Cast(scene, plan, { get: () => material, person: () => material }, (t) =>
      arrived.push(t)
    );
    cast.addPlayer(look('me'));
    const run = (seconds: number, step = 1 / 20): void => {
      for (let t = 0; t < seconds; t += step) cast.update(step, false);
    };
    return { plan, cast, arrived, run, scene };
  };
  const guest = (id: string, spotId: string, more: Partial<Figure> = {}): Figure => ({
    id,
    name: id,
    look: look(id),
    spotId,
    ...more
  });
  const at = (cast: Cast, id: string): THREE.Vector3 => cast.people.get(id)!.group.position;

  it('puts everybody at their spot and the player at the door', () => {
    const { plan, cast, run } = stage('cafe', '1');
    const seats = plan.spots.filter((s) => s.kind === 'seat').slice(0, 3);
    cast.sync(seats.map((s, i) => guest(`g${i}`, s.id)));
    run(0.5);
    for (const [i, s] of seats.entries())
      expect(Math.hypot(at(cast, `g${i}`).x - s.x, at(cast, `g${i}`).z - s.z)).toBeLessThan(0.35);
    const door = plan.spots.find((s) => s.kind === 'door')!;
    expect(Math.hypot(at(cast, PLAYER).x - door.x, at(cast, PLAYER).z - door.z)).toBeLessThan(0.1);
  });

  it('walks the player to a person, stops at arm’s length and says so once', () => {
    const { plan, cast, arrived, run } = stage('cafe', '1');
    const seat = plan.spots.filter((s) => s.kind === 'seat').at(-1)!;
    cast.sync([guest('ada', seat.id)]);
    run(0.5);
    const target: StageTarget = { kind: 'person', id: 'ada' };
    cast.send(target);
    run(0.3);
    expect(arrived).toEqual([]);
    expect(cast.playerWalking).toBe(true);
    run(25);
    expect(arrived).toEqual([target]);
    const gap = at(cast, PLAYER).distanceTo(at(cast, 'ada'));
    expect(gap).toBeGreaterThan(0.45);
    expect(gap).toBeLessThan(2);
    expect(cast.focus().length).toBeGreaterThan(0);
  });

  it('follows somebody who changes place meanwhile', () => {
    const { plan, cast, arrived, run } = stage('cafe', '2');
    const seats = plan.spots.filter((s) => s.kind === 'seat');
    cast.sync([guest('ada', seats[0].id)]);
    run(0.3);
    cast.send({ kind: 'person', id: 'ada' });
    run(0.4);
    cast.sync([guest('ada', seats.at(-1)!.id)]);
    run(30);
    expect(arrived).toHaveLength(1);
    expect(at(cast, PLAYER).distanceTo(at(cast, 'ada'))).toBeLessThan(2);
  });

  it('remembers a wish spoken before the bodies are there', () => {
    const { plan, cast, arrived, run } = stage('bank', '1');
    cast.sync([guest('ada', plan.spots.find((s) => s.kind === 'seat')!.id)]);
    cast.send({ kind: 'person', id: 'ada' });
    run(25);
    expect(arrived).toEqual([{ kind: 'person', id: 'ada' }]);
  });

  it('reaches every rack of the hall', () => {
    const { plan, cast, arrived, run } = stage('datacenter', '1');
    cast.racks = plan.bays.map((_, i) => `r${i}`);
    run(0.3);
    for (const id of cast.racks.slice(0, 4)) {
      cast.send({ kind: 'rack', id });
      run(20, 1 / 10);
    }
    expect(arrived.map((t) => t.id)).toEqual(cast.racks.slice(0, 4));
  });

  it('lets newcomers in and leavers out through the door, and back again', () => {
    const { plan, cast, run } = stage('notary', '1');
    const [a, b] = plan.spots.filter((s) => s.kind === 'seat');
    cast.sync([guest('ada', a.id)]);
    run(0.5);
    cast.sync([guest('ada', a.id), guest('bo', b.id)]);
    run(0.2);
    const door = plan.spots.find((s) => s.kind === 'door')!;
    expect(Math.hypot(at(cast, 'bo').x - door.x, at(cast, 'bo').z - door.z)).toBeLessThan(1.6);
    run(20);
    expect(Math.hypot(at(cast, 'bo').x - b.x, at(cast, 'bo').z - b.z)).toBeLessThan(0.35);
    cast.sync([guest('ada', a.id)]);
    run(1);
    cast.sync([guest('ada', a.id), guest('bo', b.id)]);
    run(20);
    expect(Math.hypot(at(cast, 'bo').x - b.x, at(cast, 'bo').z - b.z)).toBeLessThan(0.35);
    cast.sync([guest('ada', a.id)]);
    run(20);
    expect([...cast.people.keys()].sort()).toEqual(['ada', PLAYER].sort());
  });

  it('does not put two people into each other', () => {
    const { plan, cast, run } = stage('office', '3');
    const spot = plan.spots.find((s) => s.kind === 'seat')!;
    cast.sync([guest('ada', spot.id), guest('bo', spot.id)]);
    run(0.5);
    expect(at(cast, 'ada').distanceTo(at(cast, 'bo'))).toBeGreaterThan(0.4);
  });

  it('strolls to a free point without an arrival, and leaves nothing behind when it closes', () => {
    const { plan, cast, arrived, run, scene } = stage('venue', '1');
    run(0.3);
    const door = plan.spots.find((s) => s.kind === 'door')!;
    let walked = false;
    for (let r = 1.2; r < 3 && !walked; r += 0.4)
      walked = cast.stroll(door.from[0] * (1 - r / 6), door.from[1] * (1 - r / 6));
    expect(walked).toBe(true);
    run(15);
    expect(arrived).toEqual([]);
    cast.dispose();
    expect(cast.people.size).toBe(0);
    expect(scene.children.filter((c) => c instanceof THREE.Group)).toHaveLength(0);
  });
});
