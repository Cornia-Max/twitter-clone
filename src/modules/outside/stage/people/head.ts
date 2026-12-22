import * as THREE from 'three';
import { hash, rng } from '@/kernel/rng';
import { smooth } from './flesh';
import type { Flesh, Skin, V3, Weights } from './flesh';
import type { Traits } from './looks';

/** Head coordinates: origin between the ears, y up, z to the face, measured for a head of 0.233 m. */
const EYE: V3 = [0.0315, 0.006, 0.077];
const MOUTH_Y = -0.0485;

const bump = (x: number, y: number, cx: number, cy: number, sx: number, sy: number): number =>
  Math.exp(-(((x - cx) / sx) ** 2 + ((y - cy) / sy) ** 2) / 2);

/** Distance from the origin to an ellipsoid in a direction. */
function reach(d: V3, centre: V3, radii: V3): number {
  let [a, b, c] = [0, 0, -1];
  for (let i = 0; i < 3; i++) {
    a += (d[i] / radii[i]) ** 2;
    b += (d[i] * centre[i]) / radii[i] ** 2;
    c += (centre[i] / radii[i]) ** 2;
  }
  const inside = b * b - a * c;
  return inside < 0 ? 0 : (b + Math.sqrt(inside)) / a;
}

const blend = (a: number, b: number, k: number): number => {
  const h = Math.max(0, Math.min(1, 0.5 + (0.5 * (a - b)) / k));
  return b + (a - b) * h + k * h * (1 - h);
};

/** The skull and face without features, the base for skin as well as hair. */
export function skull(d: V3, t: Traits): number {
  const { wide, jaw } = t.face;
  const cranium = reach(d, [0, 0.038, -0.012], [0.0755 * wide, 0.082, 0.0965]);
  const face = reach(d, [0, -0.028, 0.02], [0.0645 * wide * (0.94 + 0.06 * jaw), 0.085, 0.0685]);
  const chin = reach(d, [0, -0.062, 0.03], [0.044 * jaw + t.build * 0.006, 0.0475, 0.05]);
  return blend(blend(cranium, face, 0.02), chin, 0.018);
}

/** Directions spaced more closely where the face needs detail. */
function grid(cols: number): { lon: number[]; lat: number[] } {
  const lon: number[] = [];
  for (let i = 0; i <= cols; i++) {
    const u = (i / cols) * 2 - 1;
    lon.push(Math.PI * (0.42 * u + 0.58 * u * u * u) * 1);
  }
  const lat: number[] = [];
  let v = -Math.PI / 2;
  while (v < Math.PI / 2 - 0.02) {
    lat.push(v);
    const y = Math.sin(v) * 0.09;
    const nearMouth = Math.exp(-(((y - MOUTH_Y) / 0.012) ** 2));
    const face = smooth(-0.09, -0.06, y) * (1 - smooth(0.03, 0.05, y));
    v += 0.15 - face * 0.085 - nearMouth * 0.04;
  }
  lat.push(Math.PI / 2);
  return { lon, lat };
}

const direction = (lon: number, lat: number): V3 => [
  Math.sin(lon) * Math.cos(lat),
  Math.sin(lat),
  Math.cos(lon) * Math.cos(lat)
];

/** `put` moves head coordinates to where the head sits in the body. */
export function buildHead(flesh: Flesh, t: Traits, put: (p: V3) => V3, size: number): void {
  const { face, age, fem } = t;
  const { lon, lat } = grid(54);
  const cols = lon.length;
  const position: number[] = [];
  const color: number[] = [];
  const weights: Weights[] = [];
  const index: number[] = [];
  const skin = new THREE.Color(t.skin);
  const warm = skin.clone().lerp(new THREE.Color('#b5432e'), 0.2);
  const shade = skin.clone().multiplyScalar(0.62);
  const lips = new THREE.Color(t.lips).lerp(new THREE.Color('#a23a3a'), fem > 0.6 ? 0.25 : 0);
  if (fem < 0.4) lips.lerp(skin, 0.4);
  const inner = new THREE.Color('#2c0f0e');
  const beard = new THREE.Color(t.hair).multiplyScalar(0.85);
  const old = age === 'older' ? 1 : age === 'middle' ? 0.45 : 0;
  const c = new THREE.Color();
  for (const v of lat)
    for (const u of lon) {
      const d = direction(u, v);
      const r = skull(d, t);
      const y = d[1] * r;
      let [x, z] = [d[0] * r, d[2] * r];
      const front = smooth(0.1, 0.55, d[2]);
      const ax = Math.abs(x);
      let out = 0;
      // Brow, sockets, cheekbones, muzzle, chin.
      out += 0.0035 * face.brow * bump(ax, y, 0.024, 0.0265, 0.019, 0.007);
      out -= 0.0115 * bump(ax, y, 0.031, 0.006, 0.0135, 0.0105);
      out -= 0.004 * bump(x, y, 0, 0.012, 0.007, 0.012);
      out += 0.004 * bump(ax, y, 0.043, -0.017, 0.015, 0.012) * (1 + t.build * 0.4);
      out -= (0.0035 - t.build * 0.004) * bump(ax, y, 0.04, -0.045, 0.012, 0.016);
      out += 0.0018 * bump(x, y, 0, -0.047, 0.024, 0.013);
      out += 0.0055 * bump(x, y, 0, -0.084, 0.015, 0.01) * face.jaw;
      out -= 0.003 * bump(x, y, 0, -0.066, 0.016, 0.005);
      // Nose: a ridge from the brow to the tip with wings.
      const down = smooth(0.02, -0.027, y);
      const under = smooth(-0.0385, -0.0275, y);
      const ridge = 0.0055 + 0.0195 * face.nose * down;
      out +=
        ridge *
        under *
        smooth(0.034, 0.016, y) *
        Math.exp(-((x / (0.0064 + 0.0026 * down * face.noseWide)) ** 2) / 2) *
        1.0;
      out += 0.0068 * under * bump(ax, y, 0.0112 * face.noseWide, -0.0285, 0.0052, 0.0062);
      // Lips.
      const upper = bump(x, y, 0, MOUTH_Y + 0.0042, 0.0165, 0.0029);
      const lower = bump(x, y, 0, MOUTH_Y - 0.0052, 0.0145, 0.0038);
      out += (0.0032 * upper + 0.0042 * lower) * face.lips;
      const seam =
        Math.exp(-(((y - MOUTH_Y - 0.0006 + ax * ax * 1.6) / 0.0011) ** 2)) * smooth(0.0265, 0.021, ax);
      out -= 0.003 * seam;
      z += out * front;
      x *= 1 - 0.02 * smooth(0.06, 0.09, y);
      const p = put([x * size, y * size, z * size]);
      position.push(...p);

      c.copy(skin);
      const inFront = smooth(0.25, 0.6, d[2]);
      c.lerp(
        warm,
        inFront * (0.5 * bump(ax, y, 0.042, -0.02, 0.016, 0.014) + 0.5 * bump(x, y, 0, -0.026, 0.012, 0.009))
      );
      c.lerp(
        shade,
        inFront *
          (0.4 * bump(ax, y, 0.031, 0.008, 0.013, 0.009) +
            0.5 * bump(ax, y, 0.009 * face.noseWide, -0.0355, 0.0035, 0.0022))
      );
      c.lerp(
        shade,
        inFront *
          old *
          (0.3 * bump(ax, y, 0.033, -0.009, 0.012, 0.003) +
            0.34 *
              Math.exp(-(((ax - 0.021 - (y + 0.03) * -0.55) / 0.0028) ** 2)) *
              smooth(-0.055, -0.04, y) *
              smooth(-0.022, -0.032, y))
      );
      const lipMask =
        Math.max(
          bump(x, y, 0, MOUTH_Y + 0.0036, 0.0165, 0.003),
          bump(x, y, 0, MOUTH_Y - 0.0052, 0.0148, 0.0042)
        ) * smooth(0.0265, 0.0225, ax);
      c.lerp(lips, Math.min(1, lipMask * 1.25) * inFront);
      c.lerp(inner, seam * 0.92 * inFront);
      if (t.beard !== 'none' && t.beard !== 'moustache') {
        const area = beardMask(ax, y, d[2]);
        c.lerp(beard, area * (t.beard === 'stubble' ? 0.42 : 0.7) * (1 - lipMask));
      }
      color.push(c.r, c.g, c.b);

      // The jaw swings below the seam of the lips and lets go towards the ears.
      const below = smooth(MOUTH_Y - 0.0002, MOUTH_Y - 0.0024, y + ax * ax * 1.6);
      const w = below * smooth(-0.015, 0.03, z) * smooth(0.075, 0.03, ax);
      const neck = smooth(-0.055, -0.095, y) * (1 - smooth(-0.01, 0.045, z)) * 0.6;
      weights.push([
        ['jaw', w * (1 - neck)],
        ['neck', neck],
        ['head', (1 - w) * (1 - neck)]
      ]);
    }
  for (let j = 0; j < lat.length - 1; j++)
    for (let i = 0; i < cols - 1; i++) {
      const [a, b, e, f] = [j * cols + i, j * cols + i + 1, (j + 1) * cols + i, (j + 1) * cols + i + 1];
      index.push(a, b, e, b, f, e);
    }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  geometry.setIndex(index);
  let at = 0;
  flesh.add(geometry, { color: t.skin, part: 1, rough: 0.56 }, () => weights[at++]);

  buildEyes(flesh, t, put, size);
  for (const side of [-1, 1]) buildEar(flesh, t, put, size, side);
}

function beardMask(ax: number, y: number, dz: number): number {
  const cheek = smooth(-0.022 - Math.max(0, 0.05 - ax) * 0.55, -0.04 - Math.max(0, 0.05 - ax) * 0.5, y);
  const lipGap = 1 - bump(ax, y, 0, MOUTH_Y, 0.021, 0.0062) * 1.25;
  return Math.max(0, cheek * smooth(-0.25, 0.1, dz) * Math.max(0, lipGap) * smooth(0.0, -0.03, y));
}

function buildEyes(flesh: Flesh, t: Traits, put: (p: V3) => V3, size: number): void {
  const r = 0.0122 * t.face.eye;
  const white = new THREE.Color('#e9e4dd');
  const iris = new THREE.Color(t.eyes);
  const skin = new THREE.Color(t.skin);
  const lidColor = `#${skin
    .clone()
    .multiplyScalar(t.fem > 0.7 ? 0.7 : 0.84)
    .getHexString()}`;
  const brow = `#${new THREE.Color(t.hair).lerp(new THREE.Color('#2a201b'), t.age === 'older' ? 0.1 : 0.35).getHexString()}`;
  for (const side of [-1, 1]) {
    const bone = side > 0 ? 'eyeL' : 'eyeR';
    const centre: V3 = [EYE[0] * side, EYE[1], EYE[2] - 0.0025];
    const ball = new THREE.SphereGeometry(r, 20, 18);
    ball.rotateX(Math.PI / 2);
    const p = ball.getAttribute('position');
    const colors: number[] = [];
    for (let i = 0; i < p.count; i++) {
      const off = Math.acos(Math.min(1, p.getZ(i) / r));
      const c =
        off < 0.2
          ? new THREE.Color('#0b0908')
          : off < 0.5
            ? iris.clone().multiplyScalar(0.7 + off * 0.8)
            : off < 0.56
              ? iris.clone().multiplyScalar(0.45)
              : white;
      colors.push(c.r, c.g, c.b);
    }
    ball.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    ball.scale(size, size, size);
    ball.translate(...put([centre[0] * size, centre[1] * size, centre[2] * size]));
    flesh.add(ball, { color: '#ffffff', part: 4, rough: 0.12 }, [[bone, 1]]);

    // Upper lid: a shell that turns down to blink; lower lid stays.
    for (const [upper, open] of [
      [true, 0.34],
      [false, 0.62]
    ] as const) {
      const lid = new THREE.SphereGeometry(
        r * 1.075,
        18,
        8,
        0,
        Math.PI * 2,
        0,
        Math.PI * (upper ? 0.5 : 0.36)
      );
      if (upper) lid.rotateX(-open);
      else {
        lid.rotateX(Math.PI + open * 0.1);
        lid.rotateX(0.12);
      }
      lid.scale(1.12 * size, size, size);
      lid.translate(...put([centre[0] * size, centre[1] * size, centre[2] * size]));
      flesh.add(lid, { color: lidColor, part: 1, rough: 0.6 }, [[upper ? 'lids' : 'head', 1]]);
    }
    if (t.fem > 0.5) {
      const lash: V3[] = [-0.9, -0.45, 0, 0.45, 0.9].map((a) =>
        put([
          (centre[0] + Math.sin(a) * r * 1.2) * size,
          (centre[1] + Math.sin(0.34) * r * 0.9 - Math.abs(a) * 0.0012) * size,
          (centre[2] + Math.cos(a) * r * 1.06) * size
        ])
      );
      flesh.wire(lash, 0.00075 * size, { color: '#1b1412', part: 4, rough: 0.9 }, [['lids', 1]], 10, 5);
    }
    const thick = 0.0021 * t.face.brow;
    const line: V3[] = [
      [0.0125, 0.0215, 0.0905],
      [0.023, 0.0268, 0.0885],
      [0.0355, 0.0268, 0.0815],
      [0.0455, 0.0205, 0.0705]
    ];
    const points = line.map(([x, y, z]) =>
      put([x * side * t.face.wide * size, (y + (t.fem - 0.5) * 0.002) * size, (z + 0.001) * size])
    );
    const arch = new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3(points.map((q) => new THREE.Vector3(...q))),
      12,
      thick * size,
      6
    );
    const q = arch.getAttribute('position');
    const first = new THREE.Vector3(...points[0]);
    // Thinner towards the temple, flat on the skin.
    for (let i = 0; i < q.count; i++) {
      const along = Math.floor(i / 7) / 12;
      const curve = new THREE.CatmullRomCurve3(points.map((e) => new THREE.Vector3(...e))).getPoint(
        along,
        first
      );
      const keep = (1 - along * 0.62) * (along < 0.1 ? 0.75 : 1);
      q.setXYZ(
        i,
        curve.x + (q.getX(i) - curve.x) * keep,
        curve.y + (q.getY(i) - curve.y) * keep * 1.25,
        curve.z + (q.getZ(i) - curve.z) * keep * 0.7
      );
    }
    flesh.add(arch, { color: brow, part: 4, rough: 0.95 }, [['head', 1]]);
  }
}

function buildEar(flesh: Flesh, t: Traits, put: (p: V3) => V3, size: number, side: number): void {
  const at: V3 = [0.0735 * t.face.wide * side, -0.002, -0.004];
  const shell = new THREE.SphereGeometry(1, 14, 10);
  const p = shell.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const rim = Math.hypot(y, z);
    const hollow = x * side > 0 ? -0.55 * Math.exp(-((rim / 0.55) ** 4)) : 0;
    p.setXYZ(
      i,
      (x * 0.0068 + side * hollow * 0.006 + side * 0.006 * Math.max(0, -z + 0.3)) as number,
      y * 0.027 * (y < 0 ? 0.92 : 1),
      z * (0.015 + 0.004 * y)
    );
  }
  shell.rotateX(-0.16);
  shell.scale(size, size, size);
  shell.translate(...put([at[0] * size, at[1] * size, at[2] * size]));
  const warm = `#${new THREE.Color(t.skin).lerp(new THREE.Color('#b5432e'), 0.12).getHexString()}`;
  flesh.add(shell, { color: warm, part: 1, rough: 0.6 }, [['head', 1]]);
  if (t.earrings)
    flesh.ball(
      0.0028 * size,
      put([at[0] * 1.09 * size, -0.032 * size, 0.0]),
      { color: '#d9b46a', part: 4, rough: 0.2, metal: 1 },
      [['head', 1]],
      [1, 1, 1],
      8
    );
}

/** Thickness of the hair in a direction, 0 where skin shows. */
type Cut = (d: V3, y: number, z: number, noise: (scale: number) => number) => number;

const CUTS: Partial<Record<Traits['hairStyle'], { cut: Cut; low: number; front: number }>> = {
  buzz: { low: -0.02, front: 0.05, cut: () => 0.0035 },
  crop: {
    low: -0.03,
    front: 0.052,
    cut: (d) => 0.007 + 0.014 * smooth(0.35, 0.9, d[1]) + 0.004 * smooth(0.3, 0.9, d[2])
  },
  side: {
    low: -0.034,
    front: 0.051,
    cut: (d) =>
      0.009 +
      0.021 *
        smooth(0.3, 0.85, d[1] + d[0] * 0.18) *
        (1 - 0.8 * Math.exp(-(((d[0] - 0.42) / 0.07) ** 2)) * smooth(0.1, 0.5, d[1])) +
      0.006 * smooth(0.4, 0.9, d[2])
  },
  quiff: {
    low: -0.028,
    front: 0.053,
    cut: (d) => 0.006 + 0.03 * smooth(0.45, 0.85, d[1]) * (0.7 + 0.9 * smooth(0.0, 0.55, d[2]))
  },
  receding: {
    low: -0.034,
    front: 0.074,
    cut: (d) =>
      0.008 + 0.005 * smooth(0.2, 0.7, d[1]) - 0.0065 * smooth(0.75, 0.95, d[1]) * smooth(-0.3, 0.2, d[2])
  },
  bald: { low: -0.034, front: 0.2, cut: (d) => 0.007 * smooth(0.55, 0.3, d[1]) },
  curly: {
    low: -0.036,
    front: 0.05,
    cut: (d, _y, _z, n) => 0.016 + 0.022 * smooth(-0.1, 0.8, d[1]) + (n(9) - 0.5) * 0.02
  },
  afro: {
    low: -0.03,
    front: 0.052,
    cut: (d, _y, _z, n) => 0.045 + 0.018 * smooth(-0.2, 0.7, d[1]) + (n(16) - 0.5) * 0.009
  },
  pixie: {
    low: -0.04,
    front: 0.046,
    cut: (d) => 0.012 + 0.016 * smooth(0.1, 0.8, d[1]) + 0.006 * smooth(0.2, 0.8, d[2])
  },
  bob: { low: -0.03, front: 0.045, cut: (d) => 0.016 + 0.012 * smooth(0.2, 0.9, d[1]) },
  long: {
    low: -0.03,
    front: 0.053,
    cut: (d) =>
      0.013 +
      0.009 * smooth(0.2, 0.9, d[1]) -
      0.008 * Math.exp(-((d[0] / 0.05) ** 2)) * smooth(0.3, 0.6, d[1]) * smooth(-0.5, 0.2, d[2])
  },
  wavy: {
    low: -0.03,
    front: 0.05,
    cut: (d, _y, _z, n) => 0.018 + 0.012 * smooth(0.2, 0.9, d[1]) + (n(6) - 0.5) * 0.008
  },
  ponytail: { low: -0.045, front: 0.053, cut: (d) => 0.0075 + 0.004 * smooth(0.4, 0.9, d[1]) },
  bun: { low: -0.045, front: 0.052, cut: (d) => 0.0085 + 0.006 * smooth(0.4, 0.9, d[1]) },
  locs: {
    low: -0.03,
    front: 0.052,
    cut: (d, _y, _z, n) => 0.015 + 0.01 * smooth(0.2, 0.9, d[1]) + (n(12) - 0.5) * 0.008
  }
};

function noiseOn(d: V3, seed: number): (scale: number) => number {
  const value = (x: number, y: number, z: number): number => (hash(`${x},${y},${z},${seed}`) % 1000) / 1000;
  return (scale) => {
    const [x, y, z] = [d[0] * scale + 40, d[1] * scale + 40, d[2] * scale + 40];
    const [ix, iy, iz] = [Math.floor(x), Math.floor(y), Math.floor(z)];
    const [fx, fy, fz] = [x - ix, y - iy, z - iz].map((f) => f * f * (3 - 2 * f));
    let sum = 0;
    for (const [a, wa] of [
      [0, 1 - fx],
      [1, fx]
    ])
      for (const [b, wb] of [
        [0, 1 - fy],
        [1, fy]
      ])
        for (const [c, wc] of [
          [0, 1 - fz],
          [1, fz]
        ])
          sum += wa * wb * wc * value(ix + a, iy + b, iz + c);
    return sum;
  };
}

export function buildHair(flesh: Flesh, t: Traits, put: (p: V3) => V3, size: number, seed: string): void {
  const r = rng(`hair:${seed}`);
  const look: Skin = { color: t.hair, part: 3, rough: t.age === 'older' ? 0.62 : 0.5 };
  const style = CUTS[t.hairStyle];
  const lump = r.int(0, 999);
  const flip = r.chance(0.5) ? -1 : 1;
  if (style) {
    const cols = 54;
    const rows = 32;
    const fringe = r.chance(0.5);
    // Hair combed back grows thicker slowly; a fringe ends in an edge.
    const soft =
      t.hairStyle === 'pixie' || (t.hairStyle === 'bob' && fringe) || t.hairStyle === 'curly'
        ? 0.014
        : t.hairStyle === 'buzz'
          ? 0.02
          : 0.032;
    const position: number[] = [];
    const uv: number[] = [];
    const index: number[] = [];
    const thick: number[] = [];
    const covers =
      t.hairStyle === 'bob' ||
      t.hairStyle === 'long' ||
      t.hairStyle === 'wavy' ||
      t.hairStyle === 'locs' ||
      t.hairStyle === 'curly' ||
      t.hairStyle === 'afro';
    for (let j = 0; j <= rows; j++)
      for (let i = 0; i <= cols; i++) {
        const u = (i / cols) * Math.PI * 2 - Math.PI;
        const v = Math.PI / 2 - (j / rows) * 2.15;
        const d: V3 = [Math.sin(u) * Math.cos(v), Math.sin(v), Math.cos(u) * Math.cos(v)];
        const base = skull(d, t);
        const [y, z] = [d[1] * base, d[2] * base];
        // The hairline: high over the forehead, down in front of the ears, low in the neck.
        const side = Math.abs(d[0]);
        const curtain =
          t.hairStyle === 'long' || t.hairStyle === 'wavy' || (t.hairStyle === 'bob' && !fringe);
        const temples =
          t.fem < 0.4 && t.age !== 'young' ? 0.008 * Math.exp(-(((side - 0.38) / 0.12) ** 2)) : 0;
        const forehead = curtain
          ? style.front + 0.014 - 0.062 * smooth(0.12, 0.68, side)
          : style.front - 0.012 * smooth(0.45, 0.75, side) + temples;
        const burn = covers ? 0.0 : t.fem > 0.5 ? -0.004 : -0.012;
        const line =
          z > 0.045
            ? forehead
            : z > 0.012
              ? burn + (forehead - burn) * smooth(0.012, 0.045, z)
              : z > -0.022
                ? covers
                  ? -0.02
                  : 0.026 + (burn - 0.026) * smooth(-0.004, 0.012, z)
                : style.low - 0.034 * smooth(-0.02, -0.06, z);
        const edge = smooth(line - 0.002, line + (z > 0.03 ? soft : 0.016), y);
        const noise = noiseOn(d, lump);
        const strand = (noise(30) - 0.5) * 0.0022;
        const dd: V3 = [d[0] * flip, d[1], d[2]];
        const deep = edge > 0 ? Math.max(0.0012, style.cut(dd, y, z, noise) + strand) * edge : 0;
        thick.push(deep);
        const reachOut = base + deep - 0.0013;
        position.push(...put([d[0] * reachOut * size, d[1] * reachOut * size, d[2] * reachOut * size]));
        uv.push(i / cols, j / rows);
      }
    const w = cols + 1;
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++) {
        const [a, b, c, d] = [j * w + i, j * w + i + 1, (j + 1) * w + i, (j + 1) * w + i + 1];
        if (thick[a] + thick[b] + thick[c] + thick[d] <= 0) continue;
        index.push(a, c, b, b, c, d);
      }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(index);
    flesh.add(geometry, look, [['head', 1]]);
  }
  if (t.hairStyle === 'long' || t.hairStyle === 'wavy' || t.hairStyle === 'bob')
    hanging(flesh, t, put, size, look, r.float(0.8, 1.1));
  if (t.hairStyle === 'locs')
    for (let i = 0; i < 26; i++) {
      const a = Math.PI * (0.62 + (i / 25) * 0.76);
      const [x, z] = [Math.sin(a) * 0.085, Math.cos(a) * 0.092];
      const long = r.float(0.13, 0.21);
      flesh.wire(
        [
          [x * 0.8, 0.02, z * 0.85 - 0.01],
          [x * 1.05, -0.03, z - 0.012],
          [x * 1.05 + r.float(-0.006, 0.006), -0.03 - long * 0.5, z - 0.018],
          [x * 1.0, -0.03 - long, z - 0.012]
        ].map((p) => put(p.map((q) => q * size) as unknown as V3)),
        0.0062 * size,
        look,
        (_x, y) => fall(y, put([0, -0.03 * size, 0])[1], long * size),
        9,
        6
      );
    }
  if (t.hairStyle === 'ponytail') {
    const long = r.float(0.18, 0.28);
    const wave = r.float(0, 0.02);
    const from = put([0, 0.045 * size, -0.1 * size]);
    flesh.loft(
      Array.from({ length: 9 }, (_, i) => {
        const s = i / 8;
        const w =
          (0.008 + 0.024 * Math.sin(Math.PI * Math.min(1, s * 0.85 + 0.1)) ** 0.8 * (1 - s * 0.35)) * size;
        return {
          at: [
            Math.sin(s * 5) * wave * size,
            from[1] - (long * s * s * 0.8 + long * s * 0.2) * size,
            from[2] - (0.03 * Math.sin(Math.min(1, s * 2) * 1.5) + 0.012 - s * 0.012) * size
          ] as V3,
          w,
          d: w * 0.8,
          bones: fall(from[1] - long * s * size, from[1], long * size)
        };
      }),
      look,
      { sides: 14 }
    );
    flesh.ball(
      0.0135 * size,
      [from[0], from[1], from[2] - 0.004],
      { color: t.colors.accent, part: 2, rough: 0.8 },
      [['head', 1]],
      [1, 1, 0.6]
    );
  }
  if (t.hairStyle === 'bun') {
    const high = r.chance(0.5);
    const at = put(high ? [0, 0.118 * size, -0.052 * size] : [0, 0.02 * size, -0.122 * size]);
    const bun = new THREE.TorusKnotGeometry(0.019 * size, 0.0145 * size, 60, 9, 2, 3);
    bun.rotateX(high ? Math.PI / 2 : 0);
    bun.translate(...at);
    flesh.add(bun, look, [['head', 1]]);
    flesh.ball(0.027 * size, at, look, [['head', 1]], high ? [1, 0.75, 1] : [1, 1, 0.75]);
  }
  if (t.beard === 'short' || t.beard === 'full' || t.beard === 'moustache') buildBeard(flesh, t, put, size);
}

/** Falls from the head onto the shoulders: the lower, the more it stays with the chest. */
const fall = (y: number, top: number, long: number): Weights => {
  const down = smooth(0.15, 0.95, (top - y) / Math.max(long, 0.01));
  return [
    ['head', 1 - down * 0.8],
    ['neck', down * 0.3],
    ['chest', down * 0.5]
  ];
};

function hanging(
  flesh: Flesh,
  t: Traits,
  put: (p: V3) => V3,
  size: number,
  look: Skin,
  factor: number
): void {
  const bob = t.hairStyle === 'bob';
  const wavy = t.hairStyle === 'wavy';
  const long = (bob ? 0.085 : wavy ? 0.17 : 0.22) * factor;
  const cols = 40;
  const rows = 14;
  const from = Math.PI * (bob ? 0.33 : 0.36);
  const position: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const top = 0.035;
  // Outside, round the edge, inside: one closed curtain from temple to temple around the back.
  for (const shell of [0, 1])
    for (let j = 0; j <= rows; j++)
      for (let i = 0; i <= cols; i++) {
        const a = from + (i / cols) * (Math.PI * 2 - 2 * from);
        const s = j / rows;
        const y = top - s * (long + top);
        const rim = Math.min(1, Math.min(i, cols - i) / 4);
        const thick =
          (bob ? 0.021 : 0.017) * Math.sqrt(rim) * (shell ? 0 : 1) * (1 - s * (bob ? 0.25 : 0.45));
        const spread = bob ? 1 + 0.1 * Math.sin(s * Math.PI) : 1 + 0.06 * Math.sin(s * 3) - 0.02 * s;
        const wave = wavy ? Math.sin(s * 11 + Math.sin(a * 3)) * 0.0055 : Math.sin(a * 22) * 0.0012;
        const back = Math.max(0, -Math.cos(a));
        const [rx, rz] = [0.0755 * t.face.wide * spread + thick + wave, 0.086 * spread + thick + wave];
        const rest = smooth(0.35, 0.8, s) * (bob ? 0.2 : 1);
        position.push(
          ...put([
            Math.sin(a) * rx * size,
            (y - Math.sin(a * 17) * 0.004 * s) * size,
            (Math.cos(a) * rz * (1 - 0.0 * back) - 0.012 - rest * 0.012 * back) * size
          ])
        );
        uv.push(i / cols, s);
      }
  const w = cols + 1;
  const half = (rows + 1) * w;
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const [a, b, c, d] = [j * w + i, j * w + i + 1, (j + 1) * w + i, (j + 1) * w + i + 1];
      index.push(a, c, b, b, c, d, half + a, half + b, half + c, half + b, half + d, half + c);
    }
  for (let i = 0; i < cols; i++) {
    const [a, b] = [rows * w + i, rows * w + i + 1];
    index.push(a, half + a, b, b, half + a, half + b);
  }
  for (let j = 0; j < rows; j++)
    for (const i of [0, cols]) {
      const [a, c] = [j * w + i, (j + 1) * w + i];
      if (i) index.push(a, c, half + a, c, half + c, half + a);
      else index.push(a, half + a, c, c, half + a, half + c);
    }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  const start = put([0, -0.03 * size, 0])[1];
  flesh.add(geometry, look, (_x, y) => (bob ? [['head', 1]] : fall(y, start, long * size)));
}

function buildBeard(flesh: Flesh, t: Traits, put: (p: V3) => V3, size: number): void {
  const only = t.beard === 'moustache';
  const deep = t.beard === 'full' ? 0.018 : t.beard === 'short' ? 0.0065 : 0.0065;
  const cols = 50;
  const rows = 26;
  const position: number[] = [];
  const thick: number[] = [];
  const index: number[] = [];
  const uv: number[] = [];
  const weights: Weights[] = [];
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i <= cols; i++) {
      const u = ((i / cols) * 2 - 1) * 1.75;
      const v = -0.1 - (j / rows) * 1.25;
      const d = direction(u, v);
      const r = skull(d, t);
      const [x, y, z] = [d[0] * r, d[1] * r, d[2] * r];
      const ax = Math.abs(x);
      const lip = bump(ax, y, 0.004, MOUTH_Y + 0.0115, 0.0135, 0.0036);
      let m = only ? 0 : beardMask(ax, y, d[2]);
      m = Math.max(m > 0.35 ? (m - 0.35) / 0.65 : 0, lip > 0.4 ? (lip - 0.4) * 1.6 : 0);
      const extra = t.beard === 'full' ? smooth(-0.06, -0.1, y) * 0.014 : 0;
      const out = m > 0 ? m * (deep + extra) + 0.003 : -0.004;
      thick.push(m);
      const base = 0.0035 * bump(x, y, 0, -0.047, 0.026, 0.014) + 0.0055 * bump(x, y, 0, -0.084, 0.015, 0.01);
      position.push(
        ...put([d[0] * (r + out) * size, d[1] * (r + out) * size, (d[2] * (r + out) + base) * size])
      );
      uv.push(i / cols, j / rows);
      const below = smooth(MOUTH_Y + 0.003, MOUTH_Y - 0.004, y) * smooth(-0.015, 0.03, z);
      weights.push([
        ['jaw', below],
        ['head', 1 - below]
      ]);
    }
  const w = cols + 1;
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const [a, b, c, d] = [j * w + i, j * w + i + 1, (j + 1) * w + i, (j + 1) * w + i + 1];
      if (thick[a] + thick[b] + thick[c] + thick[d] > 0) index.push(a, c, b, b, c, d);
    }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  let at = 0;
  const color = `#${new THREE.Color(t.hair).multiplyScalar(0.92).getHexString()}`;
  flesh.add(geometry, { color, part: 3, rough: 0.7 }, () => weights[at++]);
}

export function buildGlasses(flesh: Flesh, t: Traits, put: (p: V3) => V3, size: number): void {
  if (t.glasses === 'none') return;
  const look: Skin = {
    color: t.glasses === 'round' ? '#8a6a3c' : '#1d1c1e',
    part: 4,
    rough: 0.3,
    metal: t.glasses === 'round' ? 0.8 : 0
  };
  const e = t.glasses === 'round' ? 2 : 4;
  const thick = (t.glasses === 'round' ? 0.0009 : 0.0016) * size;
  const at = (x: number, y: number, z: number): V3 => put([x * size, y * size, z * size]);
  for (const side of [-1, 1]) {
    const loop: V3[] = Array.from({ length: 17 }, (_, i) => {
      const a = (i / 16) * Math.PI * 2;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      const x = Math.sign(c) * Math.abs(c) ** (2 / e) * 0.0215;
      return at(
        side * 0.0325 + x,
        0.004 + Math.sign(s) * Math.abs(s) ** (2 / e) * 0.0175,
        0.0935 - Math.abs(side * 0.0325 + x) * 0.16
      );
    });
    flesh.wire(loop, thick, look, [['head', 1]], 32, 6);
    flesh.wire(
      [
        at(side * 0.054, 0.009, 0.0845),
        at(side * 0.076 * t.face.wide, 0.008, 0.05),
        at(side * 0.079 * t.face.wide, 0.004, 0),
        at(side * 0.076 * t.face.wide, -0.012, -0.014)
      ],
      thick,
      look,
      [['head', 1]],
      10,
      5
    );
  }
  flesh.wire(
    [at(-0.0115, 0.008, 0.0918), at(0, 0.0105, 0.0945), at(0.0115, 0.008, 0.0918)],
    thick,
    look,
    [['head', 1]],
    6,
    6
  );
}

export const EYE_AT = EYE;
