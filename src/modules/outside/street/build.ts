import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { hash, rng } from '@/kernel/rng';
import type { Obstacles } from '../engine/walking';
import type { Point } from '../engine/geo';
import type { Area, Building, City, Road } from './city';

/* East is +x, north is -z, up is +y. One unit is a metre. */

const unit = (a: Point, b: Point): { dir: Point; length: number } => {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  return { dir: length ? [(b[0] - a[0]) / length, (b[1] - a[1]) / length] : [0, 1], length };
};
export const area = (ring: Point[]): number => {
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++)
    sum += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  return sum / 2;
};
/** Without the repeated last point, counter-clockwise for `positive`. */
function tidy(ring: Point[], positive: boolean): Point[] {
  const [first] = ring;
  const last = ring[ring.length - 1];
  const open = first[0] === last[0] && first[1] === last[1] ? ring.slice(0, -1) : ring;
  return area(open) > 0 === positive ? open : [...open].reverse();
}

function triangles(rings: Point[][]): { points: Point[]; faces: number[][] } {
  const [outer, ...holes] = rings.map((ring, i) => tidy(ring, i === 0));
  const vectors = (ring: Point[]): THREE.Vector2[] => ring.map(([x, y]) => new THREE.Vector2(x, y));
  return {
    points: [outer, ...holes].flat(),
    faces: THREE.ShapeUtils.triangulateShape(vectors(outer), holes.map(vectors))
  };
}

/* ----------------------------------------------------- buildings --------------------------------------------------- */

const LOW = [
  '#e6d9c2',
  '#d9c7b8',
  '#c9d3d2',
  '#e9e4da',
  '#cdb9a5',
  '#b9c4b1',
  '#dcc6a0',
  '#b8b3ad',
  '#c98d74',
  '#a9b7c4',
  '#e8d3cd',
  '#8f9ba3'
];
const MID = ['#b8a08a', '#a4654c', '#c8bfb0', '#96705c', '#bdb8af', '#d6cdbb', '#8d8f92', '#a9a196'];
const HIGH = ['#aeb6bd', '#c5c3bd', '#8e9aa5', '#d2cec4', '#77838e', '#b3a593'];

/** Fronts and roofs of a block, in one draw call. `shops` says which buildings have a shop on the ground floor. */
export function blockGeometry(buildings: Building[], shops: Set<string>): THREE.BufferGeometry | null {
  const position: number[] = [];
  const normal: number[] = [];
  const colours: number[] = [];
  const wall: number[] = [];
  const look: number[] = [];
  const colour = new THREE.Color();
  for (const { key, rings, base, height, colour: known } of buildings) {
    const r = rng(key);
    const seed = r.float(0, 1);
    colour.set(
      known && /^#[\da-f]{6}$/i.test(known) ? known : r.pick(height < 14 ? LOW : height < 38 ? MID : HIGH)
    );
    const shop = shops.has(key) ? 1 : 0;
    const put = (x: number, y: number, z: number, n: [number, number, number], w: number[]): void => {
      position.push(x, y, z);
      normal.push(...n);
      colours.push(colour.r, colour.g, colour.b);
      wall.push(...w);
      look.push(seed, shop);
    };
    for (const [i, raw] of rings.entries()) {
      const ring = tidy(raw, i === 0);
      for (let a = 0; a < ring.length; a++) {
        const from = ring[a];
        const to = ring[(a + 1) % ring.length];
        const { dir, length } = unit(from, to);
        if (length < 0.05) continue;
        const n: [number, number, number] = [dir[1], 0, dir[0]];
        const corner = (p: Point, u: number, y: number): void =>
          put(p[0], y, -p[1], n, [u, y, length, height]);
        corner(from, 0, base);
        corner(to, length, base);
        corner(to, length, height);
        corner(from, 0, base);
        corner(to, length, height);
        corner(from, 0, height);
      }
    }
    const roof = triangles(rings);
    colour.lerp(new THREE.Color('#8b8a87'), 0.75);
    for (const face of roof.faces)
      for (const i of face) {
        const [x, y] = roof.points[i];
        put(x, height, -y, [0, 1, 0], [x, y, 0, 0]);
      }
  }
  if (!position.length) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  geometry.setAttribute('wall', new THREE.Float32BufferAttribute(wall, 4));
  geometry.setAttribute('look', new THREE.Float32BufferAttribute(look, 2));
  geometry.computeBoundingSphere();
  return geometry;
}

/* -------------------------------------------------------- ground --------------------------------------------------- */

class Flat {
  private at: number[] = [];
  triangle(a: Point, b: Point, c: Point): void {
    for (const [x, y] of [a, b, c]) this.at.push(x, 0, -y);
  }
  quad(a: Point, b: Point, c: Point, d: Point): void {
    this.triangle(a, b, c);
    this.triangle(a, c, d);
  }
  /** A strip along a segment, `off` metres to its right. */
  strip(a: Point, b: Point, half: number, off = 0): void {
    const { dir } = unit(a, b);
    const right: Point = [dir[1], -dir[0]];
    const p = (at: Point, side: number): Point => [
      at[0] + right[0] * (off + side),
      at[1] + right[1] * (off + side)
    ];
    this.quad(p(a, half), p(b, half), p(b, -half), p(a, -half));
  }
  disc([x, y]: Point, radius: number, sides = 14): void {
    for (let i = 0; i < sides; i++) {
      const [a, b] = [i, i + 1].map((n): Point => {
        const angle = (n / sides) * 2 * Math.PI;
        return [x + Math.cos(angle) * radius, y + Math.sin(angle) * radius];
      });
      this.triangle([x, y], a, b);
    }
  }
  line(points: Point[], half: number): void {
    if (half <= 0) return;
    for (let i = 1; i < points.length; i++) this.strip(points[i - 1], points[i], half);
    for (const point of points) this.disc(point, half);
  }
  area({ rings }: Area): void {
    const { points, faces } = triangles(rings);
    for (const [a, b, c] of faces) this.triangle(points[a], points[b], points[c]);
  }
  geometry(): THREE.BufferGeometry | null {
    if (!this.at.length) return null;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.at, 3));
    const up = new Float32Array(this.at.length);
    for (let i = 1; i < up.length; i += 3) up[i] = 1;
    geometry.setAttribute('normal', new THREE.BufferAttribute(up, 3));
    return geometry;
  }
}

export type Layer =
  | 'grass'
  | 'pitch'
  | 'plaza'
  | 'water'
  | 'path'
  | 'pavement'
  | 'kerb'
  | 'service'
  | 'asphalt'
  | 'white'
  | 'yellow';

export interface Junction {
  at: Point;
  /** Half the width of the widest street there. */
  half: number;
  arms: { dir: Point; half: number }[];
}

const corner = ([x, y]: Point): string => `${Math.round(x)},${Math.round(y)}`;

export function junctionsOf(roads: Road[]): Junction[] {
  const at = new Map<string, Junction>();
  for (const { line, width, kind } of roads) {
    if (kind !== 'road') continue;
    line.forEach((point, i) => {
      const key = corner(point);
      const junction = at.get(key) ?? { at: point, half: 0, arms: [] };
      junction.half = Math.max(junction.half, width / 2);
      for (const next of [line[i - 1], line[i + 1]]) {
        if (!next) continue;
        const { dir, length } = unit(point, next);
        const twin = junction.arms.some((arm) => arm.dir[0] * dir[0] + arm.dir[1] * dir[1] > 0.96);
        if (length > 1 && !twin) junction.arms.push({ dir, half: width / 2 });
      }
      at.set(key, junction);
    });
  }
  return [...at.values()].filter(({ arms }) => arms.length > 2);
}

/** Streets with pavements, markings and crossings. */
export function groundLayers(
  city: City,
  junctions: Junction[],
  yellowLines: boolean
): Map<Layer, THREE.BufferGeometry> {
  const layers = new Map<Layer, Flat>();
  const on = (layer: Layer): Flat => {
    let flat = layers.get(layer);
    if (!flat) layers.set(layer, (flat = new Flat()));
    return flat;
  };
  for (const piece of city.areas) on(piece.kind === 'wood' ? 'grass' : piece.kind).area(piece);
  for (const { line, width, walk, kind, busy, oneway } of city.roads) {
    if (kind === 'path') {
      on('path').line(line, walk / 2);
      continue;
    }
    if (kind === 'service') {
      on('service').line(line, width / 2);
      continue;
    }
    on('pavement').line(line, width / 2 + walk);
    on('kerb').line(line, width / 2 + 0.22);
    on('asphalt').line(line, width / 2);
    // Dashes stop where streets meet.
    for (let i = 1; i < line.length; i++) {
      const { dir, length } = unit(line[i - 1], line[i]);
      const mark = (from: number, to: number, off: number, half: number, layer: Layer): void => {
        const p = (d: number): Point => [line[i - 1][0] + dir[0] * d, line[i - 1][1] + dir[1] * d];
        const middle = p((from + to) / 2);
        if (
          junctions.some(({ at, half: size }) => Math.hypot(at[0] - middle[0], at[1] - middle[1]) < size + 6)
        )
          return;
        on(layer).strip(p(from), p(to), half, off);
      };
      for (let d = 0; d < length; d += 3) {
        const to = Math.min(length, d + 3);
        if (busy && !oneway)
          for (const off of [-0.16, 0.16]) mark(d, to, off, 0.06, yellowLines ? 'yellow' : 'white');
        if (busy && Math.floor(d / 3) % 3 === 0)
          for (const off of width > 11.5 ? [-3.3, 3.3] : oneway ? [0] : []) mark(d, to, off, 0.06, 'white');
        if (!busy && !oneway && width > 8 && !yellowLines && Math.floor(d / 3) % 3 === 0)
          mark(d, to, 0, 0.05, 'white');
      }
    }
  }
  for (const { at, half, arms } of junctions) {
    if (half < 5 && hash(corner(at)) % 5 === 0) continue;
    for (const { dir, half: size } of arms) {
      const right: Point = [dir[1], -dir[0]];
      for (let off = -size + 0.7; off < size - 0.4; off += 1.15) {
        const p = (d: number): Point => [
          at[0] + dir[0] * d + right[0] * off,
          at[1] + dir[1] * d + right[1] * off
        ];
        on('white').strip(p(half + 1.6), p(half + 4.4), 0.27);
      }
    }
  }
  return new Map(
    [...layers].flatMap(([name, flat]) => {
      const geometry = flat.geometry();
      return geometry ? [[name, geometry] as const] : [];
    })
  );
}

/* ------------------------------------------------------- furniture ------------------------------------------------- */

export interface Thing {
  at: Point;
  /** Degrees clockwise from north. */
  heading: number;
  seed: number;
}
export interface Furniture {
  trees: Thing[];
  lamps: Thing[];
  cars: Thing[];
}

/** Finds the street under a point without looking at all of them. */
export class Lanes {
  private cells = new Map<string, { a: Point; b: Point; half: number }[]>();
  constructor(roads: Road[]) {
    for (const { line, width } of roads)
      if (width)
        for (let i = 1; i < line.length; i++) {
          const piece = { a: line[i - 1], b: line[i], half: width / 2 };
          const [x0, x1] = [piece.a[0], piece.b[0]].sort((p, q) => p - q);
          const [y0, y1] = [piece.a[1], piece.b[1]].sort((p, q) => p - q);
          for (let x = Math.floor((x0 - 10) / 30); x <= Math.floor((x1 + 10) / 30); x++)
            for (let y = Math.floor((y0 - 10) / 30); y <= Math.floor((y1 + 10) / 30); y++) {
              const list = this.cells.get(`${x},${y}`);
              if (list) list.push(piece);
              else this.cells.set(`${x},${y}`, [piece]);
            }
        }
  }
  /** On a carriageway, or within `margin` metres of one. */
  has([x, y]: Point, margin = 0): boolean {
    return (this.cells.get(`${Math.floor(x / 30)},${Math.floor(y / 30)}`) ?? []).some(({ a, b, half }) => {
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const t = Math.min(1, Math.max(0, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)));
      return Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t) < half + margin;
    });
  }
}

/** Trees, lamps and parked cars where a street has room for them: always the same ones. */
export function furnish(city: City, junctions: Junction[], solid: Obstacles, lanes: Lanes): Furniture {
  const found: Furniture = { trees: [], lamps: [], cars: [] };
  const clear = (at: Point, distance: number): boolean =>
    !junctions.some(
      (junction) => Math.hypot(junction.at[0] - at[0], junction.at[1] - at[1]) < junction.half + distance
    );
  for (const { key, line, width, walk, kind, busy } of city.roads) {
    if (kind !== 'road' || !walk) continue;
    const r = rng(`furniture:${key}`);
    const leafy = r.float(0, 1) < 0.7;
    const parking = !busy || r.float(0, 1) < 0.5;
    for (let i = 1; i < line.length; i++) {
      const { dir, length } = unit(line[i - 1], line[i]);
      const right: Point = [dir[1], -dir[0]];
      const at = (d: number, off: number): Point => [
        line[i - 1][0] + dir[0] * d + right[0] * off,
        line[i - 1][1] + dir[1] * d + right[1] * off
      ];
      const heading = (Math.atan2(dir[0], dir[1]) * 180) / Math.PI;
      for (const side of [-1, 1]) {
        if (leafy)
          for (let d = r.float(4, 12); d < length; d += r.float(9, 17)) {
            const spot = at(d, side * (width / 2 + 0.85));
            if (clear(spot, 7) && !solid.blocked(spot, 1.3) && !lanes.has(spot, 0.3))
              found.trees.push({ at: spot, heading: r.float(0, 360), seed: r.float(0, 1) });
          }
        for (let d = side > 0 ? 9 : 24; d < length; d += 30) {
          const spot = at(d, side * (width / 2 + 0.5));
          if (clear(spot, 4) && !solid.blocked(spot, 0.4) && !lanes.has(spot, 0.2))
            found.lamps.push({ at: spot, heading: heading + (side > 0 ? -90 : 90), seed: 0 });
        }
        if (parking)
          for (let d = r.float(3, 8); d < length - 3; d += r.float(5.6, 7.2)) {
            if (r.float(0, 1) < 0.38) continue;
            const spot = at(d, side * (width / 2 - 1.05));
            if (clear(spot, 8) && !solid.blocked(spot, 1))
              found.cars.push({ at: spot, heading: heading + (side > 0 ? 0 : 180), seed: r.float(0, 1) });
          }
      }
    }
  }
  for (const { rings, kind, key } of city.areas) {
    if (kind !== 'wood' && kind !== 'grass') continue;
    const [ring] = rings;
    const xs = ring.map(([x]) => x);
    const ys = ring.map(([, y]) => y);
    const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    const r = rng(`wood:${key}`);
    const wanted = Math.min(260, Math.abs(area(ring)) / (kind === 'wood' ? 90 : 420));
    for (let i = 0; i < wanted; i++) {
      const spot: Point = [r.float(box[0], box[2]), r.float(box[1], box[3])];
      if (within(ring, spot) && !solid.blocked(spot, 1.5) && !lanes.has(spot, 2))
        found.trees.push({ at: spot, heading: r.float(0, 360), seed: r.float(0.3, 1) });
    }
  }
  return found;
}

export function within(ring: Point[], [x, y]: Point): boolean {
  let odd = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) odd = !odd;
  }
  return odd;
}

const painted = (geometry: THREE.BufferGeometry, colour: string): THREE.BufferGeometry => {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  const c = new THREE.Color(colour);
  const count = flat.getAttribute('position').count;
  const colours = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) colours.set([c.r, c.g, c.b], i * 3);
  flat.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  flat.deleteAttribute('uv');
  return flat;
};

export function treeGeometry(): { trunk: THREE.BufferGeometry; crown: THREE.BufferGeometry } {
  const r = rng('tree');
  const trunk = painted(new THREE.CylinderGeometry(0.09, 0.15, 2.6, 7).translate(0, 1.3, 0), '#5d4a3a');
  const blobs = Array.from({ length: 6 }, (_, i) => {
    const angle = (i / 6) * 6.28;
    const ball = new THREE.IcosahedronGeometry(r.float(0.95, 1.35), 3);
    ball.deleteAttribute('normal');
    ball.deleteAttribute('uv');
    const blob = mergeVertices(ball);
    const p = blob.getAttribute('position');
    for (let n = 0; n < p.count; n++) {
      const [x, y, z] = [p.getX(n), p.getY(n), p.getZ(n)];
      const bump = 1 + 0.13 * Math.sin(x * 5.1 + i) * Math.sin(y * 4.7) + 0.09 * Math.sin(z * 8.3 + x * 6.1);
      p.setXYZ(n, x * bump, y * bump * 0.86, z * bump);
    }
    blob.computeVertexNormals();
    blob.translate(
      i ? Math.cos(angle) * 0.85 : 0,
      i ? 3.35 + (i % 3) * 0.55 : 4.5,
      i ? Math.sin(angle) * 0.85 : 0
    );
    return painted(blob, i % 2 ? '#5d7f45' : '#6d9150');
  });
  return { trunk, crown: mergeGeometries(blobs) };
}

export function lampGeometry(): { pole: THREE.BufferGeometry; head: THREE.BufferGeometry } {
  return {
    pole: mergeGeometries([
      painted(new THREE.CylinderGeometry(0.05, 0.085, 6.6, 8).translate(0, 3.3, 0), '#3b4046'),
      painted(new THREE.CylinderGeometry(0.12, 0.14, 0.7, 8).translate(0, 0.35, 0), '#33373c'),
      painted(new THREE.BoxGeometry(0.07, 0.07, 1.7).translate(0, 6.55, 0.8), '#3b4046')
    ]),
    head: painted(new THREE.BoxGeometry(0.22, 0.1, 0.6).translate(0, 6.5, 1.55), '#ffffff')
  };
}

/** A small five-door: painted shell and everything dark (glass, tyres) apart. Points along +z. */
export function carGeometry(): {
  shell: THREE.BufferGeometry;
  dark: THREE.BufferGeometry;
  lights: THREE.BufferGeometry;
} {
  const side = (points: [number, number][], width: number, bevel: number): THREE.BufferGeometry => {
    const shape = new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z, y)));
    const geometry = new THREE.ExtrudeGeometry(shape, {
      depth: width - 2 * bevel,
      bevelEnabled: true,
      bevelSize: bevel,
      bevelThickness: bevel,
      bevelSegments: 2
    });
    geometry.translate(0, 0, -(width - 2 * bevel) / 2);
    return geometry.rotateY(-Math.PI / 2);
  };
  const shell = side(
    [
      [-2.02, 0.42],
      [-1.98, 0.92],
      [-1.55, 0.98],
      [0.95, 0.96],
      [1.75, 0.82],
      [2.02, 0.62],
      [2.04, 0.32],
      [-1.98, 0.3]
    ],
    1.76,
    0.09
  );
  const roof = side(
    [
      [-1.36, 1.36],
      [-1.2, 1.42],
      [0.1, 1.41],
      [0.34, 1.33],
      [0.2, 1.36],
      [-1.3, 1.33]
    ],
    1.36,
    0.05
  );
  const glass = side(
    [
      [-1.72, 0.96],
      [-1.36, 1.37],
      [0.24, 1.36],
      [1.02, 0.95]
    ],
    1.46,
    0.06
  );
  const wheels = [-1.28, 1.3].flatMap((z) =>
    [-0.8, 0.8].map((x) =>
      new THREE.CylinderGeometry(0.31, 0.31, 0.2, 16).rotateZ(Math.PI / 2).translate(x, 0.31, z)
    )
  );
  return {
    shell: mergeGeometries([painted(shell, '#ffffff'), painted(roof, '#ffffff')]),
    dark: mergeGeometries([
      painted(glass, '#20272d'),
      ...wheels.map((wheel) => painted(wheel, '#17181a')),
      painted(new THREE.BoxGeometry(1.7, 0.16, 3.9).translate(0, 0.3, 0), '#1b1c1e')
    ]),
    lights: mergeGeometries([
      painted(new THREE.BoxGeometry(0.34, 0.12, 0.05).translate(-0.6, 0.74, -2.08), '#a3161a'),
      painted(new THREE.BoxGeometry(0.34, 0.12, 0.05).translate(0.6, 0.74, -2.08), '#a3161a'),
      painted(new THREE.BoxGeometry(0.34, 0.12, 0.05).translate(-0.6, 0.66, 2.09), '#eef1f0'),
      painted(new THREE.BoxGeometry(0.34, 0.12, 0.05).translate(0.6, 0.66, 2.09), '#eef1f0')
    ])
  };
}
