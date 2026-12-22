import { leaf } from './small';
import type { Kit } from '../kit';
import type { Maker, Workshop } from './make';

const GREENS = ['#4a6b3f', '#557a47', '#3b5f43', '#6a8449', '#41663a'];

function pot(k: Kit, s: Workshop, r: number, h: number): void {
  const kind = s.r.int(0, 3);
  const color = s.r.pick(['#e9e5dc', '#b77a58', '#3b4246', '#c9bda6', '#8a8f86', s.style.accent]);
  if (kind === 0) {
    k.cyl(r, r, h, 0, 0, 0, { color, rough: 0.6, sides: 36, r: 0.008 });
    k.cyl(r * 0.9, r * 0.9, 0.004, 0, h, 0, { color: '#3a2c22', rough: 1, sides: 28 });
  } else if (kind === 1) {
    // Woven basket.
    for (let j = 0; j < 9; j++)
      k.cyl(
        r * (0.93 + 0.07 * Math.sin(j * 0.35 + 0.4)),
        r * (0.93 + 0.07 * Math.sin(j * 0.35 + 0.1)),
        h / 9 + 0.002,
        0,
        (j * h) / 9,
        0,
        { mat: 'fabric', color: j % 2 ? '#b99a68' : '#a88a58', sides: 26, r: 0.008 }
      );
    k.cyl(r * 0.88, r * 0.88, 0.004, 0, h - 0.02, 0, { color: '#3a2c22', rough: 1, sides: 28 });
  } else {
    k.lathe(
      [
        [r * 0.68, 0],
        [r * 0.72, 0.01],
        [r, h],
        [r * 0.93, h],
        [r * 0.9, h - 0.03],
        [0.001, h - 0.03]
      ],
      0,
      0,
      0,
      { color, rough: 0.7, sides: 36 }
    );
    if (kind === 3) k.cyl(r * 0.9, r * 0.8, 0.02, 0, 0, 0, { color, rough: 0.7, sides: 32 });
  }
}

const plant: Maker = (k, i, s) => {
  const { r } = s;
  const { h } = i;
  const wide = i.w / 2;
  const potR = Math.min(0.19, wide * 0.68);
  const potH = Math.min(0.36, h * 0.24);
  pot(k, s, potR, potH);
  const green = r.pick(GREENS);
  const kind = i.variant % 5;
  if (kind === 0) {
    // Fiddle-leaf: a stem with big leaves in a spiral.
    const stems = r.int(1, 3);
    for (let q = 0; q < stems; q++) {
      const a = q * 2.3 + 0.5;
      const lean = stems > 1 ? 0.09 : 0.02;
      const top = h * (1 - q * 0.16);
      k.tube(
        [
          [Math.cos(a) * 0.02, potH, Math.sin(a) * 0.02],
          [Math.cos(a) * lean, (potH + top) / 2, Math.sin(a) * lean],
          [Math.cos(a) * lean * 1.7, top - 0.1, Math.sin(a) * lean * 1.7]
        ],
        0.011,
        { mat: 'bark', color: '#7a624a' }
      );
      const n = Math.round((top - potH) * 15);
      for (let j = 0; j < n; j++) {
        const t = 0.28 + (0.72 * j) / n;
        const y = potH + (top - 0.1 - potH) * t;
        leaf(
          k,
          Math.cos(a) * lean * t * 1.7,
          y,
          Math.sin(a) * lean * t * 1.7,
          r.float(0.19, 0.27) * (1.15 - t * 0.3),
          r.float(0.065, 0.085),
          j * 2.4 + q,
          r.float(0.35, 0.9) + t * 0.25,
          green,
          0.8
        );
      }
    }
  } else if (kind === 1) {
    // Monstera-like: long stalks, broad leaves.
    const n = 13;
    for (let j = 0; j < n; j++) {
      const a = j * 2.4;
      const out = wide * r.float(0.45, 0.95);
      const top = potH + (h - potH) * r.float(0.45, 0.95);
      k.tube(
        [
          [0, potH - 0.02, 0],
          [Math.cos(a) * out * 0.3, potH + (top - potH) * 0.65, Math.sin(a) * out * 0.3],
          [Math.cos(a) * out * 0.72, top, Math.sin(a) * out * 0.72]
        ],
        0.0055,
        { color: '#6d8a50', rough: 0.6, steps: 9 }
      );
      leaf(
        k,
        Math.cos(a) * out * 0.7,
        top,
        Math.sin(a) * out * 0.7,
        r.float(0.24, 0.34),
        r.float(0.11, 0.15),
        Math.PI / 2 - a,
        r.float(-0.1, 0.35),
        green,
        0.9
      );
    }
  } else if (kind === 2) {
    // Snake plant: upright blades.
    const n = 20;
    for (let j = 0; j < n; j++) {
      const a = j * 2.4;
      const out = potR * 0.72 * Math.sqrt(j / n);
      leaf(
        k,
        Math.cos(a) * out,
        potH - 0.03,
        Math.sin(a) * out,
        Math.min(0.95, h - potH) * r.float(0.6, 1),
        0.032,
        r.float(0, 6.28),
        Math.PI / 2 - r.float(0.02, 0.16),
        j % 3 ? '#4f6d4a' : '#7d9359',
        0.12
      );
    }
  } else if (kind === 3) {
    // Olive or ficus: a small tree with a loose crown.
    const trunk = potH + (h - potH) * 0.5;
    k.tube(
      [
        [0, potH, 0],
        [0.03, (potH + trunk) / 2, 0.01],
        [0, trunk, 0]
      ],
      0.014,
      { mat: 'bark', color: '#8a7660' }
    );
    for (let b = 0; b < 9; b++) {
      const a = b * 2.4;
      const tip: [number, number, number] = [
        Math.cos(a) * wide * 0.7,
        trunk + (h - trunk) * r.float(0.25, 0.85),
        Math.sin(a) * wide * 0.7
      ];
      k.tube([[0, trunk - 0.05, 0], [tip[0] * 0.4, (trunk + tip[1]) / 2 + 0.03, tip[2] * 0.4], tip], 0.005, {
        mat: 'bark',
        color: '#8a7660',
        steps: 6
      });
      for (let j = 0; j < 20; j++) {
        const t = r.float(0.3, 1.12);
        leaf(
          k,
          tip[0] * t + r.float(-0.05, 0.05),
          trunk + (tip[1] - trunk) * t + r.float(-0.04, 0.08),
          tip[2] * t + r.float(-0.05, 0.05),
          r.float(0.055, 0.085),
          0.014,
          r.float(0, 6.28),
          r.float(-0.4, 1.2),
          r.chance(0.3) ? '#8c9b78' : '#66794f',
          0.3
        );
      }
    }
  } else {
    // Palm: arching fronds of narrow leaflets.
    const n = 11;
    for (let j = 0; j < n; j++) {
      const a = j * 2.4;
      const out = wide * r.float(0.75, 1.0);
      const top = potH + (h - potH) * r.float(0.62, 1);
      const at = (t: number): [number, number, number] => [
        Math.cos(a) * out * t * t,
        potH + (top - potH) * Math.sin(t * 1.85) * 1.02,
        Math.sin(a) * out * t * t
      ];
      k.tube([at(0), at(0.35), at(0.7), at(1)], 0.0045, { color: '#7d9152', rough: 0.6, steps: 10 });
      for (let q = 0; q < 13; q++) {
        const t = 0.38 + (q / 13) * 0.62;
        const p = at(t);
        for (const side of [-1, 1])
          leaf(
            k,
            ...p,
            0.17 * (1.1 - Math.abs(t - 0.62) * 0.9),
            0.011,
            Math.PI / 2 - a + side * (1.15 - t * 0.5),
            0.25,
            green,
            0.7
          );
      }
    }
  }
};

const planter: Maker = (k, i, s) => {
  const { w, d, h } = i;
  const box = h * 0.42;
  k.box(w, box, d, 0, 0, 0, {
    ...(i.variant % 2 ? s.wood : { mat: 'concrete' as const, color: '#b5b1a8' }),
    r: 0.01
  });
  k.box(w - 0.06, 0.01, d - 0.06, 0, box - 0.004, 0, { color: '#3a2c22', rough: 1 });
  const n = Math.round(w * 75);
  for (let j = 0; j < n; j++)
    leaf(
      k,
      s.r.float(-w / 2 + 0.08, w / 2 - 0.08),
      box,
      s.r.float(-d / 2 + 0.08, d / 2 - 0.08),
      (h - box) * s.r.float(0.5, 1),
      0.016 + (j % 4 === 0 ? 0.022 : 0),
      s.r.float(0, 6.28),
      s.r.float(0.8, 1.45),
      s.r.pick(GREENS),
      0.7
    );
};

const tree: Maker = (k, i, s) => {
  const { h } = i;
  const { r } = s;
  k.box(1.0, 0.012, 1.0, 0, 0, 0, { color: '#4a4038', rough: 1 });
  for (let j = 0; j < 7; j++)
    k.box(1.0, 0.014, 0.03, 0, 0.002, (j - 3) * 0.15, { color: '#3a3c3e', rough: 0.6, metal: 0.4 });
  const fork = h * 0.45;
  k.tube(
    [
      [0, 0, 0],
      [0.03, fork * 0.5, 0.02],
      [0.0, fork, 0]
    ],
    0.075,
    { mat: 'bark', color: '#7d6a55' }
  );
  const green = r.pick(['#5d7a3e', '#6b8445', '#4f7042', '#7a8a46']);
  const crown = h - fork;
  for (let b = 0; b < 12; b++) {
    const a = b * 2.4;
    const up = r.float(0.25, 0.95);
    const out = crown * 0.52 * Math.sin(Math.min(1, up * 0.9 + 0.12) * Math.PI);
    const tip: [number, number, number] = [Math.cos(a) * out, fork + crown * up, Math.sin(a) * out];
    k.tube([[0, fork - 0.1, 0], [tip[0] * 0.4, fork + (tip[1] - fork) * 0.55, tip[2] * 0.4], tip], 0.022, {
      mat: 'bark',
      color: '#7d6a55',
      steps: 7
    });
    for (let j = 0; j < 150; j++) {
      const [u, w, q] = [r.gauss(0, 0.24), r.gauss(0, 0.2), r.gauss(0, 0.24)];
      leaf(
        k,
        tip[0] * 0.92 + u,
        tip[1] + w,
        tip[2] * 0.92 + q,
        r.float(0.08, 0.13),
        0.032,
        r.float(0, 6.28),
        r.float(-0.7, 0.7),
        r.chance(0.25) ? '#87994f' : green,
        0.4
      );
    }
  }
};

export const GREEN: Record<string, Maker> = { plant, planter, tree };
