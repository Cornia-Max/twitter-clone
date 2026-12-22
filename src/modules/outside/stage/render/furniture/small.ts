import * as THREE from 'three';
import { BLACK, BOOKS, BRASS, CHROME, DARK, PAPER, STEEL } from './make';
import { glass, vaseShape } from './storage';
import type { Kit, Look } from '../kit';
import type { Maker, Workshop } from './make';

const screenLook = (s: Workshop): Look => ({
  mat: 'screen',
  // Not a colour: which picture, dark or light, text or chart.
  color: `rgb(${s.r.int(10, 250)},${s.r.chance(0.6) ? 230 : 20},${s.r.chance(0.3) ? 230 : 20})`,
  rough: 0.25
});

const monitor: Maker = (k, i, s) => {
  const { w, h } = i;
  const high = Math.min(w * 0.58, h - 0.1);
  k.box(w, high, 0.022, 0, h - high, 0.0, { ...BLACK, r: 0.006 });
  k.card(w - 0.018, high - 0.022, 0, h - high / 2, 0.0118, screenLook(s));
  k.box(0.045, h - high / 2, 0.014, 0, 0.01, -0.025, { ...DARK, metal: 0.3 });
  k.box(0.24, 0.012, 0.17, 0, 0, -0.01, { ...DARK, metal: 0.3, r: 0.005 });
  s.lamp(0, h - high / 2, 0.16, 0.12, 1.3, 0);
};

const laptop: Maker = (k, i, s) => {
  const { w, d } = i;
  const shell = s.r.chance(0.6)
    ? { color: '#c3c5c7', rough: 0.35, metal: 0.8 }
    : { color: '#2c2e31', rough: 0.4, metal: 0.4 };
  k.box(w, 0.014, d, 0, 0, 0, { ...shell, r: 0.005 });
  k.box(w - 0.05, 0.001, d * 0.45, 0, 0.014, -d * 0.14, { color: '#1c1d1f', rough: 0.6, r: 0.0004 });
  k.within(
    0,
    0.014,
    -d / 2,
    0,
    () => {
      k.box(w, d * 0.96, 0.007, 0, 0, 0, { ...shell, r: 0.003 });
      k.card(w - 0.014, d * 0.96 - 0.018, 0, d * 0.48, 0.0045, screenLook(s));
    },
    -0.28
  );
  s.lamp(0, 0.15, 0.1, 0.06, 0.9, 0);
};

const keyboard: Maker = (k, i) => {
  k.box(i.w, 0.014, i.d, 0, 0, 0, { color: '#e2e2df', rough: 0.5, r: 0.005 });
  for (let r = 0; r < 4; r++)
    k.box(i.w - 0.03, 0.006, 0.024, 0, 0.013, (r - 1.5) * 0.029, { color: '#f4f4f2', rough: 0.6, r: 0.003 });
  k.box(0.058, 0.024, 0.1, i.w / 2 + 0.09, 0, 0.01, { color: '#efefec', rough: 0.4, r: 0.012 });
};

const papers: Maker = (k, i, s) => {
  const n = Math.max(1, Math.round(i.h / 0.012));
  for (let j = 0; j < n; j++)
    k.box(
      0.21,
      Math.max(0.002, i.h / n - 0.001),
      0.297,
      s.r.float(-0.012, 0.012),
      (j * i.h) / n,
      s.r.float(-0.012, 0.012),
      { ...PAPER, ry: s.r.float(-0.12, 0.12), r: 0.0006 }
    );
  for (let j = 0; j < 9; j++)
    k.box(j % 4 === 3 ? 0.09 : 0.15, 0.0004, 0.003, j % 4 === 3 ? -0.03 : 0, i.h + 0.0012, -0.1 + j * 0.019, {
      color: '#8d8d92',
      rough: 0.9,
      r: 0.0002
    });
  if (i.variant % 2) {
    k.box(0.21, 0.0015, 0.297, 0.15, 0, 0.03, { ...PAPER, ry: 0.35, r: 0.0005 });
    k.bar([0.1, i.h + 0.007, 0.06], [0.14, i.h + 0.007, -0.07], 0.0045, {
      color: s.r.pick(['#1f2c44', '#26282a', '#8a2f2a']),
      rough: 0.3
    });
  }
};

const pile: Maker = (k, i, s) => {
  const n = Math.max(2, Math.round(i.h / 0.03));
  for (let j = 0, y = 0; j < n; j++) {
    const thick = s.r.float(0.018, 0.032);
    const w = i.w * s.r.float(0.78, 1);
    k.box(w, thick, i.d * s.r.float(0.85, 1), 0, y, 0, {
      color: s.r.pick(BOOKS),
      rough: 0.55,
      ry: s.r.float(-0.2, 0.2),
      r: 0.003
    });
    y += thick;
  }
};

export function cupShape(k: Kit, x: number, y: number, z: number, color: string, saucer: boolean): void {
  if (saucer)
    k.lathe(
      [
        [0.03, 0],
        [0.066, 0.01],
        [0.064, 0.013],
        [0.001, 0.006]
      ],
      x,
      y,
      z,
      { color, rough: 0.25, sides: 22 }
    );
  k.lathe(
    [
      [0.022, 0.006],
      [0.036, 0.022],
      [0.04, 0.062],
      [0.037, 0.062],
      [0.034, 0.05],
      [0.001, 0.049]
    ],
    x,
    y,
    z,
    { color, rough: 0.25, sides: 22 }
  );
  k.cyl(0.0345, 0.0345, 0.001, x, y + 0.05, z, { color: '#4a2a18', rough: 0.2, sides: 20 });
  k.tube(
    [
      [x + 0.037, y + 0.052, z],
      [x + 0.058, y + 0.047, z],
      [x + 0.055, y + 0.026, z],
      [x + 0.035, y + 0.022, z]
    ],
    0.0042,
    { color, rough: 0.25, steps: 10 }
  );
}

const cups: Maker = (k, i, s) => {
  const color = s.r.pick(['#efebe3', '#d9d0c0', '#5e6f64', '#f1efea']);
  const cols = Math.floor(i.w / 0.095);
  for (let a = 0; a < cols; a++)
    for (let b = 0; b < 2; b++) {
      const n = s.r.int(1, 3);
      for (let j = 0; j < n; j++)
        k.lathe(
          [
            [0.026, 0],
            [0.04, 0.01],
            [0.042, 0.06],
            [0.039, 0.06],
            [0.03, 0.008],
            [0.001, 0.006]
          ],
          (a - (cols - 1) / 2) * 0.093,
          j * 0.042,
          (b - 0.5) * 0.095,
          { color, rough: 0.28, sides: 16 }
        );
    }
};

const setting: Maker = (k, _i, s) => {
  k.lathe(
    [
      [0.08, 0],
      [0.135, 0.012],
      [0.133, 0.016],
      [0.085, 0.006],
      [0.001, 0.005]
    ],
    0,
    0,
    0,
    { color: '#f4f2ee', rough: 0.22, sides: 32 }
  );
  k.box(0.065, 0.012, 0.13, 0, 0.01, 0, {
    mat: 'fabric',
    color: s.r.pick(['#e9e4d8', '#5b6a5e', '#7a3b35']),
    r: 0.004
  });
  k.box(0.018, 0.003, 0.19, -0.17, 0, 0, { ...STEEL, r: 0.001 });
  for (const x of [0.16, 0.185]) k.box(0.013, 0.003, 0.2, x, 0, 0, { ...STEEL, r: 0.001 });
  glass(k, 0.13, 0, -0.14, 0.19);
};

const candle: Maker = (k, _i, s) => {
  k.lathe(
    [
      [0.034, 0],
      [0.036, 0.004],
      [0.034, 0.075],
      [0.031, 0.075],
      [0.031, 0.006]
    ],
    0,
    0,
    0,
    { mat: 'glass', color: '#ffe9c9', rough: 0.08, sides: 18 }
  );
  k.cyl(0.028, 0.028, 0.045, 0, 0.003, 0, { color: '#f1e6cf', rough: 0.6 });
  k.ball(0.0065, 0, 0.062, 0, { mat: 'glow', color: '#ffb45a', rough: 5, sy: 2.1, sides: 10 });
  s.lamp(0, 0.13, 0, 0.28, 1.8, 1);
};

const flowers = (k: Kit, s: Workshop, y: number, n: number, spread: number, long: number): void => {
  const color = s.r.pick(['#e8d9c0', '#c4553f', '#e6b84a', '#d78c9a', '#f1efe8', '#8a6aa0']);
  for (let j = 0; j < n; j++) {
    const a = s.r.float(0, 6.28);
    const out = s.r.float(0.2, 1) * spread;
    const tip: [number, number, number] = [
      Math.cos(a) * out,
      y + long * s.r.float(0.7, 1.05),
      Math.sin(a) * out
    ];
    k.tube([[0, y, 0], [tip[0] * 0.35, y + long * 0.5, tip[2] * 0.35], tip], 0.0018, {
      color: '#55693f',
      rough: 0.7,
      steps: 5
    });
    if (j % 3 === 2) {
      for (let q = 0; q < 3; q++)
        leaf(
          k,
          tip[0] * (0.4 + q * 0.2),
          y + long * (0.4 + q * 0.18),
          tip[2] * (0.4 + q * 0.2),
          0.075,
          0.026,
          a + q,
          0.7,
          '#5f7a4a'
        );
    } else {
      k.ball(s.r.float(0.014, 0.024), ...tip, { color, rough: 0.75, sy: 0.7, sides: 9 });
      k.ball(0.007, tip[0], tip[1] + 0.011, tip[2], { color: '#e0b14a', rough: 0.8, sides: 6 });
    }
  }
};

/** A curved leaf from its base, pointing away at an angle. */
export function leaf(
  k: Kit,
  x: number,
  y: number,
  z: number,
  long: number,
  wide: number,
  turn: number,
  up: number,
  color: string,
  droop = 0.8
): void {
  k.add(leafShape(long, wide, droop), x, y, z, { mat: 'leaf', color, ry: turn, rx: -up, rough: 0.5 }, true);
}

function leafShape(long: number, wide: number, droop: number): THREE.BufferGeometry {
  const rows = 6;
  const position: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  for (let j = 0; j <= rows; j++) {
    const t = j / rows;
    const half = wide * Math.sin(Math.PI * Math.pow(t, 0.72)) * (1 - t * 0.12) + 0.0008;
    const bend = droop * t * 0.95;
    const [out, high] = [
      ((Math.sin(bend) / Math.max(droop, 0.01)) * long) / 0.95,
      -((1 - Math.cos(bend)) / Math.max(droop, 0.01)) * long
    ];
    for (const side of [-1, 0, 1]) {
      position.push(side * half, high + (side ? half * 0.28 : 0), out);
      uv.push(side, t);
    }
    if (!j) continue;
    const a = j * 3;
    for (const c of [0, 1]) index.push(a + c - 3, a + c - 2, a + c, a + c - 2, a + c + 1, a + c);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

const vase: Maker = (k, i, s) => {
  const high = Math.min(0.24, i.h * 0.55);
  vaseShape(k, s, 0, 0, 0, high);
  flowers(k, s, high * 0.8, i.h > 0.25 ? 14 : 8, i.w * 0.8, i.h * 0.85);
};

const fruit: Maker = (k, _i, s) => {
  k.lathe(
    [
      [0.05, 0],
      [0.11, 0.03],
      [0.15, 0.08],
      [0.145, 0.08],
      [0.1, 0.035],
      [0.001, 0.015]
    ],
    0,
    0,
    0,
    { ...s.wood, sides: 32 }
  );
  const colors = s.r.pick([
    ['#e0862a', '#e39a35'],
    ['#7f9a3c', '#a8382c'],
    ['#d9b23a', '#c98f2a']
  ]);
  for (let j = 0; j < 7; j++)
    k.ball(
      0.036,
      Math.cos(j * 1.05) * (j ? 0.07 : 0),
      j ? 0.062 : 0.105,
      Math.sin(j * 1.05) * (j ? 0.07 : 0),
      { color: colors[j % 2], rough: 0.4, sides: 14 }
    );
};

const jug: Maker = (k, i) => {
  k.lathe(
    [
      [0.05, 0],
      [0.056, 0.02],
      [0.056, 0.13],
      [0.045, 0.19],
      [0.05, 0.23],
      [0.047, 0.23],
      [0.042, 0.19]
    ],
    -i.w / 2 + 0.08,
    0,
    0,
    { mat: 'glass', color: '#e2edf0', rough: 0.04 }
  );
  k.cyl(0.052, 0.05, 0.12, -i.w / 2 + 0.08, 0.006, 0, { mat: 'glass', color: '#cfe0e6', rough: 0.02 });
  for (const [x, z] of [
    [0.04, 0.03],
    [0.12, -0.03]
  ])
    k.lathe(
      [
        [0.028, 0],
        [0.032, 0.09],
        [0.03, 0.09],
        [0.026, 0.006]
      ],
      x,
      0,
      z,
      { mat: 'glass', color: '#eef3f3', rough: 0.04, sides: 16 }
    );
};

const jar: Maker = (k, _i, s) => {
  k.lathe(
    [
      [0.07, 0],
      [0.08, 0.02],
      [0.08, 0.14],
      [0.06, 0.17],
      [0.058, 0.18]
    ],
    0,
    0,
    0,
    { mat: 'glass', color: '#e6eeee', rough: 0.05 }
  );
  k.cyl(0.064, 0.064, 0.025, 0, 0.18, 0, s.wood);
  for (let j = 0; j < 14; j++)
    k.ball(0.024, Math.cos(j * 2.4) * 0.042, 0.025 + Math.floor(j / 4) * 0.03, Math.sin(j * 2.4) * 0.042, {
      color: s.r.pick(['#a8743c', '#c08a4a', '#6d4224']),
      rough: 0.8,
      sy: 0.6,
      sides: 8
    });
};

const pastryCase: Maker = (k, i, s) => {
  const { w, h, d } = i;
  k.box(w, 0.03, d, 0, 0, 0, STEEL);
  for (const y of [0.032, h * 0.54]) {
    if (y > 0.1)
      k.box(w - 0.04, 0.008, d - 0.18, 0, y - 0.01, -0.05, { mat: 'glass', color: '#dfe9e9', rough: 0.05 });
    for (let a = 0; a < 7; a++)
      for (let b = 0; b < (y > 0.1 ? 2 : 3); b++) {
        const [x, z] = [(a - 3) * ((w - 0.16) / 6.4), (b - 1) * 0.13 - (y > 0.1 ? 0.0 : 0)];
        const kind = (a + (y > 0.1 ? 3 : 0)) % 5;
        if (kind === 0)
          k.tube(
            [
              [x - 0.045, y + 0.015, z + 0.02],
              [x - 0.02, y + 0.03, z - 0.012],
              [x + 0.02, y + 0.03, z - 0.012],
              [x + 0.045, y + 0.015, z + 0.02]
            ],
            0.019,
            { color: '#c4853c', rough: 0.55 }
          );
        else if (kind === 1)
          k.lathe(
            [
              [0.024, 0],
              [0.034, 0.035],
              [0.04, 0.045],
              [0.03, 0.065],
              [0.001, 0.072]
            ],
            x,
            y,
            z,
            { color: '#7a4a28', rough: 0.8, sides: 14 }
          );
        else if (kind === 2)
          k.box(0.06, 0.05, 0.09, x, y, z, { color: '#e7d3a8', rough: 0.7, r: 0.004 }).box(
            0.06,
            0.012,
            0.09,
            x,
            y + 0.05,
            z,
            { color: '#8a3f3a', rough: 0.35, r: 0.004 }
          );
        else if (kind === 3)
          k.add(new THREE.TorusGeometry(0.028, 0.015, 8, 16), x, y + 0.017, z, {
            color: '#b97a44',
            rough: 0.5,
            rx: Math.PI / 2
          });
        else k.cyl(0.036, 0.036, 0.014, x, y, z, { color: '#c89a5c', rough: 0.8, sides: 14 });
      }
  }
  k.box(w, 0.012, d - 0.2, 0, h - 0.012, -0.08, { ...STEEL, r: 0.003 });
  k.plate(
    [
      [-d / 2 + 0.01, 0.03],
      [d / 2 - 0.02, 0.03],
      [d / 2 - 0.04, h * 0.5],
      [d / 2 - 0.2, h - 0.01],
      [-d / 2 + 0.01, h - 0.01]
    ],
    0.004,
    -w / 2 + 0.004,
    0,
    0,
    { mat: 'glass', color: '#dfe9e9', rough: 0.03, ry: -Math.PI / 2 }
  );
  k.plate(
    [
      [-d / 2 + 0.01, 0.03],
      [d / 2 - 0.02, 0.03],
      [d / 2 - 0.04, h * 0.5],
      [d / 2 - 0.2, h - 0.01],
      [-d / 2 + 0.01, h - 0.01]
    ],
    0.004,
    w / 2,
    0,
    0,
    { mat: 'glass', color: '#dfe9e9', rough: 0.03, ry: -Math.PI / 2 }
  );
  k.card(w, h * 0.5, 0, h * 0.28, d / 2 - 0.03, { mat: 'glass', color: '#dfe9e9', rough: 0.03 });
  k.card(w, h * 0.62, 0, h * 0.75, d / 2 - 0.12, { mat: 'glass', color: '#dfe9e9', rough: 0.03, rx: -0.75 });
  k.box(w - 0.06, 0.006, 0.015, 0, h - 0.02, 0.0, { mat: 'glow', color: '#ffe0b0', rough: 1.6 });
  s.lamp(0, h * 0.7, 0.12, 0.5, 1.8);
};

const till: Maker = (k, i, s) => {
  k.box(0.2, 0.012, 0.18, 0, 0, 0, { ...DARK, r: 0.005 });
  k.bar([0, 0.01, -0.03], [0, 0.17, -0.04], 0.014, DARK);
  k.within(
    0,
    0.14,
    0.0,
    0,
    () => {
      k.box(i.w, 0.2, 0.018, 0, 0, 0, { ...BLACK, r: 0.006 });
      k.card(i.w - 0.02, 0.18, 0, 0.1, 0.0095, screenLook(s));
    },
    -0.35
  );
  // The card reader stands on the other side, for the customer.
  k.within(0.26, 0, -0.14, Math.PI, () => {
    k.box(0.075, 0.03, 0.15, 0, 0.012, 0, { ...BLACK, r: 0.01, rx: 0.3 });
    k.box(0.055, 0.002, 0.05, 0, 0.056, -0.03, { color: '#bcd0d6', rough: 0.2, rx: 0.3, r: 0.0005 });
  });
};

const printer: Maker = (k, i) => {
  k.box(i.w, i.h, i.d, 0, 0, 0, { color: '#d8d8d4', rough: 0.45, r: 0.015 });
  k.box(i.w - 0.1, 0.008, 0.05, 0, i.h * 0.55, i.d / 2 - 0.02, BLACK);
  k.box(i.w - 0.12, 0.002, 0.12, 0, i.h * 0.55 + 0.004, i.d / 2 + 0.03, PAPER);
};

const espresso: Maker = (k, i, s) => {
  const { w, d, h } = i;
  const body: Look = s.r.pick([
    STEEL,
    { color: '#23262a', rough: 0.3, metal: 0.4 },
    { color: s.style.accent, rough: 0.3, metal: 0.1 }
  ]);
  k.box(w, 0.1, d - 0.02, 0, 0.04, 0, { ...STEEL, r: 0.012 });
  k.box(w - 0.02, 0.012, 0.22, 0, 0.14, 0.1, { color: '#75777a', rough: 0.4, metal: 1 });
  k.box(w, 0.2, d - 0.16, 0, 0.27, -0.03, { ...body, r: 0.025 });
  k.box(w - 0.06, 0.14, 0.06, 0, 0.13, -d / 2 + 0.06, { ...body, r: 0.01 });
  k.box(w - 0.04, 0.02, d - 0.18, 0, h - 0.03, -0.03, { ...CHROME, r: 0.006 });
  for (const x of [-0.22, 0.12]) {
    k.cyl(0.036, 0.034, 0.06, x, 0.225, 0.13, { ...CHROME, sides: 24 });
    k.bar([x, 0.235, 0.15], [x, 0.225, 0.27], 0.011, BLACK);
    k.cyl(0.028, 0.022, 0.024, x, 0.2, 0.13, CHROME);
    cupShape(k, x, 0.152, 0.13, '#f0ece4', false);
  }
  for (const x of [-1, 1])
    k.tube(
      [
        [x * (w / 2 - 0.05), 0.32, 0.17],
        [x * (w / 2 - 0.045), 0.27, 0.2],
        [x * (w / 2 - 0.06), 0.16, 0.21]
      ],
      0.0055,
      CHROME
    );
  for (let a = 0; a < 7; a++)
    k.lathe(
      [
        [0.024, 0],
        [0.036, 0.01],
        [0.038, 0.055],
        [0.035, 0.055],
        [0.001, 0.05]
      ],
      (a - 3) * 0.095,
      h - 0.01,
      -0.05,
      { color: '#efebe3', rough: 0.3, sides: 14 }
    );
  for (const x of [-1, 1])
    for (const z of [-1, 1]) k.cyl(0.018, 0.014, 0.04, x * (w / 2 - 0.06), 0, z * (d / 2 - 0.08), CHROME);
};

const grinder: Maker = (k, i) => {
  k.box(0.16, 0.05, 0.22, 0, 0, 0.02, { ...DARK, r: 0.012 });
  k.box(0.13, 0.26, 0.15, 0, 0.05, -0.02, { ...DARK, r: 0.02 });
  k.lathe(
    [
      [0.03, 0],
      [0.075, 0.09],
      [0.08, 0.19],
      [0.076, 0.19],
      [0.07, 0.09]
    ],
    0,
    0.31,
    -0.02,
    { mat: 'glass', color: '#cfd6d2', rough: 0.05 }
  );
  k.lathe(
    [
      [0.001, 0.0],
      [0.03, 0.002],
      [0.07, 0.08],
      [0.001, 0.09]
    ],
    0,
    0.315,
    -0.02,
    { color: '#3d2314', rough: 0.8 }
  );
  k.cyl(0.082, 0.08, 0.016, 0, i.h - 0.02, -0.02, BLACK);
};

const coffeeMaker: Maker = (k, i) => {
  k.box(i.w, i.h, 0.2, 0, 0, -0.08, { ...BLACK, r: 0.015 });
  k.box(i.w, 0.1, i.d - 0.02, 0, i.h - 0.1, 0, { ...BLACK, r: 0.015 });
  k.box(i.w, 0.03, i.d - 0.02, 0, 0, 0, { ...STEEL, r: 0.006 });
  cupShape(k, 0, 0.03, 0.08, '#f2f0eb', false);
  k.box(0.1, 0.03, 0.002, 0, i.h - 0.06, i.d / 2 - 0.009, { mat: 'glow', color: '#9fd0e8', rough: 0.9 });
};

const smallPlant: Maker = (k, i, s) => {
  const r = i.w * 0.32;
  k.lathe(
    [
      [r * 0.7, 0],
      [r, i.h * 0.34],
      [r * 0.93, i.h * 0.34],
      [r * 0.85, i.h * 0.28],
      [0.001, i.h * 0.28]
    ],
    0,
    0,
    0,
    { color: s.r.pick(['#e8e3d9', '#b9724f', '#3c4448', '#cfc4ae']), rough: 0.7 }
  );
  const color = s.r.pick(['#4f7044', '#64854f', '#3d6247']);
  const n = 22;
  for (let j = 0; j < n; j++)
    leaf(k, 0, i.h * 0.3, 0, i.w * s.r.float(0.6, 1.0), i.w * 0.1, j * 2.4, s.r.float(0.3, 1.35), color, 1.3);
};

const conferencePhone: Maker = (k) => {
  for (let j = 0; j < 3; j++)
    k.bar([0, 0.022, 0], [Math.cos(j * 2.094) * 0.1, 0.014, Math.sin(j * 2.094) * 0.1], 0.03, {
      ...BLACK,
      end: 0.018
    });
  k.cyl(0.05, 0.06, 0.05, 0, 0, 0, { ...DARK, r: 0.012 });
  k.box(0.012, 0.002, 0.012, 0, 0.0495, 0.03, { mat: 'glow', color: '#7ed49a', rough: 1.5 });
};

const bell: Maker = (k) => {
  k.cyl(0.043, 0.045, 0.012, 0, 0, 0, BLACK);
  k.lathe(
    [
      [0.04, 0],
      [0.038, 0.014],
      [0.026, 0.03],
      [0.001, 0.036]
    ],
    0,
    0.013,
    0,
    BRASS
  );
  k.cyl(0.005, 0.005, 0.014, 0, 0.046, 0, BRASS);
};

const sealPress: Maker = (k) => {
  k.box(0.07, 0.025, 0.2, 0, 0, 0, { ...DARK, metal: 0.5, r: 0.008 });
  k.tube(
    [
      [0, 0.02, -0.08],
      [0, 0.11, -0.075],
      [0, 0.14, -0.02],
      [0, 0.12, 0.05]
    ],
    0.018,
    { ...DARK, metal: 0.5 }
  );
  k.cyl(0.024, 0.024, 0.05, 0, 0.05, 0.05, STEEL);
  k.cyl(0.03, 0.03, 0.012, 0, 0.025, 0.05, BRASS);
  k.bar([0, 0.14, -0.05], [0, 0.19, 0.12], 0.009, { ...STEEL, end: 0.008 });
  k.ball(0.018, 0, 0.192, 0.13, { ...BLACK, sides: 14 });
};

const badges: Maker = (k, _i, s) => {
  for (let a = 0; a < 5; a++)
    for (let b = 0; b < 3; b++)
      k.box(0.08, 0.003, 0.1, (a - 2) * 0.095, 0, (b - 1) * 0.115, {
        color: b === 1 && a % 2 ? s.style.accent : '#f4f3ef',
        rough: 0.5,
        ry: s.r.float(-0.05, 0.05),
        r: 0.001
      });
};

const toolbox: Maker = (k, i) => {
  k.box(i.w, i.h * 0.7, i.d, 0, 0, 0, { color: '#a8382c', rough: 0.45, metal: 0.2, r: 0.01 });
  k.box(i.w + 0.006, 0.02, i.d + 0.006, 0, i.h * 0.62, 0, { color: '#8a2d24', rough: 0.45, metal: 0.2 });
  k.tube(
    [
      [-0.1, i.h * 0.7, 0],
      [-0.1, i.h * 0.95, 0],
      [0.1, i.h * 0.95, 0],
      [0.1, i.h * 0.7, 0]
    ],
    0.009,
    { ...STEEL, smooth: false }
  );
};

const server: Maker = (k, i, s) => {
  k.box(i.w, i.h, i.d, 0, 0, 0, { color: '#a9acae', rough: 0.4, metal: 0.8, r: 0.003 });
  k.box(i.w - 0.03, 0.002, i.d * 0.55, 0, i.h - 0.001, -0.08, { color: '#254a35', rough: 0.5, r: 0.0005 });
  for (let j = 0; j < 4; j++)
    k.box(0.08, 0.03, 0.1, (j - 1.5) * 0.1, i.h, -0.12, { color: '#9da0a2', metal: 1, rough: 0.35 });
  for (let j = 0; j < 8; j++)
    k.box(0.006, 0.026, 0.12, (j - 3.5) * 0.03, i.h, 0.05, {
      color: s.r.pick(['#2a3a30', '#22302a']),
      rough: 0.5
    });
};

const sugar: Maker = (k, _i, s) => {
  k.cyl(0.024, 0.026, 0.09, 0, 0, 0, { mat: 'glass', color: '#eef2f2', rough: 0.05 });
  k.cyl(0.022, 0.024, 0.06, 0, 0.002, 0, { color: '#f3f0e8', rough: 0.9 });
  k.lathe(
    [
      [0.025, 0],
      [0.024, 0.02],
      [0.008, 0.035],
      [0.006, 0.045]
    ],
    0,
    0.088,
    0,
    CHROME
  );
  k.box(0.05, 0.05, 0.02, 0.06, 0, 0, { ...s.wood, r: 0.003 });
};

export const SMALL: Record<string, Maker> = {
  monitor,
  laptop,
  keyboard,
  papers,
  books: pile,
  mug: (k, _i, s) =>
    cupShape(k, 0, 0, 0, s.r.pick(['#efebe3', '#41606e', '#b5674a', '#2f3336', '#d9c9a8']), false),
  cup: (k, _i, s) => cupShape(k, 0, 0, 0, s.r.pick(['#f1eee7', '#e6ded0']), true),
  cups,
  setting,
  candle,
  vase,
  fruit,
  jug,
  jar,
  pastryCase,
  till,
  printer,
  espresso,
  grinder,
  coffeeMaker,
  smallPlant,
  conferencePhone,
  bell,
  sealPress,
  badges,
  toolbox,
  server,
  sugar
};
