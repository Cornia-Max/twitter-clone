import * as THREE from 'three';
import { rng } from '@/kernel/rng';
import { RoomScene } from '../render/scene';
import { makeProps } from './cast';
import { Person } from './person';
import type { Gesture, Look } from '../types';

export interface Sitting {
  count: number;
  seed: string;
  outfit?: Look['outfit'];
  presents?: Look['presents'];
  gesture: Gesture;
  speaking: boolean;
  /** Seat and table heights, 0 for none. */
  seat: number;
  top: number;
  zoom: number;
  /** Height the camera looks at, and how far everybody is turned away from it, in degrees. */
  y: number;
  turn: number;
  /** Seconds that pass before the picture is taken. */
  after: number;
  /** Seconds of walking instead of standing. */
  walk: number;
  /** These people, in this order. */
  looks?: Look[];
  background?: string;
}

/** Puts people side by side in even light: to judge faces, clothes and poses without a room around them. */
export function photograph(canvas: HTMLCanvasElement, o: Sitting): () => void {
  const room = new RoomScene(canvas, {
    kind: 'street',
    seed: '1',
    racks: 0,
    daylight: { azimuth: 200, altitude: 45, clouds: 0.5 },
    small: false
  });
  const { width, height } = canvas;
  room.resize(width, height, 1);
  while (room.work(1000));
  for (const child of room.scene.children) child.visible = child instanceof THREE.Light;
  room.scene.background = new THREE.Color(o.background ?? '#cfcac1');
  const props = makeProps();
  const r = rng(`studio:${o.seed}`);
  const turn = (o.turn * Math.PI) / 180;
  const people = Array.from({ length: o.count }, (_, i) => {
    const x = (i - (o.count - 1) / 2) * (0.78 / Math.sqrt(o.zoom));
    const look: Look = o.looks?.[i] ?? {
      seed: `${o.seed}-${i}`,
      outfit: o.outfit ?? r.pick(['casual', 'smart', 'suit', 'robe', 'apron', 'hi_vis', 'uniform', 'lab']),
      presents: o.presents ?? r.pick(['feminine', 'masculine', 'neutral']),
      age: r.pick(['young', 'middle', 'older'])
    };
    const place = {
      x,
      z: 0,
      face: turn,
      seat: o.seat || undefined,
      top: o.top || undefined,
      from: [x, 0] as [number, number]
    };
    const person = new Person(
      `s${i}`,
      look,
      place,
      room.materials.person(),
      props,
      room.materials.get('solid')
    );
    room.scene.add(person.group);
    if (o.walk)
      person.go(
        [
          [x, 0],
          [x + Math.sin(turn) * 4, Math.cos(turn) * 4]
        ],
        place
      );
    return person;
  });
  const camera = room.eye.camera;
  camera.fov = 20;
  camera.position.set(0, o.y + 0.7 / o.zoom, 9.2 / o.zoom);
  camera.lookAt(0, o.y, 0);
  camera.near = 0.1;
  camera.far = 40;
  camera.updateProjectionMatrix();
  let time = 0;
  const step = 1 / 40;
  const until = o.walk || o.after;
  while (time < until) {
    time += step;
    for (const [i, person] of people.entries()) {
      person.setGesture(o.gesture, 0.01);
      person.update(step, {
        time,
        gaze: new THREE.Vector3(i ? 0 : 0.3, 1.6, 6),
        speaking: o.speaking,
        listening: !o.speaking,
        shake: null
      });
    }
  }
  if (o.walk) for (const person of people) person.group.position.set(person.place.from[0], 0, 0);
  room.render(time, true);
  return () => {
    for (const person of people) person.dispose();
    for (const geometry of Object.values(props)) geometry.dispose();
    room.dispose();
  };
}
