import * as THREE from 'three';
import { BLACK, BRASS, DARK, PAPER, STEEL } from './make';
import type { Kit, Look } from '../kit';
import type { Maker } from './make';

/** Courtroom and public buildings, and what stands in the street. */

/** Raised and sunk fields, as joiners make them. The front of a panel looks along +z. */
function panelled(
  k: Kit,
  w: number,
  h: number,
  x: number,
  y: number,
  z: number,
  look: Look,
  pitch = 0.6
): void {
  const n = Math.max(1, Math.round(w / pitch));
  for (let j = 0; j < n; j++) {
    const at = x + ((j + 0.5) / n - 0.5) * w;
    const [pw, ph] = [w / n - 0.12, h - 0.2];
    if (pw < 0.08) continue;
    k.box(pw, ph, 0.014, at, y + 0.1, z + 0.003, { ...look, turn: true, r: 0.012 });
    for (const q of [-1, 1]) {
      k.box(pw + 0.05, 0.022, 0.018, at, y + (q < 0 ? 0.078 : h - 0.1), z + 0.005, { ...look, r: 0.008 });
      k.box(0.022, ph + 0.04, 0.018, at + q * (pw / 2 + 0.012), y + 0.08, z + 0.005, { ...look, r: 0.008 });
    }
  }
}

const judgeBench: Maker = (k, i, s) => {
  const { w, d, h } = i;
  const wood = s.wood;
  k.box(w + 0.0, 0.42, d - 0.1, 0, 0, -0.05, { ...wood, r: 0.006 });
  k.box(w - 0.1, 0.012, d - 0.6, 0, 0.42, -0.25, { mat: 'carpet', color: '#5a2f33' });
  // Front, returns, writing surface, a raised rail that hides the papers.
  k.box(w, h - 0.36, 0.07, 0, 0.36, d / 2 - 0.3, { ...wood, r: 0.006 });
  panelled(k, w - 0.06, h - 0.52, 0, 0.44, d / 2 - 0.262, wood);
  k.box(w + 0.06, 0.05, 0.16, 0, h - 0.05, d / 2 - 0.29, { ...wood, r: 0.016 });
  k.box(w - 0.1, 0.04, 0.55, 0, 1.16, d / 2 - 0.6, { ...wood, r: 0.006 });
  for (const x of [-1, 1]) {
    k.box(0.06, h - 0.44, d * 0.5, x * (w / 2 - 0.03), 0.42, d / 2 - 0.3 - d * 0.25, { ...wood, r: 0.006 });
    k.box(0.09, 0.04, d * 0.5, x * (w / 2 - 0.03), h - 0.04, d / 2 - 0.3 - d * 0.25, { ...wood, r: 0.012 });
  }
  k.box(w, 0.09, 0.02, 0, 0, d / 2 - 0.1, { ...wood, r: 0.01 });
  k.box(1.1, 0.21, 0.32, w / 2 - 0.45, 0, -d / 2 + 0.6, wood);
  // The high chair behind it, papers, gavel, a small lamp.
  k.within(0, 0.42, -0.42, 0, () => {
    k.cushion(0.56, 0.11, 0.5, 0, 0.42, 0.08, { mat: 'leather', color: '#3a211c', puff: 0.12 });
    k.cushion(0.6, 0.12, 0.95, 0, 0.92, -0.17, {
      mat: 'leather',
      color: '#3a211c',
      puff: 0.12,
      rx: -Math.PI / 2
    });
    k.box(0.66, 0.05, 0.05, 0, 1.36, -0.2, { ...wood, r: 0.018 });
    k.cyl(0.04, 0.04, 0.4, 0, 0, 0.05, DARK);
  });
  k.box(0.22, 0.03, 0.3, -0.35, 1.2, d / 2 - 0.62, { ...PAPER, ry: 0.1 });
  k.box(0.26, 0.05, 0.2, 0.75, 1.2, d / 2 - 0.55, { color: '#7a2f2a', rough: 0.6 });
  k.cyl(0.05, 0.055, 0.02, 0.35, 1.2, d / 2 - 0.55, { ...wood, sides: 24 });
  k.cyl(0.024, 0.024, 0.085, 0.35, 1.245, d / 2 - 0.55, { ...wood, rx: Math.PI / 2, r: 0.006 });
  k.bar([0.35, 1.245, d / 2 - 0.55], [0.56, 1.225, d / 2 - 0.6], 0.007, wood);
  k.bar([-0.9, 1.2, d / 2 - 0.5], [-0.9, 1.52, d / 2 - 0.5], 0.007, BRASS);
  k.cyl(0.05, 0.055, 0.014, -0.9, 1.2, d / 2 - 0.5, { ...BRASS, sides: 22 });
  k.cyl(0.045, 0.045, 0.24, -0.9, 1.5, d / 2 - 0.5, { color: '#1f4a34', rough: 0.25, rz: Math.PI / 2 });
  s.lamp(-0.9, 1.46, d / 2 - 0.55, 0.7, 2.2);
  k.tube(
    [
      [0.1, 1.2, d / 2 - 0.45],
      [0.1, 1.4, d / 2 - 0.47],
      [0.06, 1.47, d / 2 - 0.6]
    ],
    0.004,
    BLACK
  );
};

const witnessStand: Maker = (k, i, s) => {
  const { w, d, h } = i;
  k.box(w, 0.16, d, 0, 0, 0, { ...s.wood, r: 0.006 });
  k.box(w, h - 0.16, 0.05, 0, 0.16, d / 2 - 0.03, { ...s.wood, r: 0.005 });
  panelled(k, w, h - 0.2, 0, 0.18, d / 2 - 0.003, s.wood);
  for (const x of [-1, 1]) {
    k.box(0.05, h - 0.16, d * 0.7, x * (w / 2 - 0.025), 0.16, d * 0.13, { ...s.wood, r: 0.005 });
    k.box(0.09, 0.04, d * 0.72, x * (w / 2 - 0.025), h - 0.03, d * 0.13, { ...s.wood, r: 0.014 });
  }
  k.box(w + 0.04, 0.04, 0.16, 0, h - 0.03, d / 2 - 0.05, { ...s.wood, r: 0.014 });
  k.cushion(0.48, 0.09, 0.46, 0, 0.52, -0.1, { mat: 'leather', color: '#3a211c', puff: 0.12 });
  k.cushion(0.46, 0.08, 0.5, 0, 0.86, -0.34, {
    mat: 'leather',
    color: '#3a211c',
    puff: 0.12,
    rx: -Math.PI / 2 + 0.1
  });
  k.box(0.42, 0.36, 0.4, 0, 0.16, -0.1, s.wood);
  k.tube(
    [
      [0.2, h, d / 2 - 0.06],
      [0.2, h + 0.18, d / 2 - 0.08],
      [0.1, h + 0.26, d / 2 - 0.2]
    ],
    0.004,
    BLACK
  );
  k.ball(0.014, 0.095, h + 0.262, d / 2 - 0.21, { ...BLACK, sides: 10 });
};

const juryBox: Maker = (k, i, s) => {
  const { w, d } = i;
  const rail = 0.86;
  k.box(w, 0.14, d, 0, 0, 0, { ...s.wood, r: 0.006 });
  k.box(w, 0.2, d * 0.46, 0, 0.13, -d * 0.27, { ...s.wood, r: 0.006 });
  k.box(w, rail - 0.14, 0.05, 0, 0.14, d / 2 - 0.03, { ...s.wood, r: 0.005 });
  panelled(k, w - 0.04, rail - 0.16, 0, 0.14, d / 2 - 0.003, s.wood);
  k.box(w + 0.03, 0.04, 0.13, 0, rail - 0.03, d / 2 - 0.05, { ...s.wood, r: 0.014 });
  for (const x of [-1, 1])
    k.box(0.05, rail - 0.14, d * 0.45, x * (w / 2 - 0.025), 0.14, d * 0.27, { ...s.wood, r: 0.005 });
  for (const row of [0, 1])
    for (let j = 0; j < 4; j++) {
      const x = (j - 1.5) * 0.78;
      const y = 0.14 + row * 0.19;
      const z = 0.18 - row * 0.72;
      const cover = { mat: 'leather' as const, color: '#4a2a24', puff: 0.12 };
      k.cyl(0.035, 0.035, 0.36, x, y, z - 0.02, DARK);
      k.cushion(0.5, 0.09, 0.46, x, y + 0.36, z, cover);
      k.cushion(0.48, 0.08, 0.46, x, y + 0.67, z - 0.23, { ...cover, rx: -Math.PI / 2 + 0.12 });
    }
};

const rail: Maker = (k, i, s) => {
  const { w, h } = i;
  k.box(w, 0.05, 0.1, 0, h - 0.05, 0, { ...s.wood, r: 0.016 });
  k.box(w, 0.1, 0.05, 0, 0, 0, { ...s.wood, r: 0.006 });
  const n = Math.round(w / 0.14);
  for (let j = 0; j <= n; j++)
    k.lathe(
      [
        [0.02, 0],
        [0.022, 0.06],
        [0.012, 0.12],
        [0.024, 0.3],
        [0.013, 0.52],
        [0.022, 0.6],
        [0.02, h - 0.15]
      ],
      (j / n - 0.5) * (w - 0.06),
      0.1,
      0,
      { ...s.wood, sides: 10 }
    );
};

const seal: Maker = (k, i, s) => {
  const r = i.w / 2;
  k.within(0, r, 0, 0, () => {
    k.cyl(r, r, 0.03, 0, 0, -0.015, { ...s.wood, rx: Math.PI / 2, sides: 56, r: 0.01 });
    k.add(torus(r * 0.93, 0.014), 0, 0, 0.018, BRASS);
    k.add(torus(r * 0.68, 0.007), 0, 0, 0.018, BRASS);
    for (let j = 0; j < 26; j++)
      k.ball(0.011, Math.cos((j / 26) * 6.2832) * r * 0.8, Math.sin((j / 26) * 6.2832) * r * 0.8, 0.018, {
        ...BRASS,
        sides: 8
      });
    // Scales: beam, post, two pans.
    const u = r * 0.5;
    k.bar([0, -u * 0.85, 0.02], [0, u * 0.8, 0.02], 0.009, BRASS);
    k.bar([-u, u * 0.55, 0.02], [u, u * 0.55, 0.02], 0.007, BRASS);
    k.box(u * 0.9, 0.018, 0.01, 0, -u * 0.95, 0.02, BRASS);
    for (const x of [-1, 1]) {
      for (const q of [-1, 1])
        k.bar([x * u, u * 0.55, 0.02], [x * u + q * u * 0.3, -u * 0.15, 0.02], 0.003, BRASS);
      k.lathe(
        [
          [0.001, 0],
          [u * 0.2, 0.01],
          [u * 0.36, u * 0.16]
        ],
        x * u,
        -u * 0.3,
        0.02,
        BRASS
      );
    }
  });
};

const torus = (r: number, t: number): THREE.BufferGeometry => new THREE.TorusGeometry(r, t, 10, 64);

const flag: Maker = (k, i, s) => {
  const { h } = i;
  k.cyl(0.05, 0.17, 0.05, 0, 0, 0, { ...BRASS, sides: 32 });
  k.bar([0, 0.03, 0], [0, h - 0.06, 0], 0.014, s.wood);
  k.lathe(
    [
      [0.012, 0],
      [0.026, 0.02],
      [0.02, 0.05],
      [0.001, 0.1]
    ],
    0,
    h - 0.08,
    0,
    BRASS
  );
  // Cloth hanging in folds around the pole. Plain colours: it is nobody's flag.
  const [a, b] = i.variant % 2 ? ['#23395c', '#e9e4d6'] : ['#6a2329', '#d9c58c'];
  const geometry = new THREE.CylinderGeometry(0.06, 0.15, 1.35, 40, 10, true);
  const p = geometry.getAttribute('position') as THREE.BufferAttribute;
  for (let j = 0; j < p.count; j++) {
    const angle = Math.atan2(p.getZ(j), p.getX(j));
    const down = 0.5 - p.getY(j) / 1.35;
    const r = (0.035 + down * 0.1) * (1 + 0.3 * Math.sin(angle * 6 + down * 1.5));
    p.setXYZ(
      j,
      Math.cos(angle) * r + down * 0.03,
      p.getY(j) - Math.max(0, Math.sin(angle * 2)) * down * 0.12,
      Math.sin(angle) * r
    );
  }
  geometry.computeVertexNormals();
  k.add(geometry, 0, h - 0.85, 0, { mat: 'fabric', color: a });
  k.cyl(0.03, 0.03, 0.05, 0, h - 0.2, 0, { mat: 'fabric', color: b });
  k.tube(
    [
      [0.04, h - 0.18, 0.02],
      [0.08, h - 0.5, 0.06],
      [0.07, h - 0.8, 0.07]
    ],
    0.006,
    BRASS
  );
  k.cyl(0.004, 0.02, 0.09, 0.07, h - 0.89, 0.07, BRASS);
};

const road: Maker = (k, i) => {
  const { w, d } = i;
  k.box(w, 0.012, d, 0, 0.006, 0, { mat: 'asphalt', color: '#5a5b5d' });
  for (let j = 0; j < 6; j++)
    k.box(0.45, 0.002, d * 0.72, -w / 2 + 1.0 + j * 0.85, 0.018, 0.1, {
      color: '#dcdad2',
      rough: 0.85,
      r: 0.0005
    });
};

const streetLamp: Maker = (k, i, s) => {
  const { h } = i;
  const look: Look = { color: '#2d3330', rough: 0.5, metal: 0.4 };
  k.lathe(
    [
      [0.12, 0],
      [0.12, 0.05],
      [0.09, 0.1],
      [0.075, 0.5],
      [0.055, 0.56],
      [0.045, 0.65]
    ],
    0,
    0,
    0,
    look
  );
  k.bar([0, 0.6, 0], [0, h - 0.45, 0], 0.045, { ...look, end: 0.034 });
  // A lantern: a cup below, lit glass between four bars, a roof with a knob.
  k.lathe(
    [
      [0.04, 0],
      [0.09, 0.03],
      [0.115, 0.06],
      [0.001, 0.061]
    ],
    0,
    h - 0.52,
    0,
    look
  );
  k.lathe(
    [
      [0.095, 0],
      [0.145, 0.27]
    ],
    0,
    h - 0.455,
    0,
    { mat: 'glow', color: '#ffdca6', rough: 2.2 }
  );
  for (let j = 0; j < 4; j++) {
    const [c, q] = [Math.cos(j * 1.571 + 0.4), Math.sin(j * 1.571 + 0.4)];
    k.bar([c * 0.1, h - 0.46, q * 0.1], [c * 0.152, h - 0.18, q * 0.152], 0.008, look);
  }
  k.lathe(
    [
      [0.17, 0],
      [0.18, 0.012],
      [0.1, 0.09],
      [0.035, 0.13],
      [0.03, 0.16],
      [0.001, 0.19]
    ],
    0,
    h - 0.19,
    0,
    look
  );
  s.lamp(0, h - 0.62, 0, 12, 7.5);
};

const parkBench: Maker = (k, i, s) => {
  const { w } = i;
  const iron: Look = { color: '#2a2d2c', rough: 0.55, metal: 0.4 };
  for (const x of [-1, 0, 1])
    k.within(x * (w / 2 - 0.1), 0, 0, 0, () => {
      k.tube(
        [
          [0, 0, 0.23],
          [0, 0.4, 0.2],
          [0, 0.42, 0.0],
          [0, 0.41, -0.18],
          [0, i.h, -0.29]
        ],
        0.017,
        iron
      );
      k.tube(
        [
          [0, 0, -0.26],
          [0, 0.4, -0.17]
        ],
        0.017,
        iron
      );
      if (x)
        k.tube(
          [
            [0, 0.4, 0.2],
            [0, 0.6, 0.23],
            [0, 0.63, 0.1],
            [0, 0.6, -0.23]
          ],
          0.014,
          iron
        );
    });
  for (let j = 0; j < 5; j++) k.box(w, 0.026, 0.075, 0, 0.42, 0.19 - j * 0.088, { ...s.wood, r: 0.008 });
  for (let j = 0; j < 4; j++)
    k.box(w, 0.075, 0.024, 0, 0.5 + j * 0.088, -0.195 - j * 0.024, { ...s.wood, r: 0.008, rx: -0.26 });
};

const bicycle: Maker = (k, i, s) => {
  const look: Look = {
    color: s.r.pick(['#2f5a4a', '#1f2a3a', '#8a2f2a', '#c9b06a']),
    rough: 0.3,
    metal: 0.2
  };
  const wheel = 0.34;
  const lean = 0.12;
  k.within(
    0,
    0,
    0,
    0,
    () => {
      for (const z of [-0.52, 0.52]) {
        k.within(0, wheel, z, Math.PI / 2, () => {
          k.add(torus(wheel - 0.018, 0.018), 0, 0, 0, { color: '#1c1c1d', rough: 0.8 });
          k.add(torus(wheel - 0.045, 0.008), 0, 0, 0, STEEL);
          for (let j = 0; j < 14; j++) {
            const a = (j / 14) * 6.2832;
            k.bar(
              [0, 0, j % 2 ? 0.02 : -0.02],
              [Math.cos(a) * (wheel - 0.045), Math.sin(a) * (wheel - 0.045), 0],
              0.0012,
              STEEL
            );
          }
          k.cyl(0.02, 0.02, 0.07, 0, 0, -0.035, { ...STEEL, rx: Math.PI / 2 });
        });
      }
      const crank: [number, number, number] = [0, 0.3, -0.08];
      const seat: [number, number, number] = [0, 0.78, -0.24];
      const head: [number, number, number] = [0, 0.8, 0.36];
      const neck: [number, number, number] = [0, 0.66, 0.4];
      k.bar(crank, seat, 0.015, look);
      k.bar(crank, neck, 0.017, look);
      k.bar([0, 0.74, -0.225], head, 0.014, look);
      k.bar(head, neck, 0.018, look);
      k.bar(neck, [0, wheel, 0.52], 0.012, look);
      k.bar(crank, [0, wheel, -0.52], 0.01, look);
      k.bar([0, 0.72, -0.22], [0, wheel, -0.52], 0.008, look);
      k.bar(seat, [0, 0.9, -0.28], 0.012, STEEL);
      k.cushion(0.14, 0.06, 0.26, 0, 0.89, -0.29, { mat: 'leather', color: '#4a3526' });
      k.bar(head, [0, 0.96, 0.33], 0.012, STEEL);
      k.tube(
        [
          [-0.29, 0.98, 0.16],
          [-0.24, 1.0, 0.3],
          [0, 0.97, 0.34],
          [0.24, 1.0, 0.3],
          [0.29, 0.98, 0.16]
        ],
        0.011,
        STEEL
      );
      for (const x of [-1, 1])
        k.bar([x * 0.29, 0.98, 0.16], [x * 0.265, 0.992, 0.25], 0.016, { mat: 'leather', color: '#4a3526' });
      k.cyl(0.09, 0.09, 0.008, 0.03, 0.3, -0.08, { ...STEEL, rz: Math.PI / 2 });
      k.box(0.3, 0.2, 0.24, 0, 0.82, 0.55, { mat: 'fabric', color: '#a88a58', r: 0.02 });
    },
    0,
    lean
  );
};

const streetBin: Maker = (k, i) => {
  k.cyl(0.19, 0.17, i.h - 0.1, 0, 0.03, 0, { color: '#3b4240', rough: 0.55, metal: 0.4, sides: 28 });
  for (let j = 0; j < 18; j++)
    k.bar(
      [Math.cos(j * 0.349) * 0.195, 0.08, Math.sin(j * 0.349) * 0.195],
      [Math.cos(j * 0.349) * 0.2, i.h - 0.16, Math.sin(j * 0.349) * 0.2],
      0.007,
      { color: '#2a2f2d', rough: 0.55, metal: 0.4 }
    );
  k.lathe(
    [
      [0.205, 0],
      [0.205, 0.03],
      [0.12, 0.07],
      [0.001, 0.08]
    ],
    0,
    i.h - 0.09,
    0,
    { color: '#2a2f2d', rough: 0.5, metal: 0.4 }
  );
};

const hydrant: Maker = (k) => {
  const look: Look = { color: '#a8322a', rough: 0.5 };
  k.lathe(
    [
      [0.12, 0],
      [0.12, 0.04],
      [0.085, 0.06],
      [0.08, 0.45],
      [0.1, 0.47],
      [0.1, 0.51],
      [0.08, 0.56],
      [0.03, 0.62],
      [0.03, 0.68],
      [0.001, 0.69]
    ],
    0,
    0,
    0,
    look
  );
  for (const x of [-1, 1]) k.cyl(0.045, 0.045, 0.07, x * 0.095, 0.36, 0, { ...look, rz: Math.PI / 2 });
  k.cyl(0.055, 0.055, 0.08, 0, 0.33, 0.1, { ...look, rx: Math.PI / 2 });
};

const postBox: Maker = (k, i) => {
  const { w, d, h } = i;
  const look: Look = { color: '#2a4a70', rough: 0.42 };
  k.box(w, h - 0.3, d, 0, 0.14, 0, { ...look, r: 0.015 });
  k.cyl(w / 2, w / 2, d, 0, h - 0.17, -d / 2, { ...look, rx: Math.PI / 2, sides: 36 });
  for (const x of [-1, 1])
    for (const z of [-1, 1]) k.box(0.05, 0.15, 0.05, x * (w / 2 - 0.04), 0, z * (d / 2 - 0.04), look);
  k.box(w * 0.72, 0.03, 0.01, 0, h - 0.24, d / 2 + 0.004, BLACK);
  k.box(w * 0.5, 0.2, 0.003, 0, h * 0.42, d / 2 + 0.001, { color: '#e9e6de', rough: 0.6 });
};

const awning: Maker = (k, i) => {
  const { w, d, h } = i;
  const n = Math.round(w / 0.2);
  const slope = Math.atan2(h * 0.62, d);
  const long = Math.hypot(h * 0.62, d);
  for (let j = 0; j < n; j++) {
    const x = ((j + 0.5) / n - 0.5) * w;
    const color = j % 2 ? '#f0ebdf' : i.tint;
    k.box(w / n + 0.001, 0.006, long, x, h * 0.6, 0, { mat: 'fabric', color, rx: slope, r: 0.001 });
    k.box(w / n + 0.001, 0.16, 0.005, x, h * 0.31 - 0.13, d / 2 - 0.004, { mat: 'fabric', color, r: 0.001 });
  }
  for (const x of [-1, 1])
    k.bar([x * (w / 2 - 0.05), 0.0, -d / 2], [x * (w / 2 - 0.05), h * 0.3, d / 2 - 0.02], 0.01, STEEL);
};

export const CIVIC: Record<string, Maker> = {
  judgeBench,
  witnessStand,
  juryBox,
  rail,
  seal,
  flag,
  road,
  streetLamp,
  parkBench,
  bicycle,
  streetBin,
  hydrant,
  postBox,
  awning
};
