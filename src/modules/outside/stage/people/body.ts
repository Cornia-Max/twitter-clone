import * as THREE from 'three';
import { Flesh, profile, smooth } from './flesh';
import { buildGlasses, buildHair, buildHead, EYE_AT } from './head';
import type { BoneName, Ring, Skin, V3, Weights } from './flesh';
import type { Traits } from './looks';

/**
 * Everybody is modelled 1.75 m tall, standing with the arms a little away from the body, and scaled to their height
 * afterwards. +z is to the front, +x to their own left.
 */
export const MODEL_HEIGHT = 1.75;
export const ARM_ANGLE = 0.6;

export interface Measures {
  shoulder: V3;
  hip: V3;
  knee: number;
  ankle: number;
  upper: number;
  fore: number;
  head: V3;
  headSize: number;
}

export function measure(t: Traits): Measures {
  const m = 1 - t.fem;
  return {
    shoulder: [0.136 + m * 0.026 + t.build * 0.008, 1.362 + m * 0.006, -0.014],
    hip: [0.083 + t.fem * 0.005, 0.9, 0],
    knee: 0.495,
    ankle: 0.082,
    upper: 0.283,
    fore: 0.247,
    head: [0, 1.632, 0.014],
    headSize: 0.985 + m * 0.03 - (t.height - 1.7) * 0.12
  };
}

export const armDirection = (side: number): V3 => [Math.sin(ARM_ANGLE) * side, -Math.cos(ARM_ANGLE), 0];

/** Where the bones sit in the model. */
export function joints(t: Traits): Record<BoneName, { at: V3; parent: BoneName | null }> {
  const m = measure(t);
  const h = m.headSize;
  const eye = (side: number): V3 => [
    EYE_AT[0] * side * h,
    m.head[1] + EYE_AT[1] * h,
    m.head[2] + (EYE_AT[2] - 0.0025) * h
  ];
  const all: Partial<Record<BoneName, { at: V3; parent: BoneName | null }>> = {
    hips: { at: [0, 0.94, 0], parent: null },
    spine: { at: [0, 1.04, -0.012], parent: 'hips' },
    chest: { at: [0, 1.2, -0.018], parent: 'spine' },
    neck: { at: [0, 1.465, -0.02], parent: 'chest' },
    head: { at: [0, 1.56, -0.004], parent: 'neck' },
    jaw: { at: [0, m.head[1] - 0.012 * h, m.head[2] + 0.004], parent: 'head' },
    lids: { at: [0, eye(1)[1], eye(1)[2]], parent: 'head' },
    eyeL: { at: eye(1), parent: 'head' },
    eyeR: { at: eye(-1), parent: 'head' }
  };
  for (const [side, s] of [
    ['L', 1],
    ['R', -1]
  ] as const) {
    const [x, y, z] = m.shoulder;
    const d = armDirection(s);
    const along = (l: number): V3 => [x * s + d[0] * l, y + d[1] * l, z];
    all[`shoulder${side}`] = { at: [0.035 * s, 1.42, -0.01], parent: 'chest' };
    all[`upperArm${side}`] = { at: along(0), parent: `shoulder${side}` };
    all[`foreArm${side}`] = { at: along(m.upper), parent: `upperArm${side}` };
    all[`hand${side}`] = { at: along(m.upper + m.fore), parent: `foreArm${side}` };
    all[`fingers${side}`] = { at: along(m.upper + m.fore + 0.092), parent: `hand${side}` };
    all[`index${side}`] = { ...all[`fingers${side}`]! };
    all[`thigh${side}`] = { at: [m.hip[0] * s, m.hip[1], m.hip[2]], parent: 'hips' };
    all[`shin${side}`] = { at: [m.hip[0] * s, m.knee, 0.004], parent: `thigh${side}` };
    all[`foot${side}`] = { at: [m.hip[0] * s, m.ankle, -0.012], parent: `shin${side}` };
  }
  return all as Record<BoneName, { at: V3; parent: BoneName | null }>;
}

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

const WIDTH = [
  [0.78, 0.15, 0.158],
  [0.9, 0.166, 0.176],
  [1.0, 0.153, 0.15],
  [1.09, 0.144, 0.122],
  [1.2, 0.158, 0.134],
  [1.3, 0.166, 0.14],
  [1.37, 0.162, 0.138],
  [1.4, 0.164, 0.139],
  [1.418, 0.159, 0.134],
  [1.434, 0.145, 0.121],
  [1.451, 0.118, 0.098],
  [1.468, 0.088, 0.073],
  [1.482, 0.068, 0.057],
  [1.5, 0.06, 0.05]
];
const DEPTH = [
  [0.78, 0.1, 0.104],
  [0.9, 0.114, 0.118],
  [1.0, 0.106, 0.1],
  [1.09, 0.1, 0.084],
  [1.2, 0.109, 0.09],
  [1.3, 0.115, 0.094],
  [1.37, 0.106, 0.089],
  [1.405, 0.1, 0.085],
  [1.425, 0.09, 0.078],
  [1.45, 0.073, 0.064],
  [1.475, 0.063, 0.054],
  [1.5, 0.06, 0.05]
];

type Surface = (y: number, angle: number, ease: number) => V3;

/** The outside of the trunk at a height and an angle: 0 in front, a quarter turn at the left arm. */
function trunk(t: Traits): Surface {
  const curve = (rows: number[][]): [number, number][] => rows.map(([y, m, f]) => [y, mix(m, f, t.fem)]);
  const [w, d] = [curve(WIDTH), curve(DEPTH)];
  const heavy = t.build - 0.35;
  return (y, angle, ease) => {
    const belly = Math.exp(-(((y - 1.05) / 0.13) ** 2));
    const [s, c] = [Math.sin(angle), Math.cos(angle)];
    const power = 2 / 2.35;
    const slope = 1 - smooth(1.4, 1.48, y) * 0.6;
    const half = profile(w, y) + belly * heavy * 0.05 + heavy * 0.022 + ease * slope;
    let deep = profile(d, y) + heavy * 0.02 + ease * slope;
    if (c > 0) deep += belly * Math.max(0, heavy) * 0.11 * c;
    if (c > 0)
      deep +=
        t.fem *
        0.03 *
        Math.exp(
          -(((Math.abs(angle > Math.PI ? angle - 2 * Math.PI : angle) - 0.55) / 0.38) ** 2) -
            ((y - 1.265) / 0.052) ** 2
        );
    else deep += 0.016 * Math.exp(-(((y - 0.9) / 0.075) ** 2)) * -c;
    const z = profile(
      [
        [0.78, 0],
        [1.0, 0.004],
        [1.15, -0.006],
        [1.35, -0.016],
        [1.5, -0.02]
      ],
      y
    );
    return [
      Math.sign(s) * Math.pow(Math.abs(s), power) * half,
      y,
      z + Math.sign(c) * Math.pow(Math.abs(c), power) * deep
    ];
  };
}

/** Trunk points follow the spine; what hangs below the hips goes with the legs. */
const trunkBones =
  (legs = 0.75) =>
  (x: number, y: number): Weights => {
    const spine = smooth(0.98, 1.08, y);
    const chest = smooth(1.12, 1.24, y);
    const neck = smooth(1.45, 1.51, y) * 0.8;
    const thigh = smooth(0.97, 0.84, y) * legs;
    const left = smooth(-0.09, 0.09, x);
    const shoulder = smooth(1.34, 1.42, y) * smooth(0.06, 0.13, Math.abs(x)) * 0.45;
    return [
      ['hips', (1 - spine) * (1 - thigh)],
      ['thighL', (1 - spine) * thigh * left],
      ['thighR', (1 - spine) * thigh * (1 - left)],
      ['spine', spine * (1 - chest)],
      ['chest', chest * (1 - neck) * (1 - shoulder)],
      [x > 0 ? 'shoulderL' : 'shoulderR', chest * shoulder],
      ['neck', neck]
    ];
  };

/** Skirts and gowns hang from the hips over both knees. */
const hangingBones = (x: number, y: number): Weights => {
  if (y > 0.98) return trunkBones()(x, y);
  const left = smooth(-0.1, 0.1, x);
  const thigh = smooth(0.97, 0.8, y);
  const shin = smooth(0.54, 0.43, y);
  return [
    ['hips', 1 - thigh],
    ['thighL', thigh * (1 - shin) * left],
    ['thighR', thigh * (1 - shin) * (1 - left)],
    ['shinL', shin * left],
    ['shinR', shin * (1 - left)]
  ];
};

const TAU = Math.PI * 2;

const darker = (color: string, by: number): string =>
  `#${new THREE.Color(color).multiplyScalar(by).getHexString()}`;

class Tailor {
  readonly flesh = new Flesh();
  readonly m: Measures;
  readonly at: Surface;

  constructor(readonly t: Traits) {
    this.m = measure(t);
    this.at = trunk(t);
  }

  cloth(color: string, rough = 0.86): Skin {
    return { color, part: 2, rough };
  }

  get skin(): Skin {
    return { color: this.t.skin, part: 1, rough: 0.58 };
  }

  /** A closed garment around the trunk. `ease` may change with the height; the upper edge may dip in front. */
  body(
    from: number,
    to: number | ((angle: number) => number),
    ease: (y: number) => number,
    skin: Skin,
    bones: (x: number, y: number) => Weights = trunkBones()
  ): void {
    const top = typeof to === 'number' ? (): number => to : to;
    const rows = Math.max(3, Math.round((top(Math.PI) - from) / 0.022));
    const at = (u: number, v: number): V3 => {
      const y = mix(from, top(u * TAU), v);
      return this.at(y, u * TAU, ease(y));
    };
    this.flesh.patch(36, rows, at, skin, bones);
    // The hem turns inwards, so that one never looks into an empty tube.
    this.flesh.patch(
      36,
      1,
      (u, v) => this.at(from + (1 - v) * 0.004, u * TAU, v ? ease(from) : -0.045),
      skin,
      bones
    );
  }

  /** A garment open in front; `gap` is half the open angle. */
  open(
    from: number,
    to: number,
    ease: (y: number) => number,
    gap: (y: number) => number,
    skin: Skin,
    bones: (x: number, y: number) => Weights
  ): void {
    const rows = Math.round((to - from) / 0.022);
    this.flesh.patch(
      40,
      rows,
      (u, v) => {
        const y = mix(from, to, v);
        const g = gap(y);
        // The edges turn in: cloth has a thickness.
        const edge = Math.min(u, 1 - u) < 0.5 / 40 ? -0.006 : 0;
        return this.at(y, g + u * (TAU - 2 * g), ease(y) + edge);
      },
      skin,
      bones
    );
  }

  /** A piece laid on the trunk between two angles and heights. */
  piece(
    a0: (v: number) => number,
    a1: (v: number) => number,
    from: number,
    to: number,
    ease: (y: number) => number,
    skin: Skin,
    bones: (x: number, y: number) => Weights = trunkBones(),
    cols = 8
  ): void {
    const rows = Math.max(2, Math.round((to - from) / 0.03));
    this.flesh.patch(
      cols,
      rows,
      (u, v) => {
        const y = mix(from, to, v);
        const rim = u === 0 || u === 1 || v === 0 || v === 1 ? -0.004 : 0;
        return this.at(y, mix(a0(v), a1(v), u), ease(y) + rim);
      },
      skin,
      bones
    );
  }

  /** An arm or a sleeve: radius by the share of the way from shoulder (0) to wrist (1). */
  arm(side: number, from: number, to: number, radius: (u: number) => number, skin: Skin, flat = 1): void {
    const { m } = this;
    const name = side > 0 ? 'L' : 'R';
    const d = armDirection(side);
    const long = m.upper + m.fore;
    const elbow = m.upper / long;
    const rings: Ring[] = [];
    const steps = Math.max(4, Math.round((to - from) * 24));
    const ball = radius(0);
    const add = (l: number, r: number): void => {
      const u = l / long;
      const bend = smooth(elbow - 0.1, elbow + 0.1, u);
      const wrist = smooth(0.8, 1.0, u) * 0.6;
      const thin = smooth(0.86, 1.02, u);
      rings.push({
        at: [m.shoulder[0] * side + d[0] * l, m.shoulder[1] + d[1] * l, m.shoulder[2]],
        w: r * (1 - thin * 0.2),
        d: r * mix(1.04, flat, smooth(0, 0.2, u)),
        bones: [
          [`upperArm${name}`, 1 - bend],
          [`foreArm${name}`, bend * (1 - wrist)],
          [`hand${name}`, bend * wrist]
        ]
      });
    };
    // The shoulder is a ball around its joint, so it looks the same however the arm hangs.
    if (from <= 0) for (const a of [1.45, 1.1, 0.75, 0.4]) add(-Math.sin(a) * ball, Math.cos(a) * ball);
    for (let i = 0; i <= steps; i++) {
      const u = mix(Math.max(0, from), to, i / steps);
      add(u * long, radius(u));
    }
    this.flesh.loft(rings, skin, { sides: 16, caps: [false, true] });
  }

  armRadius(u: number): number {
    const thin = mix(1, 0.83, this.t.fem) * (0.94 + this.t.build * 0.17);
    return (
      profile(
        [
          [0, 0.0465],
          [0.12, 0.0485],
          [0.3, 0.0455],
          [0.5, 0.0385],
          [0.62, 0.0405],
          [0.8, 0.033],
          [1, 0.0258]
        ],
        u
      ) * thin
    );
  }

  sleeve(side: number, to: number, ease: number, skin: Skin, cuff = 0): void {
    this.arm(side, 0, to, (u) => this.armRadius(u) + ease + cuff * smooth(0.6, 1, u) + 0.004, skin);
  }

  legRadius(y: number): number {
    const thin = mix(1, 1.01, this.t.fem) * (0.93 + this.t.build * 0.2);
    return (
      profile(
        [
          [0.08, 0.034],
          [0.14, 0.036],
          [0.24, 0.045],
          [0.34, 0.055],
          [0.42, 0.053],
          [0.5, 0.054],
          [0.6, 0.063],
          [0.72, 0.076],
          [0.84, 0.085],
          [0.94, 0.08]
        ],
        y
      ) * thin
    );
  }

  leg(side: number, from: number, to: number, radius: (y: number) => number, skin: Skin): void {
    const { m } = this;
    const name = side > 0 ? 'L' : 'R';
    const steps = Math.max(6, Math.round((to - from) / 0.034));
    const rings: Ring[] = [];
    for (let i = 0; i <= steps; i++) {
      const y = mix(from, to, i / steps);
      const r = radius(y);
      const knee = smooth(m.knee + 0.06, m.knee - 0.06, y);
      const ankle = smooth(0.13, 0.07, y) * 0.5;
      const hips = smooth(0.84, 0.95, y);
      rings.push({
        at: [m.hip[0] * side, y, -0.012 * smooth(0.5, 0.3, y) * (r < 0.056 ? 1 : 0.5)],
        w: r,
        d: r * (y > 0.7 ? 1.06 : 1.03),
        bones: [
          ['hips', hips],
          [`thigh${name}`, (1 - hips) * (1 - knee)],
          [`shin${name}`, knee * (1 - ankle)],
          [`foot${name}`, knee * ankle]
        ]
      });
    }
    this.flesh.loft(rings, skin, { sides: 18, upright: true });
  }

  hand(side: number, skin: Skin): void {
    const { m, t } = this;
    const name = side > 0 ? 'L' : 'R';
    const d = armDirection(side);
    const long = m.upper + m.fore;
    const size = mix(1.02, 0.9, t.fem);
    // Along the hand, out of the back of it, towards the thumb.
    const back: V3 = [Math.cos(ARM_ANGLE) * side, Math.sin(ARM_ANGLE), 0];
    const put = (l: number, up: number, thumb: number): V3 => [
      m.shoulder[0] * side + d[0] * (long + l * size) + back[0] * up * size,
      m.shoulder[1] + d[1] * (long + l * size) + back[1] * up * size,
      m.shoulder[2] + thumb * size
    ];
    const hand: Weights = [[`hand${name}`, 1]];
    const palm: Ring[] = [
      [-0.03, 0.0205, 0.0265],
      [0.0, 0.0165, 0.0255],
      [0.03, 0.0155, 0.034],
      [0.065, 0.0145, 0.0395],
      [0.092, 0.0115, 0.038],
      [0.102, 0.007, 0.034]
    ].map(([l, w, deep], i) => ({
      at: put(l, i > 1 ? 0.002 : 0, i > 1 ? -0.002 : 0),
      w: w * size,
      d: deep * size,
      e: 2.6,
      bones: i
        ? hand
        : [
            [`hand${name}`, 0.6],
            [`foreArm${name}`, 0.4]
          ]
    }));
    this.flesh.loft(palm, skin, { sides: 12 });
    for (let f = 0; f < 4; f++) {
      const z = 0.0275 - f * 0.0185;
      const reach = [0.072, 0.081, 0.076, 0.06][f];
      const r = [0.0082, 0.0084, 0.008, 0.0071][f] * mix(1.04, 0.92, t.fem);
      this.flesh.loft(
        [0, 0.35, 0.68, 0.94, 1.02].map((s, i) => ({
          at: put(0.09 + reach * s, 0.002 - s * s * 0.024, z - (f - 1.5) * 0.002 * s),
          w: r * [1, 0.98, 0.88, 0.72, 0.3][i] * size,
          d: r * [1, 0.98, 0.88, 0.72, 0.3][i] * size,
          bones: [
            [`fingers${name}`, i ? 1 : 0.5],
            [`hand${name}`, i ? 0 : 0.5]
          ]
        })),
        skin,
        { sides: 8 }
      );
    }
    this.flesh.loft(
      [
        [0.012, 0.0, 0.02, 0.0125],
        [0.04, -0.008, 0.04, 0.0115],
        [0.068, -0.014, 0.05, 0.0092],
        [0.09, -0.018, 0.0545, 0.0078],
        [0.096, -0.019, 0.055, 0.004]
      ].map(([l, up, z, r]) => ({ at: put(l, up, z), w: r * size, d: r * size, bones: hand })),
      skin,
      { sides: 8 }
    );
  }

  shoe(side: number): void {
    const { m, t } = this;
    const { shoes } = t;
    const bones: Weights = [[side > 0 ? 'footL' : 'footR', 1]];
    const x0 = m.hip[0] * side;
    const heel = shoes === 'heel' ? 0.045 : 0;
    const sole = shoes === 'sneaker' ? 0.026 : shoes === 'boot' ? 0.03 : 0.012;
    const color = {
      sneaker:
        t.colors.top === '#e8e4da' ? '#d9d5cb' : ['#e9e7e2', '#2b2d31', '#8c9196'][t.hair.charCodeAt(2) % 3],
      leather: t.colors.shoes,
      boot: '#6b4a2e',
      heel: t.colors.shoes
    }[shoes];
    const thin = mix(1, 0.87, t.fem);
    const wide = (v: number): number =>
      profile(
        [
          [0, 0.004],
          [0.012, 0.022],
          [0.06, 0.031],
          [0.3, 0.032],
          [0.62, 0.044],
          [0.82, 0.041],
          [0.95, 0.026],
          [0.988, 0.014],
          [1, 0.001]
        ],
        v
      ) * thin;
    const high = (v: number): number =>
      profile(
        [
          [0, 0.03],
          [0.012, 0.05],
          [0.05, 0.072],
          [0.3, 0.092],
          [0.45, 0.07],
          [0.65, 0.05],
          [0.85, 0.04],
          [0.96, 0.024],
          [1, 0.006]
        ],
        v
      ) *
      (shoes === 'heel' ? 0.75 : 1) *
      (shoes === 'boot' ? 1.1 : 1);
    const lift = (v: number): number => heel * smooth(0.55, 0.2, v);
    const along = (v: number): number => mix(-0.078, shoes === 'heel' ? 0.176 : 0.19, v) * thin;
    const inside = (v: number): number => -side * 0.012 * smooth(0.4, 0.9, v);
    this.flesh.patch(
      16,
      20,
      (u, s) => {
        const v = 0.5 - 0.5 * Math.cos(s * Math.PI);
        const a = (u - 0.5) * Math.PI;
        // Seen from the front: from the outside over the top, travelling to the toe.
        return [
          x0 + inside(v) - Math.sin(a) * wide(v),
          sole + lift(v) + Math.pow(Math.cos(a), 0.75) * high(v),
          along(v)
        ];
      },
      { color, part: shoes === 'sneaker' ? 2 : 4, rough: shoes === 'sneaker' ? 0.85 : 0.35 },
      bones
    );
    const grown = shoes === 'sneaker' || shoes === 'boot' ? 0.005 : 0.002;
    this.flesh.patch(
      20,
      20,
      (u, s) => {
        const v = 0.5 - 0.5 * Math.cos(s * Math.PI);
        const a = (u - 0.5) * TAU;
        const top = Math.cos(a) > 0;
        const flat = Math.sign(Math.sin(a)) * Math.pow(Math.abs(Math.sin(a)), 0.3);
        return [
          x0 + inside(v) - flat * (wide(v) + grown),
          lift(v) + (top ? sole + 0.004 : 0),
          along(v) + (v > 0.5 ? grown : -grown)
        ];
      },
      { color: shoes === 'sneaker' ? '#efeeea' : '#1b1614', part: 4, rough: 0.8 },
      bones
    );
    if (heel)
      this.flesh.loft(
        [
          { at: [x0, 0, -0.056 * thin], w: 0.008, d: 0.009, bones },
          { at: [x0, heel + 0.012, -0.052 * thin], w: 0.018, d: 0.02, bones }
        ],
        { color, part: 4, rough: 0.35 },
        { sides: 10 }
      );
  }

  neck(): void {
    const { t } = this;
    const r = mix(0.057, 0.0455, t.fem) + t.build * 0.007;
    const collar = (y: number): Weights => {
      const head = smooth(1.5, 1.57, y) * 0.75;
      const chest = smooth(1.5, 1.44, y);
      return [
        ['chest', chest],
        ['neck', (1 - chest) * (1 - head)],
        ['head', (1 - chest) * head]
      ];
    };
    this.flesh.loft(
      [
        [1.415, 1.5, -0.02],
        [1.436, 1.36, -0.019],
        [1.455, 1.16, -0.018],
        [1.475, 1.04, -0.017],
        [1.51, 0.95, -0.013],
        [1.55, 0.94, -0.008],
        [1.6, 0.96, -0.004]
      ].map(([y, f, z]) => ({
        at: [0, y, z],
        w: r * f,
        d: r * f * (y > 1.45 ? 1.02 : 0.8),
        bones: collar(y)
      })),
      this.skin,
      { sides: 22, upright: true, caps: [false, false] }
    );
  }

  /** A folded shirt collar with its two points. */
  collar(skin: Skin, spread: number): void {
    const r = mix(0.0635, 0.053, this.t.fem) + this.t.build * 0.007;
    this.flesh.patch(
      28,
      6,
      (u, v) => {
        const a = spread + u * (TAU - 2 * spread);
        const front = Math.max(0, Math.cos(a));
        const edge = Math.min(u, 1 - u) * 28;
        const point = Math.max(0, 1 - edge / 5) * 0.026;
        // Up the inside, over the fold, down the outside.
        const fold = v < 0.34 ? v / 0.34 : 1 - (v - 0.34) / 0.66;
        const outer = v < 0.34 ? 0 : 0.0085 + (1 - fold) * 0.012;
        const y =
          1.45 +
          Math.abs(Math.sin(a)) * 0.01 +
          fold * 0.036 -
          front * 0.012 -
          (v < 0.34 ? 0 : (1 - fold) * (0.008 + point));
        const wide = r + outer + (1 - fold) * 0.004;
        return [Math.sin(a) * wide, y, -0.015 + Math.cos(a) * wide * 1.03 + front * 0.004];
      },
      skin,
      (_x, y) => [
        ['chest', 1 - smooth(1.46, 1.5, y) * 0.6],
        ['neck', smooth(1.46, 1.5, y) * 0.6]
      ]
    );
  }
}

function legsOf(k: Tailor): void {
  const { t } = k;
  const { bottom, outfit } = t;
  if (bottom === 'trousers') {
    const jeans = outfit === 'casual' || outfit === 'apron';
    const cloth = k.cloth(t.colors.bottom, jeans ? 0.92 : 0.8);
    const slim = t.fem > 0.6 ? 0.6 : 1;
    k.body(0.79, 1.045, () => 0.004, cloth, trunkBones(0.45));
    for (const side of [-1, 1])
      k.leg(
        side,
        0.052,
        0.94,
        (y) => Math.max(k.legRadius(y) + 0.007, mix(0.05, 0.064, slim) + smooth(0.3, 0.55, y) * 0.004),
        cloth
      );
    if (t.outfit !== 'suit' && (t.outfit !== 'casual' || t.build < 0.5)) {
      k.piece(
        () => 0,
        () => TAU,
        1.012,
        1.045,
        () => 0.008,
        { color: '#2a201a', part: 4, rough: 0.4 },
        trunkBones(0.3),
        36
      );
      k.piece(
        () => -0.1,
        () => 0.1,
        1.014,
        1.043,
        () => 0.013,
        { color: '#b8a878', part: 4, rough: 0.3, metal: 0.9 },
        trunkBones(0.3),
        3
      );
    }
    return;
  }
  const tights = t.colors.top.charCodeAt(3) % 2 === 0;
  for (const side of [-1, 1])
    k.leg(
      side,
      0.07,
      0.9,
      (y) => k.legRadius(y) * 0.99,
      tights ? { color: '#25242a', part: 2, rough: 0.6 } : k.skin
    );
  const color = bottom === 'dress' ? t.colors.top : t.colors.bottom;
  const flare = bottom === 'dress' ? 0.075 : 0.012;
  const hem = bottom === 'dress' ? 0.47 : 0.52;
  skirt(k, hem, 1.05, flare, k.cloth(color, 0.82));
}

/** From the waist down: follows the hips and then falls. */
function skirt(k: Tailor, hem: number, waist: number, flare: number, skin: Skin, back = 0.008): void {
  k.flesh.patch(
    44,
    22,
    (u, v) => {
      const y = mix(hem, waist, v);
      const a = u * TAU;
      const hipsAt = Math.max(y, 0.88);
      const down = smooth(0.95, hem, y);
      const p = k.at(hipsAt, a, back + down * flare + down * flare * 0.22 * Math.sin(a * 9));
      return [p[0] * (1 + down * 0.04), y, p[2]];
    },
    skin,
    hangingBones
  );
}

function dress(k: Tailor): void {
  const { t } = k;
  const { colors, top, outfit } = t;
  const main = k.cloth(colors.top, top === 'jacket' || top === 'blazer' ? 0.78 : 0.9);
  const under = k.cloth(
    outfit === 'suit' || top === 'blazer' || top === 'coat' || top === 'robe' ? colors.under : colors.top,
    0.75
  );
  const bare = (from: number): void => {
    for (const side of [-1, 1]) k.arm(side, from, 1.02, (u) => k.armRadius(u), k.skin);
  };
  const buttons = (y0: number, y1: number, n: number, ease: number, color: string): void => {
    for (let i = 0; i < n; i++) {
      const y = mix(y0, y1, n > 1 ? i / (n - 1) : 0);
      const p = k.at(y, 0.02, ease + 0.002);
      k.flesh.ball(0.0055, p, { color, part: 4, rough: 0.35 }, trunkBones(0.3)(p[0], y), [1, 1, 0.5], 8);
    }
  };
  /** Lower in front than in the neck. */
  const neckline = (angle: number): number =>
    1.476 - Math.pow(0.5 + 0.5 * Math.cos(angle), 1.5) * (0.026 + t.fem * 0.012);
  const roundNeck = (skin: Skin, thick: number, ease: number): void => {
    const loop: V3[] = Array.from({ length: 25 }, (_, i) => {
      const a = (i / 24) * TAU;
      return k.at(neckline(a), a, ease - thick * 0.4);
    });
    k.flesh.wire(loop, thick, skin, trunkBones(), 48, 8);
  };
  const lapels = (from: number, wide: number, ease: number, gap: (y: number) => number, skin: Skin): void => {
    for (const side of [-1, 1])
      k.flesh.patch(
        6,
        14,
        (u, v) => {
          const y = mix(from, 1.468, v);
          const notch = v > 0.7 && v < 0.78 ? 0.55 : 1;
          const span =
            wide * Math.sin(Math.min(1, v * 1.35 + 0.02) * Math.PI * 0.5) * notch * (v > 0.78 ? 0.8 : 1);
          const g = gap(y);
          const s = side > 0 ? u : 1 - u;
          const p = k.at(y, side * (g + s * span), ease + 0.007 + Math.sin(s * Math.PI) * 0.004);
          return p;
        },
        skin,
        trunkBones(0.3)
      );
  };
  const tie = (over = 0): void => {
    if (!t.tie) return;
    const look: Skin = { color: colors.tie, part: 2, rough: 0.5 };
    k.flesh.patch(
      4,
      14,
      (u, v) => {
        const y = mix(1.055, 1.45, v);
        const half = v < 0.05 ? 0.002 : mix(0.034, 0.013, smooth(0.05, 0.95, v));
        const p = k.at(y, 0, 0.011 + over + (v > 0.93 ? 0.004 : 0));
        return [(u - 0.5) * 2 * half, y, p[2] - Math.abs(u - 0.5) * 0.006];
      },
      look,
      trunkBones(0.2)
    );
    k.flesh.ball(
      0.0165,
      [0, 1.447, k.at(1.447, 0, 0.008 + over)[2]],
      look,
      [['chest', 1]],
      [1, 0.95, 0.65],
      10
    );
  };

  if (top === 'tshirt' || top === 'sweater' || top === 'hoodie') {
    const loose = top === 'tshirt' ? 0.008 : 0.016;
    const hem = 0.905;
    const ease = (y: number): number =>
      loose + smooth(0.98, 0.94, y) * (top === 'tshirt' ? 0.004 : -0.006) + smooth(1.12, 1.0, y) * 0.007;
    if (t.bottom === 'dress') k.body(1.03, neckline, () => 0.007, main);
    else k.body(hem, neckline, ease, main);
    roundNeck(k.cloth(darker(colors.top, 0.92)), top === 'tshirt' ? 0.0045 : 0.0075, loose);
    if (top === 'tshirt') {
      for (const side of [-1, 1]) k.sleeve(side, 0.36, 0.016, main);
      bare(0.3);
    } else {
      for (const side of [-1, 1]) {
        k.sleeve(side, 0.93, 0.014, main);
        k.arm(side, 0.91, 1.01, (u) => k.armRadius(u) + 0.0075, k.cloth(darker(colors.top, 0.88)));
      }
      if (t.bottom !== 'dress')
        k.piece(
          () => 0,
          () => TAU,
          hem - 0.004,
          hem + 0.045,
          () => loose + 0.0005,
          k.cloth(darker(colors.top, 0.88)),
          trunkBones(),
          36
        );
    }
    if (top === 'hoodie') {
      k.flesh.patch(
        22,
        9,
        (u, v) => {
          const a = Math.PI * 0.42 + u * Math.PI * 1.16;
          const roll = v * Math.PI * 1.15;
          const back = Math.max(0, -Math.cos(a));
          const deep = 0.024 + back * 0.03;
          const r = 0.072 + deep * (1 - Math.cos(roll)) * 0.72;
          return [
            Math.sin(a) * r * 1.12,
            1.452 + Math.sin(roll) * deep * 1.0 - back * 0.022 * v,
            -0.018 + Math.cos(a) * r
          ];
        },
        main,
        [
          ['chest', 0.85],
          ['neck', 0.15]
        ]
      );
      k.piece(
        (v) => -0.95 + v * 0.35,
        (v) => 0.95 - v * 0.35,
        0.955,
        1.09,
        () => 0.027,
        main,
        trunkBones(),
        12
      );
      for (const x of [-1, 1]) {
        const [a, b] = [k.at(1.43, x * 0.42, 0.02), k.at(1.31, x * 0.33, 0.021)];
        k.flesh.wire(
          [a, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, a[2] + 0.017], b],
          0.0028,
          { color: '#e9e6df', part: 4, rough: 0.8 },
          [['chest', 1]],
          8,
          5
        );
      }
    }
    return;
  }

  if (top === 'shirt' || top === 'blouse' || top === 'work') {
    const tucked = outfit !== 'casual';
    const ease = (y: number): number =>
      0.009 + smooth(1.16, 1.06, y) * 0.006 - (tucked ? smooth(1.075, 1.035, y) * 0.012 : 0);
    k.body(tucked ? 1.03 : 0.875, 1.462, ease, main);
    k.collar(k.cloth(top === 'work' ? darker(colors.top, 0.92) : colors.top, 0.8), t.tie ? 0.2 : 0.42);
    k.piece(
      () => -0.1,
      () => 0.1,
      tucked ? 1.06 : 0.88,
      1.435,
      (y) => ease(y) + 0.003,
      main,
      trunkBones(),
      3
    );
    buttons(tucked ? 1.09 : 0.93, 1.4, 6, 0.013, top === 'work' ? darker(colors.top, 0.6) : '#f4f2ec');
    const rolled = outfit === 'apron' || (outfit === 'casual' && t.build < 0.45);
    for (const side of [-1, 1]) {
      k.sleeve(side, rolled ? 0.62 : 0.95, 0.011, main, rolled ? 0 : 0.002);
      if (rolled) k.arm(side, 0.57, 0.66, (u) => k.armRadius(u) + 0.0165, main);
      else k.arm(side, 0.91, 1.02, (u) => k.armRadius(u) + 0.0085, main);
      if (top === 'work' && outfit !== 'hi_vis' && outfit !== 'medic') {
        k.piece(
          () => side * 0.62 - 0.2,
          () => side * 0.62 + 0.2,
          1.245,
          1.325,
          () => 0.0145,
          main,
          trunkBones(),
          5
        );
        k.piece(
          () => side * 0.62 - 0.21,
          () => side * 0.62 + 0.21,
          1.31,
          1.332,
          () => 0.0175,
          main,
          trunkBones(),
          5
        );
      }
    }
    if (rolled) bare(0.55);
    if (outfit === 'uniform' || outfit === 'police') {
      const p = k.at(1.345, 0.62, 0.012);
      k.flesh.ball(
        0.017,
        p,
        { color: '#d9b65a', part: 4, rough: 0.25, metal: 1 },
        [['chest', 1]],
        [1, 1.15, 0.3],
        10
      );
      tie(0.008);
    }
    if (outfit === 'hi_vis' || outfit === 'medic') vest(k);
    if (outfit === 'apron') apron(k);
    return;
  }

  // Everything that opens in front lies over a shirt.
  k.body(1.03, 1.462, () => 0.006, under);
  if (top === 'robe') {
    robe(k, main);
    return;
  }
  const tee = top === 'blazer' && t.fem < 0.6 ? false : t.fem > 0.6;
  if (!tee || top === 'coat') k.collar(under, t.tie ? 0.2 : 0.4);
  if (!t.tie) buttons(1.1, 1.38, 5, 0.007, '#efece4');
  tie();
  const long = top === 'coat';
  const hem = long ? 0.5 : 0.84;
  const button = t.fem > 0.6 ? 1.09 : 1.07;
  const ease = (y: number): number =>
    0.019 + smooth(1.0, 0.86, y) * 0.007 - Math.exp(-(((y - 1.09) / 0.06) ** 2)) * 0.004;
  const gap = (y: number): number =>
    y > button
      ? 0.05 + Math.pow(smooth(button - 0.02, 1.5, y), 0.9) * (long ? 0.5 : 0.56)
      : 0.05 + smooth(button, hem, y) * (long ? 0.2 : 0.3);
  if (long) {
    const flap = (u: number, v: number): V3 => {
      const y = mix(hem, 0.99, v);
      const g = gap(y);
      const p = k.at(Math.max(y, 0.88), g + u * (TAU - 2 * g), 0.026 + smooth(0.95, hem, y) * 0.028);
      return [p[0], y, p[2]];
    };
    k.flesh.patch(40, 16, flap, main, hangingBones);
    k.open(0.98, 1.468, ease, gap, main, trunkBones());
  } else k.open(hem, 1.468, ease, gap, main, trunkBones());
  lapels(button + 0.005, long ? 0.42 : 0.5, 0.019, gap, k.cloth(darker(colors.top, long ? 0.97 : 1.18), 0.7));
  if (!long) buttons(button - 0.005, button - 0.005, 1, 0.02, darker(colors.top, 0.45));
  // The collar behind the neck.
  k.flesh.patch(
    18,
    3,
    (u, v) => {
      const a = Math.PI * 0.36 + u * Math.PI * 1.28;
      const r = 0.08 + v * 0.0 + (1 - v) * 0.012 + t.build * 0.006 - t.fem * 0.01;
      return [Math.sin(a) * r, 1.45 + v * 0.028 - Math.max(0, Math.cos(a)) * 0.02, -0.016 + Math.cos(a) * r];
    },
    main,
    [
      ['chest', 0.9],
      ['neck', 0.1]
    ]
  );
  for (const side of [-1, 1]) {
    k.arm(side, -0.12, 0.975, (u) => k.armRadius(u) + 0.004 + 0.013 + 0.003 * smooth(0.6, 1, u), main);
    k.arm(side, 0.94, 1.01, (u) => k.armRadius(u) + 0.0085, under);
    if (!long)
      k.piece(
        () => side * 0.86 - 0.22,
        () => side * 0.86 + 0.22,
        0.955,
        0.99,
        () => 0.0245,
        main,
        trunkBones(),
        5
      );
    else
      k.piece(
        () => side * 0.7 - 0.24,
        () => side * 0.7 + 0.24,
        0.94,
        1.0,
        () => 0.03,
        main,
        trunkBones(),
        5
      );
  }
  if (!long)
    k.piece(
      () => 0.42,
      () => 0.86,
      1.3,
      1.316,
      () => 0.0235,
      t.build > 0.4 ? under : main,
      trunkBones(),
      5
    );
}

function robe(k: Tailor, main: Skin): void {
  const { t } = k;
  k.open(
    0.98,
    1.462,
    (y) => 0.024 + smooth(1.4, 1.0, y) * 0.026,
    (y) => 0.02 + smooth(1.3, 1.47, y) * 0.42,
    main,
    trunkBones()
  );
  k.flesh.patch(
    54,
    26,
    (u, v) => {
      const y = mix(0.13, 0.985, v);
      const a = u * TAU;
      const down = smooth(0.985, 0.2, y);
      const p = k.at(Math.max(y, 0.93), a, 0.05 + down * 0.036 + 0.012 * down * Math.sin(a * 11));
      return [p[0], y, p[2]];
    },
    main,
    hangingBones
  );
  for (const side of [-1, 1]) {
    k.arm(
      side,
      -0.12,
      0.92,
      (u) => k.armRadius(u) + 0.004 + 0.016 + 0.046 * smooth(0.35, 0.95, u),
      main,
      1.25
    );
    k.arm(side, 0.6, 1.01, (u) => k.armRadius(u) + 0.008, k.cloth(t.colors.under, 0.75));
  }
  // White bands at the neck, or a lace collar.
  const white: Skin = { color: '#f3f1ea', part: 2, rough: 0.8 };
  k.collar(white, 0.3);
  if (t.fem > 0.5)
    k.piece(
      () => -0.75,
      () => 0.75,
      1.36,
      1.45,
      () => 0.031,
      white,
      trunkBones(),
      12
    );
  else
    for (const side of [-1, 1])
      k.piece(
        () => side * 0.13 - 0.1,
        (v) => side * 0.13 + 0.1 - v * 0.04,
        1.3,
        1.44,
        () => 0.03,
        white,
        trunkBones(),
        4
      );
}

function apron(k: Tailor): void {
  const { accent } = k.t.colors;
  const look = k.cloth(accent, 0.9);
  k.flesh.patch(
    16,
    22,
    (u, v) => {
      const y = mix(0.56, 1.31, v);
      const wide = y > 1.06 ? 0.72 : mix(0.72, 1.35, smooth(1.09, 1.0, y));
      const p = k.at(
        Math.max(0.9, y),
        (u - 0.5) * 2 * wide,
        0.021 + smooth(0.95, 0.6, y) * 0.022 - (u === 0 || u === 1 ? 0.005 : 0)
      );
      return [p[0], y, p[2]];
    },
    look,
    hangingBones
  );
  k.piece(
    () => 0.9,
    () => TAU - 0.9,
    1.035,
    1.055,
    () => 0.019,
    look,
    trunkBones(),
    24
  );
  for (const side of [-1, 1]) {
    const from = k.at(1.305, side * 0.68, 0.02);
    k.flesh.wire(
      [from, k.at(1.4, side * 0.8, 0.02), [side * 0.078, 1.472, -0.02], [side * 0.03, 1.476, -0.088]],
      0.0055,
      look,
      [['chest', 1]],
      14,
      6
    );
  }
}

function vest(k: Tailor): void {
  const lime = k.t.colors.accent.charCodeAt(2) % 2 === 0;
  const look = k.cloth(lime ? '#cfe03a' : '#f0762a', 0.8);
  const band: Skin = { color: '#d9dcdc', part: 4, rough: 0.35, metal: 0.4 };
  const gap = (y: number): number => 0.07 + smooth(1.22, 1.47, y) * 0.55;
  k.open(0.9, 1.462, () => 0.021, gap, look, trunkBones());
  for (const y of [0.985, 1.12])
    k.piece(
      () => 0.075,
      () => TAU - 0.075,
      y,
      y + 0.045,
      () => 0.027,
      band,
      trunkBones(),
      32
    );
  for (const side of [-1, 1]) {
    k.piece(
      (v) => side * (0.62 - v * 0.04) - 0.13,
      (v) => side * (0.62 - v * 0.04) + 0.13,
      1.16,
      1.435,
      () => 0.027,
      band,
      trunkBones(),
      3
    );
    k.piece(
      (v) => Math.PI + side * (0.62 - v * 0.04) - 0.13,
      (v) => Math.PI + side * (0.62 - v * 0.04) + 0.13,
      1.16,
      1.435,
      () => 0.027,
      band,
      trunkBones(),
      3
    );
    // Short caps over the shoulders.
    k.arm(side, 0, 0.05, (u) => k.armRadius(u) + 0.021, look);
  }
}

function helmet(k: Tailor, put: (p: V3) => V3): void {
  const color = k.t.colors.accent.charCodeAt(1) % 2 ? '#f2f1ec' : '#f0b429';
  const look: Skin = { color, part: 4, rough: 0.3 };
  const bones: Weights = [['head', 1]];
  k.flesh.patch(
    32,
    12,
    (u, v) => {
      const a = u * TAU;
      const up = v * Math.PI * 0.5;
      const ridge = 0.004 * Math.exp(-((Math.sin(a) / 0.16) ** 2)) * Math.sin(up);
      return put([
        Math.sin(a) * Math.cos(up) * 0.101,
        0.048 + Math.sin(up) * (0.096 + ridge),
        -0.012 + Math.cos(a) * Math.cos(up) * 0.121
      ]);
    },
    look,
    bones
  );
  k.flesh.patch(
    32,
    2,
    (u, v) => {
      const a = u * TAU;
      const brim = v < 0.75 && v > 0.25 ? 0.012 + Math.max(0, Math.cos(a)) ** 2 * 0.034 : 0;
      return put([
        Math.sin(a) * (0.1 + Math.min(brim, 0.014)),
        0.043 + v * 0.007 - brim * 0.1,
        -0.012 + Math.cos(a) * (0.12 + brim)
      ]);
    },
    look,
    bones
  );
}

/** One person as a single mesh without a pose. */
export function buildBody(
  t: Traits,
  seed: string
): { geometry: THREE.BufferGeometry; joints: ReturnType<typeof joints> } {
  const k = new Tailor(t);
  const { m, flesh } = k;
  const put = (p: V3): V3 => [m.head[0] + p[0], m.head[1] + p[1], m.head[2] + p[2]];
  buildHead(flesh, t, put, m.headSize);
  if (t.helmet) {
    const under = { ...t, hairStyle: t.fem > 0.6 ? ('ponytail' as const) : ('buzz' as const) };
    buildHair(flesh, under, put, m.headSize, seed);
    helmet(k, put);
  } else buildHair(flesh, t, put, m.headSize, seed);
  buildGlasses(flesh, t, put, m.headSize);
  k.neck();
  legsOf(k);
  dress(k);
  for (const side of [-1, 1]) {
    k.hand(side, k.skin);
    k.shoe(side);
  }
  return { geometry: flesh.build(), joints: joints(t) };
}
