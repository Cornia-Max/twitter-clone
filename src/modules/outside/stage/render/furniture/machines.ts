import * as THREE from 'three';
import { BLACK, DARK, STEEL } from './make';
import type { Look } from '../kit';
import type { Maker } from './make';

/** The server room. Status lights are drawn separately, because they change. */

const rack: Maker = (k, i, s) => {
  const { w, d, h } = i;
  const { r } = s;
  const frame: Look = { color: s.style.metal, rough: 0.5, metal: 0.25 };
  const z = d / 2;
  k.box(w, h - 0.06, d - 0.06, 0, 0.05, -0.03, { ...frame, r: 0.004 });
  k.box(w, 0.05, d - 0.08, 0, 0, -0.03, BLACK);
  for (const x of [-1, 1]) k.box(0.05, h, 0.05, x * (w / 2 - 0.025), 0, z - 0.028, { ...frame, r: 0.004 });
  k.box(w, 0.07, 0.05, 0, h - 0.07, z - 0.028, frame);
  k.box(w, 0.07, 0.05, 0, 0, z - 0.028, frame);
  // Rack units from top to bottom: patch panel, switches, servers, blanks.
  const wide = w - 0.115;
  const unit = 0.0445;
  let y = h - 0.09;
  const face = z - 0.045;
  const body = r.pick(['#33363a', '#232528', '#8f9396']);
  let first = true;
  while (y > 0.12) {
    const kind = first
      ? 'patch'
      : r.weighted([
          { item: 'one', weight: 5 },
          { item: 'two', weight: 4 },
          { item: 'gpu', weight: 3 },
          { item: 'blank', weight: 1 },
          { item: 'switch', weight: 1 }
        ]);
    first = false;
    const units = { patch: 1, one: 1, two: 2, gpu: 4, blank: 1, switch: 1 }[kind as 'one'];
    const high = Math.min(units * unit, y - 0.075);
    if (high < unit * 0.9) break;
    y -= high;
    const look: Look =
      kind === 'blank'
        ? BLACK
        : { color: kind === 'patch' || kind === 'switch' ? '#1c1d1f' : body, rough: 0.42, metal: 0.55 };
    k.box(wide, high - 0.003, 0.03, 0, y, face - 0.012, { ...look, r: 0.002 });
    if (kind === 'one' || kind === 'two') {
      const bays = kind === 'one' ? 8 : 12;
      for (let j = 0; j < bays; j++)
        k.box(
          (wide * 0.78) / bays - 0.003,
          high - 0.013,
          0.004,
          -wide * 0.4 + ((j + 0.5) * wide * 0.78) / bays,
          y + 0.005,
          face + 0.0045,
          { color: '#17181a', rough: 0.45, metal: 0.5, r: 0.001 }
        );
      for (const x of [-1, 1])
        k.box(0.012, high - 0.012, 0.022, x * (wide / 2 - 0.008), y + 0.005, face + 0.008, {
          ...STEEL,
          r: 0.002
        });
    } else if (kind === 'gpu') {
      for (let j = 0; j < 4; j++) {
        k.box(wide / 4 - 0.012, high - 0.02, 0.005, ((j + 0.5) / 4 - 0.5) * wide, y + 0.009, face + 0.004, {
          color: '#141517',
          rough: 0.6,
          metal: 0.4
        });
        k.add(ring(), ((j + 0.5) / 4 - 0.5) * wide, y + high / 2, face + 0.0075, {
          color: '#2e3134',
          rough: 0.4,
          metal: 0.8
        });
      }
    } else if (kind === 'patch' || kind === 'switch') {
      for (let j = 0; j < 18; j++)
        k.box(0.013, 0.013, 0.003, ((j + 0.5) / 18 - 0.5) * (wide - 0.06), y + 0.014, face + 0.0045, {
          color: '#0c0d0e',
          rough: 0.6,
          r: 0.0005
        });
      for (let j = 0; j < 7; j++) {
        const x = r.float(-0.2, 0.2);
        const low = y - r.float(0.03, 0.1);
        const side = r.pick([-1, 1]);
        k.tube(
          [
            [x, y + 0.02, face + 0.005],
            [x, y + 0.012, face + 0.03],
            [(x + side * wide * 0.5) / 2, low, face + 0.034],
            [side * (wide / 2 + 0.004), low - 0.08, face + 0.022]
          ],
          0.0028,
          { color: r.pick(['#2f6fae', '#d9a62e', '#c4c6c8', '#4a8a5a', '#a8382c']), rough: 0.6, steps: 9 }
        );
      }
    }
  }
  // Cables up to the tray.
  for (let j = 0; j < 5; j++)
    k.tube(
      [
        [-0.12 + j * 0.06, h - 0.02, -0.25],
        [-0.12 + j * 0.05, h + 0.2, -0.22],
        [-0.1 + j * 0.045, h + 0.36, -0.1]
      ],
      0.0065,
      { color: r.pick(['#2f6fae', '#26282b', '#26282b', '#d9a62e']), rough: 0.6, steps: 7 }
    );
};

const ring = (): THREE.BufferGeometry => new THREE.TorusGeometry(0.045, 0.004, 6, 20);

const cableTray: Maker = (k, i, s) => {
  const { w, d } = i;
  for (const z of [-1, 1])
    for (const y of [0, 0.09]) k.bar([-w / 2, y, (z * d) / 2], [w / 2, y, (z * d) / 2], 0.005, STEEL);
  const n = Math.round(w / 0.12);
  for (let j = 0; j <= n; j++) {
    const x = -w / 2 + (j * w) / n;
    k.tube(
      [
        [x, 0.09, -d / 2],
        [x, 0, -d / 2],
        [x, 0, d / 2],
        [x, 0.09, d / 2]
      ],
      0.0035,
      { ...STEEL, smooth: false, steps: 6 }
    );
  }
  const colors = [
    '#2f6fae',
    '#2f6fae',
    '#26282b',
    '#d9a62e',
    '#26282b',
    '#c4c6c8',
    '#2f6fae',
    '#4a8a5a',
    '#26282b'
  ];
  for (const [j, color] of colors.entries()) {
    const z = (j - 4) * 0.036;
    k.tube(
      [
        [-w / 2 + 0.03, 0.02, z],
        [-w / 6, 0.03 + (j % 3) * 0.008, z + s.r.float(-0.02, 0.02)],
        [w / 6, 0.022 + (j % 2) * 0.014, z + s.r.float(-0.02, 0.02)],
        [w / 2 - 0.03, 0.02, z]
      ],
      0.012,
      { color, rough: 0.6, steps: 18 }
    );
  }
};

const crac: Maker = (k, i, s) => {
  const { w, d, h } = i;
  k.box(w, h, d, 0, 0, 0, { color: '#e3e4e2', rough: 0.45, r: 0.01 });
  const doors = 3;
  // Fans under grilles on top, plain service panels behind.
  for (const x of [-0.5, 0.5]) {
    k.cyl(0.27, 0.27, 0.02, x * w * 0.5, h, 0, { color: '#2b2e30', rough: 0.6, sides: 36 });
    for (let q = 1; q < 5; q++)
      k.add(new THREE.TorusGeometry(q * 0.058, 0.004, 5, 36), x * w * 0.5, h + 0.026, 0, {
        color: '#b9bcbc',
        metal: 0.8,
        rough: 0.4,
        rx: Math.PI / 2
      });
    for (let q = 0; q < 3; q++)
      k.box(0.52, 0.006, 0.012, x * w * 0.5, h + 0.022, 0, {
        color: '#b9bcbc',
        metal: 0.8,
        rough: 0.4,
        ry: (q * Math.PI) / 3
      });
  }
  for (let j = 0; j < 2; j++) {
    k.box(w / 2 - 0.05, h - 0.2, 0.01, (j - 0.5) * (w / 2), 0.1, -d / 2 - 0.004, {
      color: '#dadcdb',
      rough: 0.5
    });
    for (let q = 0; q < 9; q++)
      k.box(w / 2 - 0.2, 0.012, 0.01, (j - 0.5) * (w / 2), h - 0.62 + q * 0.04, -d / 2 - 0.012, {
        color: '#a4a8a8',
        rough: 0.5
      });
  }
  k.tube(
    [
      [w * 0.36, 0.0, -d / 2 - 0.05],
      [w * 0.36, 0.5, -d / 2 - 0.05],
      [w * 0.36, 0.56, -d / 2]
    ],
    0.028,
    { color: '#b9793f', metal: 1, rough: 0.35 }
  );
  k.tube(
    [
      [w * 0.42, 0.0, -d / 2 - 0.05],
      [w * 0.42, 0.42, -d / 2 - 0.05],
      [w * 0.42, 0.48, -d / 2]
    ],
    0.02,
    { color: '#2b2e30', rough: 0.7 }
  );
  for (let j = 0; j < doors; j++) {
    const x = ((j + 0.5) / doors - 0.5) * w;
    k.box(w / doors - 0.015, h * 0.48, 0.012, x, 0.1, d / 2 + 0.003, { color: '#d5d7d6', rough: 0.5 });
    for (let q = 0; q < 15; q++)
      k.box(w / doors - 0.08, 0.012, 0.012, x, 0.16 + q * 0.055, d / 2 + 0.012, {
        color: '#8f9394',
        rough: 0.5,
        metal: 0.4,
        rx: 0.5
      });
    k.box(w / doors - 0.015, h * 0.32, 0.012, x, h * 0.6, d / 2 + 0.003, { color: '#dfe1df', rough: 0.5 });
  }
  k.box(0.2, 0.15, 0.01, 0.0, h - 0.42, d / 2 + 0.012, BLACK);
  k.card(0.17, 0.11, 0, h - 0.345, d / 2 + 0.0185, { mat: 'screen', color: 'rgb(150,240,240)', rough: 0.2 });
  k.box(0.34, 0.045, 0.004, -w / 3, h - 0.14, d / 2 + 0.003, { color: s.style.accent, rough: 0.4 });
};

const ups: Maker = (k, i) => {
  const { w, d, h } = i;
  const n = 2;
  for (let j = 0; j < n; j++) {
    const x = ((j + 0.5) / n - 0.5) * w;
    k.box(w / n - 0.008, h, d, x, 0, 0, { color: '#2a2c2f', rough: 0.45, metal: 0.2, r: 0.008 });
    k.box(w / n - 0.05, h - 0.12, 0.008, x, 0.06, -d / 2 - 0.003, {
      color: '#383b3f',
      rough: 0.5,
      metal: 0.2
    });
    for (let q = 0; q < 12; q++) {
      k.box(w / n - 0.16, 0.014, 0.01, x, 0.2 + q * 0.055, -d / 2 - 0.008, { color: '#17181a', rough: 0.7 });
      if (q < 9) k.box(w / n - 0.14, 0.004, 0.02, x, h, (q - 4) * d * 0.09, { color: '#17181a', rough: 0.7 });
    }
    for (let q = 0; q < 10; q++)
      k.box(w / n - 0.12, 0.014, 0.008, x, 0.14 + q * 0.05, d / 2 + 0.002, { color: '#101113', rough: 0.7 });
    k.box(0.2, 0.13, 0.008, x, h - 0.42, d / 2 + 0.002, BLACK);
    k.card(0.17, 0.1, x, h - 0.355, d / 2 + 0.007, {
      mat: 'screen',
      color: `rgb(${70 + j * 60},240,240)`,
      rough: 0.2
    });
    k.box(0.014, 0.014, 0.004, x + 0.14, h - 0.36, d / 2 + 0.002, {
      mat: 'glow',
      color: '#6fe08c',
      rough: 1.8
    });
  }
  k.plate(
    [
      [0, 0],
      [0.09, 0],
      [0.045, 0.078]
    ],
    0.002,
    -0.35,
    h - 0.75,
    d / 2 + 0.002,
    { color: '#e8b33a', rough: 0.5 }
  );
};

const crashCart: Maker = (k, i) => {
  const { w, d } = i;
  for (const y of [0.18, 0.6, 0.97])
    k.box(w, 0.025, d, 0, y, 0, { color: '#d9dad8', rough: 0.45, metal: 0.2, r: 0.008 });
  for (const x of [-1, 1])
    for (const z of [-1, 1]) {
      k.bar(
        [x * (w / 2 - 0.03), 0.09, z * (d / 2 - 0.03)],
        [x * (w / 2 - 0.03), 0.98, z * (d / 2 - 0.03)],
        0.012,
        STEEL
      );
      k.cyl(0.04, 0.04, 0.022, x * (w / 2 - 0.03), 0.028, z * (d / 2 - 0.03), { ...BLACK, rz: Math.PI / 2 });
    }
  k.box(0.4, 0.1, 0.3, -0.1, 0.625, 0, DARK);
  k.tube(
    [
      [0.2, 0.63, 0],
      [0.28, 0.66, 0.08],
      [0.2, 0.66, 0.14],
      [0.14, 0.65, 0.04],
      [0.22, 0.66, 0.0]
    ],
    0.008,
    { color: '#2f6fae', rough: 0.6 }
  );
  k.box(0.3, 0.16, 0.34, 0.15, 0.2, 0, { color: '#b58a52', rough: 0.85 });
};

const extinguisher: Maker = (k) => {
  k.lathe(
    [
      [0.06, 0],
      [0.07, 0.015],
      [0.07, 0.38],
      [0.05, 0.43],
      [0.022, 0.46],
      [0.022, 0.49]
    ],
    0,
    0,
    0,
    { color: '#a8241e', rough: 0.28 }
  );
  k.box(0.05, 0.035, 0.03, 0, 0.485, 0, BLACK);
  k.bar([0, 0.5, -0.02], [0, 0.54, 0.09], 0.007, BLACK);
  k.tube(
    [
      [0.02, 0.49, 0],
      [0.09, 0.45, 0.02],
      [0.085, 0.2, 0.03]
    ],
    0.009,
    BLACK
  );
  k.cyl(0.071, 0.071, 0.13, 0, 0.2, 0, { color: '#efece4', rough: 0.6, open: true });
};

export const MACHINES: Record<string, Maker> = { rack, cableTray, crac, ups, crashCart, extinguisher };
