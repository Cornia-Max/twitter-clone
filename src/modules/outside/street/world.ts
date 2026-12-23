import * as THREE from 'three';
import { clamp, rng } from '@/kernel/rng';
import { categoryOf } from '../engine/kinds';
import { localAround, metresBetween } from '../engine/geo';
import { Obstacles } from '../engine/walking';
import {
  blockGeometry,
  carGeometry,
  furnish,
  groundLayers,
  junctionsOf,
  lampGeometry,
  Lanes,
  treeGeometry,
  within
} from './build';
import { readCity } from './city';
import { disposeTree, strangerLook, walker } from './figure';
import { air, facade, ground, skyDome, uniforms, foliage } from './materials';
import type { Map as LibreMap } from 'maplibre-gl';
import type { Local, Point, Spot } from '../engine/geo';
import type { Sky } from '../engine/weather';
import type { Building, City, Door, Road } from './city';
import type { Furniture, Layer, Thing } from './build';
import type { Look } from '../stage/types';
import type { Walker } from './figure';

const WALK = 1.42;
const RUN = 3.6;
const CELL = 90;
const VIEW = 330;
const RAD = Math.PI / 180;

export interface Sign {
  id: string;
  name: string;
  className: string;
  subclass?: string;
  spot: Spot;
  /** Where one stands in front of it. */
  door: Spot;
  distance: number;
  x: number;
  y: number;
  visible: boolean;
}

export interface Passer {
  id: string;
  look: Look;
  distance: number;
  x: number;
  y: number;
  visible: boolean;
}

export interface StreetOptions {
  canvas: HTMLCanvasElement;
  start: Spot & { heading: number };
  player: Look;
  /** The colour of what they carry on their back. */
  bag?: string;
  countryCode: string;
  onMove: (spot: Spot, heading: number) => void;
  /** After every drawn frame, for labels that follow the picture. */
  onFrame: (signs: Sign[], passers: Passer[]) => void;
  /** The walk to a tapped point ended or was impossible. */
  onWalkEnd: (arrived: boolean) => void;
}

const GROUND: [Layer, string, number, Parameters<typeof ground>[1]?][] = [
  ['grass', '#7f9c5c', -49, { grass: true }],
  ['pitch', '#6f9a72', -48],
  ['plaza', '#c2bcb0', -47, { slabs: true }],
  ['water', '#4c7f95', -46, { water: true }],
  ['path', '#bdb6a6', -45],
  ['pavement', '#bcb8b0', -44, { slabs: true }],
  ['service', '#74767a', -43],
  ['kerb', '#d3d0c9', -42],
  ['asphalt', '#595b5f', -41],
  ['yellow', '#e0a92e', -40],
  ['white', '#e4e4e0', -39]
];
const CARS = ['#e9e9ea', '#1d1f22', '#8b9096', '#54606c', '#2d4a72', '#8c2f2f', '#c9c3b4', '#3c5a4c'];

/** A passer-by costs a fifth of a second to make: a few of them walk the streets in turns. */
interface Body {
  look: Look;
  walker: Walker;
}
const BODIES = 5;

interface Stroller {
  id: string;
  body: Body;
  road: Road;
  side: number;
  direction: 1 | -1;
  along: number;
  length: number;
  speed: number;
  stopped: boolean;
}

function lengthOf(line: Point[]): number {
  let sum = 0;
  for (let i = 1; i < line.length; i++)
    sum += Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]);
  return sum;
}
function alongLine(line: Point[], distance: number): { at: Point; dir: Point } {
  let left = distance;
  for (let i = 1; i < line.length; i++) {
    const dx = line[i][0] - line[i - 1][0];
    const dy = line[i][1] - line[i - 1][1];
    const step = Math.hypot(dx, dy) || 1e-6;
    if (left <= step || i === line.length - 1) {
      const t = clamp(left / step, 0, 1);
      return { at: [line[i - 1][0] + dx * t, line[i - 1][1] + dy * t], dir: [dx / step, dy / step] };
    }
    left -= step;
  }
  return { at: line[0], dir: [0, 1] };
}

/** Where a line comes closest to a point: how far along it that is, and how far away. */
function closest(line: Point[], [x, y]: Point): { along: number; away: number } {
  let [along, away, walked] = [0, Infinity, 0];
  for (let i = 1; i < line.length; i++) {
    const [[ax, ay], [bx, by]] = [line[i - 1], line[i]];
    const step = Math.hypot(bx - ax, by - ay) || 1e-6;
    const t = clamp(((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / step ** 2, 0, 1);
    const off = Math.hypot(ax + (bx - ax) * t - x, ay + (by - ay) * t - y);
    if (off < away) [along, away] = [walked + step * t, off];
    walked += step;
  }
  return { along, away };
}

/** The street outside, seen from behind the player. Reads its city from a loaded map; owns one WebGL context. */
export class Street {
  readonly local: Local;
  solid = new Obstacles();
  /** On-screen stick: right and forward, each -1..1. */
  stick: Point = [0, 0];
  ready = false;

  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(58, 1, 0.12, 900);
  private sun = new THREE.DirectionalLight('#fff', 2);
  private fill = new THREE.HemisphereLight('#cfe3f5', '#8d877c', 1.4);
  private dome = skyDome();
  private fronts = facade();
  private floor = new Map<Layer, THREE.MeshLambertMaterial>();
  private blocks = new Map<string, THREE.Mesh>();
  private byCell = new Map<string, Building[]>();
  private known = new Set<string>();
  private shops = new Set<string>();
  private flat = new THREE.Group();
  private stuff = new THREE.Group();
  private glows: THREE.Points | null = null;
  private weather: THREE.Points | null = null;
  private wet = { rain: 0, snow: 0 };
  private city: City | null = null;
  private lanes = new Lanes([]);
  private readAt: Point | null = null;
  private doors: { door: Door; stand: Point }[] = [];
  private strollers: Stroller[] = [];
  private crowd = 0;
  private figure: Walker;
  private at: Point = [0, 0];
  private heading: number;
  private yaw: number;
  private tilt = 13;
  private distance = 4.6;
  private settled = false;
  private zoom = 1;
  private phase = 0;
  private effort = 0;
  private route: Point[] = [];
  private keys = new Set<string>();
  private dragged = 0;
  private frame = 0;
  private last = 0;
  private told = 0;
  private toldAt: Point = [0, 0];
  private dirtyUntil = 0;
  private slow = 0;
  private quality = 1;
  private stop: (() => void)[] = [];

  constructor(private options: StreetOptions) {
    const { canvas, start } = options;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.local = localAround(start);
    this.heading = this.yaw = start.heading;
    this.figure = walker(options.player, { bag: options.bag });
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1536, 1536);
    Object.assign(this.sun.shadow.camera, { left: -55, right: 55, top: 55, bottom: -55, near: 1, far: 420 });
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.05;
    this.scene.fog = new THREE.Fog('#dfe8ee', 120, VIEW * 1.35);
    this.scene.add(this.dome, this.sun, this.sun.target, this.fill, this.flat, this.stuff, this.figure.group);
    const base = new THREE.Mesh(
      new THREE.CircleGeometry(800, 40).rotateX(-Math.PI / 2),
      ground('#b3aea3', {})
    );
    base.renderOrder = -60;
    base.receiveShadow = true;
    this.flat.add(base);
    for (const [layer, colour, , look] of GROUND) this.floor.set(layer, ground(colour, look));
    this.listen();
    this.frame = requestAnimationFrame(this.tick);
  }

  /* ----------------------------------------------- the city ------------------------------------------------------- */

  /** Takes in what the map has loaded around the player. Cheap to call often; reads only after a real change. */
  load(map: LibreMap, force = false): void {
    if (!force && this.readAt && Math.hypot(this.at[0] - this.readAt[0], this.at[1] - this.readAt[1]) < 110)
      return;
    const here = this.local.from(this.at);
    const city = readCity(map, here, VIEW + 140, this.local);
    if (!city.buildings.length && !city.roads.length && !force) return;
    this.readAt = [...this.at];
    this.city = city;
    this.lanes = new Lanes(city.roads);
    const touched = new Set<string>();
    for (const building of city.buildings) {
      if (this.known.has(building.key)) continue;
      this.known.add(building.key);
      if (building.base < 2.2) this.solid.add(building.key, building.rings);
      const [x, y] = building.rings[0][0];
      const cell = `${Math.floor(x / CELL)},${Math.floor(y / CELL)}`;
      const list = this.byCell.get(cell);
      if (list) list.push(building);
      else this.byCell.set(cell, [building]);
      touched.add(cell);
    }
    this.doors = city.doors
      .filter(({ className, subclass }) => categoryOf(subclass, className)?.enter)
      .map((door) => ({ door, stand: this.solid.blocked(door.at, 0.2) ? this.pavement(door.at) : door.at }));
    for (const { door } of this.doors)
      for (const { key, rings } of this.byCell.get(
        `${Math.floor(door.at[0] / CELL)},${Math.floor(door.at[1] / CELL)}`
      ) ?? [])
        if (!this.shops.has(key) && within(rings[0], door.at)) {
          this.shops.add(key);
          touched.add(`${Math.floor(rings[0][0][0] / CELL)},${Math.floor(rings[0][0][1] / CELL)}`);
        }
    for (const cell of touched) this.drop(cell);
    this.showBlocks();
    this.lay(city);
    if (!this.ready && city.buildings.length + city.roads.length) {
      this.ready = true;
      // Who has been inside comes out on the street side, not in the yard behind the house.
      const inPark = city.areas.some(({ kind, rings }) => kind === 'grass' && within(rings[0], this.at));
      this.at =
        this.solid.blocked(this.at, 0.3) || !(inPark || this.lanes.has(this.at, 6))
          ? this.pavement(this.at)
          : this.at;
      this.lookAlong();
    }
    this.wake(1500);
  }

  /** The nearest spot on a pavement, on the side of the street where `at` is. */
  private pavement(at: Point): Point {
    let best: Point | null = null;
    let least = 70;
    for (const { line, width, walk, kind } of this.city?.roads ?? []) {
      if (kind === 'service') continue;
      for (let i = 1; i < line.length; i++) {
        const [ax, ay] = line[i - 1];
        const [dx, dy] = [line[i][0] - ax, line[i][1] - ay];
        const long = Math.hypot(dx, dy) || 1e-6;
        const t = clamp(((at[0] - ax) * dx + (at[1] - ay) * dy) / (long * long), 0, 1);
        const foot: Point = [ax + dx * t, ay + dy * t];
        const away = Math.hypot(at[0] - foot[0], at[1] - foot[1]);
        if (away >= least) continue;
        const side = Math.sign((at[0] - ax) * dy - (at[1] - ay) * dx) || 1;
        const off = kind === 'path' ? 0 : (width / 2 + walk * 0.6) * side;
        const spot: Point = [foot[0] + (dy / long) * off, foot[1] - (dx / long) * off];
        if (this.solid.blocked(spot, 0.3)) continue;
        least = away;
        best = spot;
      }
    }
    return best ?? this.solid.free(at, 60);
  }

  /** Somebody stepping out of a door looks along the street, not at the wall across it. */
  private lookAlong(): void {
    const room = (turn: number): number => {
      const ahead = this.solid.sight(this.at, (this.yaw + turn) * RAD, 60);
      const behind = this.solid.sight(this.at, (this.yaw + turn + 180) * RAD, 7);
      return Math.min(ahead, 60) / 12 + Math.min(behind, 6) - Math.abs(turn) / 120;
    };
    const turns = Array.from({ length: 24 }, (_, i) => (i - 11) * 15);
    const best = turns.reduce((a, b) => (room(b) > room(a) ? b : a), 0);
    this.heading = this.yaw = this.yaw + best;
    this.settled = false;
  }

  private drop(cell: string): void {
    const mesh = this.blocks.get(cell);
    if (!mesh) return;
    this.scene.remove(mesh);
    mesh.geometry.dispose();
    this.blocks.delete(cell);
  }

  private showBlocks(): void {
    for (const [cell, buildings] of this.byCell) {
      const [x, y] = cell.split(',').map((n) => (Number(n) + 0.5) * CELL);
      const far = Math.hypot(x - this.at[0], y - this.at[1]);
      if (far > VIEW + 160) this.drop(cell);
      else if (far < VIEW + 60 && !this.blocks.has(cell)) {
        const geometry = blockGeometry(buildings, this.shops);
        if (!geometry) continue;
        const mesh = new THREE.Mesh(geometry, this.fronts);
        mesh.castShadow = mesh.receiveShadow = true;
        this.blocks.set(cell, mesh);
        this.scene.add(mesh);
      }
    }
  }

  private lay(city: City): void {
    const junctions = junctionsOf(city.roads);
    for (const mesh of this.flat.children.slice(1) as THREE.Mesh[]) {
      mesh.geometry.dispose();
      this.flat.remove(mesh);
    }
    const layers = groundLayers(city, junctions, ['US', 'CA', 'MX'].includes(this.options.countryCode));
    for (const [layer, , order] of GROUND) {
      const geometry = layers.get(layer);
      if (!geometry) continue;
      const mesh = new THREE.Mesh(geometry, this.floor.get(layer));
      mesh.renderOrder = order;
      mesh.receiveShadow = true;
      this.flat.add(mesh);
    }
    this.furnish(furnish(city, junctions, this.solid, this.lanes));
  }

  private furnish({ trees, lamps, cars }: Furniture): void {
    disposeTree(this.stuff);
    this.stuff.clear();
    const near = (things: Thing[], most: number): Thing[] =>
      things
        .map((thing) => ({ thing, far: Math.hypot(thing.at[0] - this.at[0], thing.at[1] - this.at[1]) }))
        .filter(({ far }) => far < 260)
        .sort((a, b) => a.far - b.far)
        .slice(0, most)
        .map(({ thing }) => thing);
    const pose = new THREE.Object3D();
    const place = (
      geometry: THREE.BufferGeometry,
      material: THREE.Material,
      things: Thing[],
      options: {
        scale?: (thing: Thing) => number;
        tint?: (thing: Thing) => THREE.Color;
        shadow?: boolean;
      } = {}
    ): void => {
      if (!things.length) return geometry.dispose();
      const mesh = new THREE.InstancedMesh(geometry, material, things.length);
      things.forEach((thing, i) => {
        pose.position.set(thing.at[0], 0, -thing.at[1]);
        pose.rotation.set(0, Math.PI - thing.heading * RAD, 0);
        pose.scale.setScalar(options.scale?.(thing) ?? 1);
        pose.updateMatrix();
        mesh.setMatrixAt(i, pose.matrix);
        if (options.tint) mesh.setColorAt(i, options.tint(thing));
      });
      mesh.castShadow = options.shadow ?? true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      this.stuff.add(mesh);
    };
    const plain = (): THREE.MeshLambertMaterial => new THREE.MeshLambertMaterial({ vertexColors: true });
    const tall = ({ seed }: Thing): number => 0.85 + seed * 0.75;
    const wood = treeGeometry();
    const someTrees = near(trees, 260);
    place(wood.trunk, plain(), someTrees, { scale: tall });
    place(wood.crown, foliage(), someTrees, {
      scale: tall,
      tint: ({ seed }) => new THREE.Color().setHSL(0.24 + seed * 0.07, 0.28, 0.72 + ((seed * 7) % 1) * 0.24)
    });
    const lamp = lampGeometry();
    const someLamps = near(lamps, 120);
    place(lamp.pole, plain(), someLamps);
    const bulb = new THREE.MeshBasicMaterial({ color: '#d7dade' });
    bulb.name = 'bulb';
    place(lamp.head, bulb, someLamps, { shadow: false });
    const car = carGeometry();
    const someCars = near(cars, 150);
    place(car.shell, plain(), someCars, {
      tint: ({ seed }) => new THREE.Color(CARS[Math.floor(seed * CARS.length)])
    });
    place(car.dark, plain(), someCars);
    place(car.lights, plain(), someCars, { shadow: false });
    this.light(someLamps);
    this.solidCars(someCars);
  }

  private solidCars(cars: Thing[]): void {
    for (const { at, heading } of cars) {
      if (Math.hypot(at[0] - this.at[0], at[1] - this.at[1]) < 3) continue;
      const f: Point = [Math.sin(heading * RAD), Math.cos(heading * RAD)];
      const s: Point = [f[1], -f[0]];
      const p = (along: number, off: number): Point => [
        at[0] + f[0] * along + s[0] * off,
        at[1] + f[1] * along + s[1] * off
      ];
      this.solid.add(`car:${at.map((n) => n.toFixed(1)).join()}`, [
        [p(-2, -0.85), p(2, -0.85), p(2, 0.85), p(-2, 0.85), p(-2, -0.85)]
      ]);
    }
  }

  /** Pools of light under the lamps, cheap enough to have many. */
  private light(lamps: Thing[]): void {
    this.glows = null;
    if (!lamps.length) return;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const context = canvas.getContext('2d')!;
    const fade = context.createRadialGradient(32, 32, 0, 32, 32, 32);
    fade.addColorStop(0, 'rgba(255,214,150,.9)');
    fade.addColorStop(0.35, 'rgba(255,196,120,.38)');
    fade.addColorStop(1, 'rgba(255,180,100,0)');
    context.fillStyle = fade;
    context.fillRect(0, 0, 64, 64);
    const map = new THREE.CanvasTexture(canvas);
    const reach = ({ at, heading }: Thing): Point => [
      at[0] + Math.sin(heading * RAD) * 1.55,
      at[1] + Math.cos(heading * RAD) * 1.55
    ];
    const pool = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(15, 15).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        map,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        opacity: 0
      }),
      lamps.length
    );
    const pose = new THREE.Object3D();
    lamps.forEach((lamp, i) => {
      const [x, y] = reach(lamp);
      pose.position.set(x, 0, -y);
      pose.updateMatrix();
      pool.setMatrixAt(i, pose.matrix);
    });
    pool.name = 'pool';
    pool.frustumCulled = false;
    // With the ground, so that everything standing on it covers the light.
    pool.renderOrder = -30;
    (pool.material as THREE.MeshBasicMaterial).transparent = false;
    const halo = new THREE.BufferGeometry();
    halo.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(
        lamps.flatMap((lamp) => {
          const [x, y] = reach(lamp);
          return [x, 6.4, -y];
        }),
        3
      )
    );
    this.glows = new THREE.Points(
      halo,
      new THREE.PointsMaterial({
        map,
        size: 3.4,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        opacity: 0
      })
    );
    this.stuff.add(pool, this.glows);
    this.applyNight();
  }

  /* ---------------------------------------------- light and weather ----------------------------------------------- */

  setSky(sky: Sky): void {
    const { zenith, horizon, sun, sunPower, fill, night } = air(sky);
    const way = new THREE.Vector3(
      Math.sin(sky.azimuth * RAD) * Math.cos(sky.altitude * RAD),
      Math.sin(sky.altitude * RAD),
      -Math.cos(sky.azimuth * RAD) * Math.cos(sky.altitude * RAD)
    );
    // After sunset the moon-ish rest of the light comes from high up, without hard shadows.
    this.sunWay = sky.altitude > 1 ? way : new THREE.Vector3(0.35, 0.9, 0.25).normalize();
    this.sun.color.copy(night > 0.5 ? new THREE.Color('#8ea6d6') : sun);
    this.sun.intensity = sunPower + night * 0.55;
    this.sun.castShadow = sunPower > 0.25;
    this.fill.color
      .copy(zenith)
      .lerp(horizon, 0.6)
      .lerp(new THREE.Color('#ffffff'), 0.35 * (1 - night));
    this.fill.groundColor.set(night > 0.5 ? '#3a3440' : '#a59d90');
    this.fill.intensity = fill + night * 1.15;
    const fog = this.scene.fog as THREE.Fog;
    fog.color.copy(horizon);
    const thick = Math.max(sky.fog, sky.snow * 0.6, sky.rain * 0.4);
    fog.near = 110 * (1 - thick * 0.9);
    fog.far = VIEW * 1.3 * (1 - thick * 0.72);
    const { uniforms: u } = this.dome.material;
    u.zenith.value.copy(zenith).lerp(horizon, sky.fog);
    u.horizon.value.copy(horizon);
    u.sunColour.value.copy(sun);
    u.toSun.value.copy(way);
    u.clouds.value = Math.max(sky.clouds, sky.fog);
    u.night.value = night;
    uniforms.uNight.value = night;
    uniforms.uWet.value = sky.rain ? 0.5 + sky.rain * 0.5 : 0;
    uniforms.uSnow.value = sky.snow || ((sky.tempC ?? 9) < -3 ? 0.25 : 0);
    uniforms.uSky.value.copy(zenith).lerp(horizon, 0.5);
    this.renderer.toneMappingExposure = 0.92 + night * 0.75;
    this.applyNight();
    if (sky.rain !== this.wet.rain || sky.snow !== this.wet.snow) this.precipitate(sky.rain, sky.snow);
    this.wake(400);
  }
  private sunWay = new THREE.Vector3(0.4, 0.8, 0.3);

  private applyNight(): void {
    const night = uniforms.uNight.value;
    this.stuff.traverse((node) => {
      if (!(node instanceof THREE.Mesh || node instanceof THREE.Points)) return;
      const material = node.material as THREE.MeshBasicMaterial;
      if (material.name === 'bulb') material.color.set(night > 0.3 ? '#ffe9c4' : '#d7dade');
      if (node.name === 'pool') {
        material.opacity = 1;
        material.color.setScalar(night * 0.34);
        node.visible = night > 0.05;
      }
    });
    if (this.glows) {
      (this.glows.material as THREE.PointsMaterial).opacity = night * 0.85;
      this.glows.visible = night > 0.05;
    }
  }

  private precipitate(rain: number, snow: number): void {
    this.wet = { rain, snow };
    if (this.weather) {
      this.scene.remove(this.weather);
      disposeTree(this.weather);
      this.weather = null;
    }
    if (!rain && !snow) return;
    const count = Math.round((rain ? 1500 : 1300) * Math.max(rain, snow, 0.3));
    const r = rng('drops');
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(
        Array.from({ length: count * 3 }, (_, i) => (i % 3 === 1 ? r.float(0, 14) : r.float(-14, 14))),
        3
      )
    );
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 32;
    const context = canvas.getContext('2d')!;
    if (rain) {
      const fade = context.createLinearGradient(0, 0, 0, 32);
      fade.addColorStop(0, 'rgba(215,228,240,0)');
      fade.addColorStop(1, 'rgba(215,228,240,.75)');
      context.fillStyle = fade;
      context.fillRect(15, 0, 1.6, 32);
    } else {
      context.fillStyle = '#fff';
      context.beginPath();
      context.arc(16, 16, 9, 0, 7);
      context.fill();
    }
    this.weather = new THREE.Points(
      geometry,
      new THREE.PointsMaterial({
        map: new THREE.CanvasTexture(canvas),
        size: rain ? 0.5 : 0.075,
        transparent: true,
        depthWrite: false,
        opacity: rain ? 0.55 : 0.9
      })
    );
    this.weather.frustumCulled = false;
    this.scene.add(this.weather);
  }

  private fall(dt: number, time: number): void {
    if (!this.weather) return;
    const p = this.weather.geometry.getAttribute('position') as THREE.BufferAttribute;
    const drop = this.wet.rain ? 13 : 1.15;
    for (let i = 0; i < p.count; i++) {
      let y = p.getY(i) - drop * dt * (0.8 + (i % 7) * 0.06);
      if (y < 0) y += 14;
      p.setY(i, y);
      if (this.wet.snow) p.setX(i, p.getX(i) + Math.sin(time / 900 + i) * dt * 0.35);
    }
    p.needsUpdate = true;
    this.weather.position.set(this.camera.position.x, 0, this.camera.position.z);
  }

  /* ----------------------------------------------- passers-by ------------------------------------------------------ */

  /** How many people are about. Nobody is, while nobody can speak for them. */
  setCrowd(count: number): void {
    this.crowd = Math.min(count, BODIES);
    this.wake(200);
  }
  hold(id: string | null): void {
    for (const stroller of this.strollers) stroller.stopped = stroller.id === id;
    this.wake(300);
  }

  private stroll(dt: number, time: number): void {
    const far = (at: Point): number => Math.hypot(at[0] - this.at[0], at[1] - this.at[1]);
    this.strollers = this.strollers.filter((stroller, i) => {
      if (stroller.stopped) {
        stroller.body.walker.pose(0, 0);
        return true;
      }
      stroller.along += stroller.direction * stroller.speed * dt;
      const { at, dir } = this.sidewalk(stroller);
      // Two people on a pavement make room for each other.
      const gap = far(at);
      if (gap < 0.85) {
        const push = (0.85 - gap) / Math.max(gap, 0.05);
        at[0] += (at[0] - this.at[0]) * push;
        at[1] += (at[1] - this.at[1]) * push;
      }
      const ended = stroller.along < 0 || stroller.along > stroller.length || far(at) > 85 || i >= this.crowd;
      const bump = this.solid.blocked(at, 0.3) || this.lanes.has(at, -0.4);
      stroller.body.walker.group.visible = !bump;
      stroller.body.walker.group.position.set(at[0], 0, -at[1]);
      stroller.body.walker.group.rotation.y = Math.PI - Math.atan2(dir[0], dir[1]);
      stroller.body.walker.pose((time / 1000) * stroller.speed * 1.35 + i, 0.9);
      if (ended) this.scene.remove(stroller.body.walker.group);
      return !ended;
    });
    if (this.strollers.length >= this.crowd || !this.city || time - this.askedAt < 200) return;
    this.askedAt = time;
    const seed = `passer:${Math.floor(time)}`;
    const r = rng(seed);
    const roads = this.city.roads
      .filter(({ walk }) => walk)
      .map((road) => ({ road, ...closest(road.line, this.at) }))
      .filter(({ away }) => away < 70);
    if (!roads.length) return;
    // Most of the people one notices share the street one is in, and some come the other way.
    const here = roads.reduce((best, one) => (one.away < best.away ? one : best));
    const near = here.away < 25 && r.chance(0.7);
    const { road, along } = near ? here : r.pick(roads);
    const length = lengthOf(road.line);
    const first = this.frameCount < 400;
    const ahead = r.pick([-1, 1]) * r.float(first ? 7 : 42, first ? 45 : 75);
    const plan: Omit<Stroller, 'body'> = {
      id: seed,
      road,
      length,
      side: r.pick([-1, 1]) * (road.width / 2 + road.walk * r.float(0.45, 0.8)),
      direction: near && r.chance(0.7) ? (ahead > 0 ? -1 : 1) : r.pick([1, -1] as const),
      along: along + ahead,
      speed: r.float(1.05, 1.55),
      stopped: false
    };
    if (plan.along < 0 || plan.along > length) return;
    const { at } = this.sidewalk(plan);
    // They come from around the corner, not out of thin air, except when the street is looked at for the first time.
    const distance = far(at);
    if (distance > 80 || distance < (first ? 5 : 40) || this.solid.blocked(at, 0.4)) return;
    const body = this.freeBody(seed, time);
    if (!body) return;
    body.walker.group.visible = false;
    this.strollers.push({ ...plan, body });
    this.scene.add(body.walker.group);
  }
  private frameCount = 0;
  private askedAt = 0;
  private readonly bodies: Body[] = [];
  private bodyAt = 0;

  /** Somebody who is not on this street now. New ones are made one after the other, with a breath in between. */
  private freeBody(seed: string, time: number): Body | undefined {
    if (this.bodies.length < BODIES && time > this.bodyAt) {
      const look = strangerLook(seed, this.options.countryCode);
      const body = { look, walker: walker(look) };
      this.bodies.push(body);
      this.bodyAt = performance.now() + 1200;
      return body;
    }
    return this.bodies.find((one) => !this.strollers.some(({ body }) => body === one));
  }

  private sidewalk({ road, along, side, direction }: Omit<Stroller, 'body'>): { at: Point; dir: Point } {
    const { at, dir } = alongLine(road.line, along);
    return {
      at: [at[0] + dir[1] * side, at[1] - dir[0] * side],
      dir: [dir[0] * direction, dir[1] * direction]
    };
  }

  /* -------------------------------------------------- control ------------------------------------------------------ */

  private listen(): void {
    const { canvas } = this.options;
    const on = <K extends keyof HTMLElementEventMap>(
      target: HTMLElement | Window,
      type: K,
      run: (event: HTMLElementEventMap[K]) => void,
      options?: AddEventListenerOptions
    ): void => {
      target.addEventListener(type, run as EventListener, options);
      this.stop.push(() => target.removeEventListener(type, run as EventListener));
    };
    const typing = (event: KeyboardEvent): boolean =>
      event.target instanceof HTMLElement &&
      !!event.target.closest('input,textarea,select,[contenteditable=true],[role=dialog]');
    on(window, 'keydown', (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey || typing(event) || !canvas.offsetParent) return;
      if (!/^(Key[WASDQE]|Arrow(Up|Down|Left|Right)|Shift(Left|Right))$/.test(event.code)) return;
      if (event.code.startsWith('Arrow')) event.preventDefault();
      this.keys.add(event.code);
      this.wake(500);
    });
    on(window, 'keyup', (event) => void this.keys.delete(event.code));
    on(window, 'blur', () => this.keys.clear());
    let down: { x: number; y: number; moved: boolean; id: number } | null = null;
    const pointers = new Map<number, Point>();
    let pinch = 0;
    on(canvas, 'pointerdown', (event) => {
      canvas.setPointerCapture(event.pointerId);
      pointers.set(event.pointerId, [event.clientX, event.clientY]);
      down = { x: event.clientX, y: event.clientY, moved: pointers.size > 1, id: event.pointerId };
      pinch = 0;
    });
    on(canvas, 'pointermove', (event) => {
      const before = pointers.get(event.pointerId);
      if (!before) return;
      pointers.set(event.pointerId, [event.clientX, event.clientY]);
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const wide = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (pinch) this.zoom = clamp((this.zoom * pinch) / wide, 0.55, 2.4);
        pinch = wide;
        return this.wake(200);
      }
      if (down && !down.moved && Math.hypot(event.clientX - down.x, event.clientY - down.y) < 7) return;
      if (down) down.moved = true;
      const scale = 150 / Math.max(280, canvas.clientWidth);
      this.yaw -= (event.clientX - before[0]) * scale;
      this.tilt = clamp(this.tilt + (event.clientY - before[1]) * scale * 0.7, -14, 62);
      this.dragged = performance.now();
      this.wake(300);
    });
    const up = (event: PointerEvent): void => {
      pointers.delete(event.pointerId);
      if (down && !down.moved && down.id === event.pointerId && event.type === 'pointerup') this.tap(event);
      down = null;
    };
    on(canvas, 'pointerup', up);
    on(canvas, 'pointercancel', up);
    on(
      canvas,
      'wheel',
      (event) => {
        event.preventDefault();
        this.zoom = clamp(this.zoom * Math.exp(event.deltaY * 0.0012), 0.55, 2.4);
        this.wake(200);
      },
      { passive: false }
    );
  }

  private tap(event: PointerEvent): void {
    const box = this.options.canvas.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(
      new THREE.Vector2(
        ((event.clientX - box.left) / box.width) * 2 - 1,
        1 - ((event.clientY - box.top) / box.height) * 2
      ),
      this.camera
    );
    const { origin, direction } = ray.ray;
    const to = direction.y < -0.01 ? -origin.y / direction.y : 120;
    // The first wall in the way counts, not what is behind it.
    let reach = Math.min(to, 160);
    const from: Point = [origin.x, -origin.z];
    for (let d = 1.5; d < reach; d += 0.6) {
      const at: Point = [from[0] + direction.x * d, from[1] - direction.z * d];
      if (this.solid.blocked(at, 0.1)) {
        reach = d - 0.8;
        break;
      }
    }
    this.walkTo(this.local.from([from[0] + direction.x * reach, from[1] - direction.z * reach]));
  }

  walkTo(spot: Spot): void {
    const goal = this.local.to(spot);
    const far = Math.hypot(goal[0] - this.at[0], goal[1] - this.at[1]);
    const path = far > 420 ? null : this.solid.path(this.at, goal);
    this.route = path ?? [];
    if (!path) this.options.onWalkEnd(false);
    this.wake(500);
  }
  get walking(): boolean {
    return this.route.length > 0;
  }
  halt(): void {
    this.route = [];
    this.keys.clear();
    this.stick = [0, 0];
  }
  turn(degrees: number): void {
    this.yaw += degrees;
    this.dragged = performance.now();
    this.wake(300);
  }
  face(spot: Spot): void {
    const to = this.local.to(spot);
    this.yaw = this.heading = Math.atan2(to[0] - this.at[0], to[1] - this.at[1]) / RAD;
    this.wake(300);
  }
  spot(): Spot & { heading: number } {
    return { ...this.local.from(this.at), heading: ((this.heading % 360) + 360) % 360 };
  }

  private wish(): { way: Point | null; run: boolean } {
    const has = (...codes: string[]): boolean => codes.some((code) => this.keys.has(code));
    const right = Number(has('KeyD', 'ArrowRight')) - Number(has('KeyA', 'ArrowLeft')) + this.stick[0];
    const ahead = Number(has('KeyW', 'ArrowUp')) - Number(has('KeyS', 'ArrowDown')) + this.stick[1];
    const force = Math.hypot(right, ahead);
    if (force > 0.12) {
      this.route = [];
      const angle = this.yaw * RAD;
      return {
        way: [
          (Math.sin(angle) * ahead + Math.cos(angle) * right) / force,
          (Math.cos(angle) * ahead - Math.sin(angle) * right) / force
        ],
        run: has('ShiftLeft', 'ShiftRight') || Math.hypot(...this.stick) > 0.93
      };
    }
    while (
      this.route.length &&
      Math.hypot(this.route[0][0] - this.at[0], this.route[0][1] - this.at[1]) < 0.35
    ) {
      this.route.shift();
      if (!this.route.length) this.options.onWalkEnd(true);
    }
    const [next] = this.route;
    if (!next) return { way: null, run: false };
    const length = Math.hypot(next[0] - this.at[0], next[1] - this.at[1]);
    let left = length;
    for (let i = 1; i < this.route.length; i++)
      left += Math.hypot(this.route[i][0] - this.route[i - 1][0], this.route[i][1] - this.route[i - 1][1]);
    return { way: [(next[0] - this.at[0]) / length, (next[1] - this.at[1]) / length], run: left > 70 };
  }

  private walk(dt: number): boolean {
    if (this.keys.has('KeyQ')) this.yaw -= 80 * dt;
    if (this.keys.has('KeyE')) this.yaw += 80 * dt;
    const { way, run } = this.wish();
    this.effort += ((way ? (run ? 2 : 1) : 0) - this.effort) * Math.min(1, dt * 8);
    if (!way) {
      if (this.effort < 0.02) this.effort = 0;
      return this.effort > 0;
    }
    const speed = run ? RUN : WALK;
    const before = this.at;
    const next = this.solid.step(before, [way[0] * speed * dt, way[1] * speed * dt]);
    const drowned = this.overWater(next) && !this.overWater(before);
    if (!drowned) this.at = next;
    const moved = Math.hypot(this.at[0] - before[0], this.at[1] - before[1]);
    if (this.route.length && moved < speed * dt * 0.05 && ++this.stuck > 40) {
      this.route = [];
      this.options.onWalkEnd(false);
    } else if (moved > speed * dt * 0.05) this.stuck = 0;
    this.phase += moved / (run ? 1.25 : 0.74);
    const wanted = Math.atan2(way[0], way[1]) / RAD;
    this.heading += (((wanted - this.heading + 540) % 360) - 180) * Math.min(1, dt * 9);
    // The view swings behind the walker unless the player is looking around.
    if (performance.now() - this.dragged > 1400) {
      const back = ((this.heading - this.yaw + 540) % 360) - 180;
      if (Math.abs(back) < 140) this.yaw += back * Math.min(1, dt * (this.route.length ? 1.6 : 0.9));
    }
    return true;
  }
  private stuck = 0;

  private overWater(at: Point): boolean {
    return (
      !!this.city?.areas.some(
        ({ kind, rings }) =>
          kind === 'water' && within(rings[0], at) && !rings.slice(1).some((hole) => within(hole, at))
      ) && !this.lanes.has(at, 4)
    );
  }

  /* -------------------------------------------------- picture ------------------------------------------------------ */

  /** Draw for a while: something changed. */
  wake(ms: number): void {
    this.dirtyUntil = Math.max(this.dirtyUntil, performance.now() + ms);
  }

  private tick = (time: number): void => {
    this.frame = requestAnimationFrame(this.tick);
    const { canvas } = this.options;
    if (!canvas.offsetParent || document.visibilityState !== 'visible') {
      this.last = 0;
      return;
    }
    const moving =
      this.route.length > 0 || this.keys.size > 0 || Math.hypot(...this.stick) > 0.12 || this.effort > 0;
    const alive =
      this.strollers.some(({ stopped }) => !stopped) || !!this.weather || this.strollers.length < this.crowd;
    // A still street is not drawn again; one with people in it gets by with fewer pictures while the player stands.
    const pause = moving || time < this.dirtyUntil ? 0 : alive ? 45 : 1000;
    if (this.last && time - this.last < pause) return;
    const dt = Math.min(0.5, this.last ? (time - this.last) / 1000 : 0.016);
    this.last = time;
    this.frameCount++;
    // A slow device walks as fast as any other, in several steps, so that no wall is skipped.
    let walked = false;
    for (let left = dt; left > 0; left -= 0.08) walked = this.walk(Math.min(left, 0.08)) || walked;
    if (this.crowd || this.strollers.length) this.stroll(dt, time);
    this.fall(dt, time);
    this.draw(dt);
    this.measure(dt, moving);
    const [x, y] = this.toldAt;
    if (
      (walked && time - this.told > 700) ||
      (!walked && Math.hypot(x - this.at[0], y - this.at[1]) > 0.05)
    ) {
      this.told = time;
      this.toldAt = [...this.at];
      this.options.onMove(this.local.from(this.at), this.spot().heading);
    }
  };

  /** Weak graphics get a coarser picture instead of a stuttering one. */
  private measure(dt: number, moving: boolean): void {
    if (!moving || this.frameCount < 20) return;
    this.slow = this.slow * 0.94 + dt * 0.06;
    if (this.slow > 0.045 && this.quality > 0.5) {
      this.quality -= 0.25;
      this.slow = 0.02;
      if (this.quality < 0.8) {
        this.sun.shadow.mapSize.set(1024, 1024);
        this.sun.shadow.map?.dispose();
        this.sun.shadow.map = null;
      }
    }
  }

  private draw(dt: number): void {
    const { canvas } = this.options;
    const { clientWidth: width, clientHeight: height } = canvas;
    if (!width || !height) return;
    const ratio = Math.min(window.devicePixelRatio, 2) * this.quality;
    if (canvas.width !== Math.floor(width * ratio) || canvas.height !== Math.floor(height * ratio)) {
      this.renderer.setPixelRatio(ratio);
      this.renderer.setSize(width, height, false);
      this.camera.aspect = width / height;
      this.camera.fov = width > height ? 48 : 62;
      this.camera.updateProjectionMatrix();
    }
    const [x, y] = this.at;
    this.figure.group.position.set(x, 0, -y);
    this.figure.group.rotation.y = Math.PI - this.heading * RAD;
    this.figure.pose(this.phase, this.effort);

    const back = (this.yaw + 180) * RAD;
    const wanted = 4.8 * this.zoom;
    const flat = wanted * Math.cos(this.tilt * RAD);
    const free = Math.max(0.9, this.solid.sight(this.at, back, flat + 0.5) - 0.5);
    this.distance +=
      (Math.min(flat, free) - this.distance) *
      (free < this.distance || !this.settled ? 1 : Math.min(1, dt * 4));
    this.settled = true;
    // Pressed against a wall, one looks over the shoulder from above.
    const squeeze = 1 - this.distance / flat;
    const eye = 1.62 + wanted * Math.sin(this.tilt * RAD) + squeeze * 0.75;
    this.camera.position.set(
      x + Math.sin(back) * this.distance,
      Math.max(0.4, eye),
      -(y + Math.cos(back) * this.distance)
    );
    const ahead = 2.6 + squeeze * 7;
    this.camera.lookAt(
      x - Math.sin(back) * ahead,
      1.5 - Math.sin(this.tilt * RAD) * 0.8,
      -(y - Math.cos(back) * ahead)
    );
    this.dome.position.copy(this.camera.position);

    const ground = Math.hypot(this.sunWay.x, this.sunWay.z);
    const reach = Math.min(160, 60 / Math.max(0.15, this.sunWay.y));
    this.sun.target.position.set(x - Math.sin(back) * 22, 0, -(y - Math.cos(back) * 22));
    this.sun.position.copy(this.sun.target.position).addScaledVector(this.sunWay, reach + ground * 60);
    this.renderer.render(this.scene, this.camera);
    this.report(width, height);
  }

  private report(width: number, height: number): void {
    const project = (at: Point, up: number): { x: number; y: number; ahead: boolean } => {
      const point = new THREE.Vector3(at[0], up, -at[1]).project(this.camera);
      return {
        x: ((point.x + 1) / 2) * width,
        y: ((1 - point.y) / 2) * height,
        ahead: point.z < 1 && Math.abs(point.x) < 1.05 && Math.abs(point.y) < 1
      };
    };
    const eye: Point = [this.camera.position.x, -this.camera.position.z];
    const seen = (at: Point): boolean => {
      const dx = at[0] - eye[0];
      const dy = at[1] - eye[1];
      const far = Math.hypot(dx, dy);
      return this.solid.sight(eye, Math.atan2(dx, dy), far) > far - 1.6;
    };
    const signs = this.doors
      .map(({ door, stand }) => ({
        door,
        stand,
        distance: Math.hypot(stand[0] - this.at[0], stand[1] - this.at[1])
      }))
      .filter(({ distance }) => distance < 95)
      .sort((a, b) => a.distance - b.distance)
      .slice(0, 24)
      .map(({ door, stand, distance }): Sign => {
        const { x, y, ahead } = project(stand, 3.1 + Math.min(4, distance * 0.05));
        return {
          id: door.key,
          name: door.name,
          className: door.className,
          subclass: door.subclass,
          spot: door.spot,
          door: this.local.from(stand),
          distance,
          x,
          y,
          visible: ahead && seen(stand)
        };
      });
    const passers = this.strollers.map((stroller): Passer => {
      const { position, visible } = stroller.body.walker.group;
      const at: Point = [position.x, -position.z];
      const { x, y, ahead } = project(at, 1);
      return {
        id: stroller.id,
        look: stroller.body.look,
        distance: Math.hypot(at[0] - this.at[0], at[1] - this.at[1]),
        x,
        y,
        visible: visible && ahead && seen(at)
      };
    });
    this.options.onFrame(signs, passers);
  }

  /** Metres from the point the city was last read around; the map should follow the player. */
  strayed(): number {
    return metresBetween(this.options.start, this.local.from(this.at));
  }

  dispose(): void {
    cancelAnimationFrame(this.frame);
    for (const run of this.stop) run();
    for (const { walker: one } of this.bodies) disposeTree(one.group);
    disposeTree(this.scene);
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
