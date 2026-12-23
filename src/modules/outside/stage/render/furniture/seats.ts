import { BLACK, CHROME, DARK, legs, STEEL } from './make';
import type { Kit, Look } from '../kit';
import type { Maker, Workshop } from './make';

const upholstery = (i: { variant: number }, s: Workshop): Look => {
  const pick = i.variant % 10;
  if (pick < 5) return s.cloth;
  if (pick < 8) return { mat: 'leather', color: ['#6b4630', '#2c2826', '#8a6a4c'][i.variant % 3] };
  return s.cloth2;
};

/** A slightly bent board between two posts. */
function bentBoard(
  k: Kit,
  w: number,
  h: number,
  thick: number,
  y: number,
  z: number,
  bend: number,
  look: Look
): void {
  const n = 6;
  for (let j = 0; j < n; j++) {
    const t = (j + 0.5) / n - 0.5;
    const turn = -t * bend * 2;
    k.box(w / n + 0.004, h, thick, t * w, y, z - (0.25 - t * t) * bend * w * 0.5, {
      ...look,
      ry: turn,
      r: 0.005
    });
  }
}

const chair: Maker = (k, i, s) => {
  const { w, d, h } = i;
  const wood = s.wood;
  const [sw, sd] = [w - 0.06, d - 0.07];
  const padded = i.variant % 3 === 0;
  k.box(sw, 0.032, sd, 0, 0.425, 0.01, { ...wood, r: 0.012 });
  if (padded) k.cushion(sw - 0.02, 0.055, sd - 0.03, 0, 0.45, 0.015, s.cloth);
  for (const x of [-1, 1]) {
    k.bar([x * (sw / 2 - 0.015), 0, sd / 2 - 0.02], [x * (sw / 2 - 0.035), 0.43, sd / 2 - 0.03], 0.013, {
      ...wood,
      end: 0.018
    });
    k.tube(
      [
        [x * (sw / 2 - 0.005), 0, -sd / 2 - 0.015],
        [x * (sw / 2 - 0.025), 0.44, -sd / 2 + 0.025],
        [x * (sw / 2 - 0.02), h - 0.03, -sd / 2 - 0.04]
      ],
      0.0165,
      wood
    );
    k.bar(
      [x * (sw / 2 - 0.028), 0.2, sd / 2 - 0.03],
      [x * (sw / 2 - 0.015), 0.2, -sd / 2 + 0.005],
      0.009,
      wood
    );
  }
  k.bar([-sw / 2 + 0.03, 0.26, 0.0], [sw / 2 - 0.03, 0.26, 0.0], 0.008, wood);
  const back = -sd / 2 - 0.022;
  if (i.variant % 2) {
    bentBoard(k, sw - 0.02, 0.09, 0.018, h - 0.13, back, 0.12, wood);
    bentBoard(k, sw - 0.04, 0.05, 0.016, h - 0.26, back + 0.008, 0.12, wood);
  } else {
    bentBoard(k, sw - 0.01, 0.065, 0.02, h - 0.075, back - 0.006, 0.1, wood);
    for (let j = -2; j <= 2; j++)
      k.bar([j * 0.062, 0.45, -sd / 2 + 0.03], [j * 0.066, h - 0.05, back - 0.02], 0.007, wood);
  }
};

/** The café chair of bent beech with its two hoops. */
const bentwood: Maker = (k, i, s) => {
  const { h } = i;
  const wood = { ...s.wood, color: i.variant % 3 === 0 ? '#2a211c' : s.wood.color };
  k.cyl(0.2, 0.205, 0.028, 0, 0.43, 0, { ...wood, r: 0.01 });
  k.cyl(0.165, 0.165, 0.01, 0, 0.453, 0, { mat: 'fabric', color: '#cdb58a' });
  for (const [x, z] of [
    [-1, 1],
    [1, 1]
  ] as const)
    k.tube(
      [
        [x * 0.2, 0, z * 0.2],
        [x * 0.155, 0.25, z * 0.155],
        [x * 0.14, 0.43, z * 0.14]
      ],
      0.013,
      wood
    );
  k.tube(circle(0.15, 0.24), 0.008, wood);
  const hoop = (wide: number, high: number, r: number): Kit =>
    k.tube(
      [
        [-wide, 0.44, -0.13],
        [-wide * 1.05, high * 0.75 + 0.1, -0.185],
        [-wide * 0.72, high - 0.045, -0.225],
        [0, high, -0.235],
        [wide * 0.72, high - 0.045, -0.225],
        [wide * 1.05, high * 0.75 + 0.1, -0.185],
        [wide, 0.44, -0.13]
      ],
      r,
      { ...wood, steps: 36 }
    );
  hoop(0.17, h, 0.0135);
  hoop(0.095, h - 0.12, 0.009);
  for (const x of [-1, 1])
    k.tube(
      [
        [x * 0.2, 0, -0.24],
        [x * 0.175, 0.25, -0.17],
        [x * 0.17, 0.44, -0.13]
      ],
      0.0135,
      wood
    );
};

const circle = (radius: number, y: number, z = 0, n = 16): [number, number, number][] =>
  Array.from({ length: n + 1 }, (_, j) => [
    Math.cos((j / n) * Math.PI * 2) * radius,
    y,
    Math.sin((j / n) * Math.PI * 2) * radius + z
  ]);

/** A moulded shell: seat and back in one piece. */
function shell(k: Kit, wide: number, low: number, high: number, look: Look, arms = 0): void {
  const n = 9;
  for (let j = 0; j < n; j++) {
    const t = (j + 0.5) / n - 0.5;
    const x = t * wide;
    const curl = Math.abs(t) * 2;
    const lift = curl ** 3 * (0.035 + arms);
    k.tube(
      [
        [x, low + 0.012 + lift * 0.6, 0.215 - curl * 0.02],
        [x, low + lift, 0.17],
        [x, low - 0.012 + lift, -0.02],
        [x * 0.98, low + 0.015 + lift, -0.15],
        [x * 0.95, low + 0.1, -0.215 + curl * curl * 0.035],
        [x * 0.92, (low + high) / 2 + 0.05, -0.245 + curl * curl * 0.06],
        [x * 0.8, high - curl * curl * 0.07, -0.27 + curl * curl * 0.06]
      ],
      wide / n / 1.75,
      { ...look, steps: 22 }
    );
  }
}

const shellChair: Maker = (k, i, s) => {
  const color = [s.style.fabric, '#e9e6df', '#2e3032', s.style.accent][i.variant % 4];
  shell(k, 0.42, 0.44, i.h, { color, rough: 0.42 });
  const wood = i.variant % 2 === 0;
  const look = wood ? s.wood : BLACK;
  for (const x of [-1, 1])
    for (const z of [-1, 1])
      k.bar([x * 0.215, 0, z * 0.2], [x * 0.09, 0.42, z * 0.08], wood ? 0.012 : 0.007, {
        ...look,
        end: wood ? 0.017 : 0.007
      });
  for (const x of [-1, 1]) k.bar([x * 0.09, 0.415, -0.1], [x * 0.09, 0.415, 0.1], 0.009, BLACK);
};

const metalChair: Maker = (k, i, s) => {
  const look: Look = {
    color: [s.style.accent, '#2f3133', '#d8d4ca'][i.variant % 3],
    rough: 0.4,
    metal: 0.25
  };
  k.box(0.38, 0.018, 0.38, 0, 0.44, 0, { ...look, r: 0.008 });
  for (const x of [-1, 1]) {
    k.tube(
      [
        [x * 0.2, 0, 0.2],
        [x * 0.165, 0.43, 0.165]
      ],
      0.012,
      look
    );
    k.tube(
      [
        [x * 0.21, 0, -0.22],
        [x * 0.17, 0.43, -0.17],
        [x * 0.17, i.h - 0.08, -0.2],
        [x * 0.13, i.h - 0.012, -0.21]
      ],
      0.012,
      look
    );
    k.bar([x * 0.18, 0.2, 0.18], [x * 0.19, 0.2, -0.19], 0.006, look);
  }
  k.bar([-0.135, i.h - 0.012, -0.21], [0.135, i.h - 0.012, -0.21], 0.012, look);
  k.box(0.13, 0.36, 0.008, 0, 0.45, -0.195, { ...look, rx: 0.06 });
};

const dinerChair: Maker = (k, i, s) => {
  const cover = upholstery(i, s);
  const { w, h } = i;
  const sw = Math.min(0.46, w - 0.04);
  k.cushion(sw, 0.1, 0.46, 0, 0.39, 0.015, { ...cover, puff: 0.14 });
  k.box(sw - 0.02, 0.05, 0.43, 0, 0.355, 0.01, { ...cover, r: 0.012 });
  k.cushion(sw, 0.075, h - 0.46, 0, 0.62 + (h - 0.84) / 2, -0.225, {
    ...cover,
    rx: -Math.PI / 2 + 0.13,
    puff: 0.12
  });
  legs(k, sw - 0.07, 0.38, 0.36, 0.019, s.wood, 0.018);
};

const armChairWood: Maker = (k, i, s) => {
  dinerChair(k, i, s);
  for (const x of [-1, 1]) {
    k.box(0.05, 0.026, 0.4, x * 0.255, 0.64, 0.0, { ...s.wood, r: 0.01 });
    k.bar([x * 0.25, 0.3, 0.16], [x * 0.255, 0.65, 0.17], 0.015, s.wood);
  }
};

const meetingChair: Maker = (k, i, s) => {
  const cover = i.variant % 2 ? s.cloth : ({ mat: 'leather', color: '#2b2a2a' } as Look);
  shell(k, 0.46, 0.45, i.h, { ...cover }, 0.02);
  if (i.variant % 4 < 2) {
    k.cyl(0.024, 0.024, 0.34, 0, 0.08, 0, CHROME);
    for (let j = 0; j < 4; j++) {
      const a = (j * Math.PI) / 2 + Math.PI / 4;
      k.bar([0, 0.09, 0], [Math.cos(a) * 0.27, 0.025, Math.sin(a) * 0.27], 0.014, { ...CHROME, end: 0.011 });
      k.cyl(0.018, 0.018, 0.02, Math.cos(a) * 0.27, 0, Math.sin(a) * 0.27, BLACK);
    }
  } else
    for (const x of [-1, 1])
      k.tube(
        [
          [x * 0.2, 0.42, -0.17],
          [x * 0.245, 0.4, -0.2],
          [x * 0.25, 0.012, -0.22],
          [x * 0.25, 0.012, 0.22],
          [x * 0.245, 0.62, 0.17],
          [x * 0.24, 0.66, 0.1],
          [x * 0.24, 0.66, -0.16]
        ],
        0.011,
        { ...CHROME, smooth: false, steps: 40 }
      );
};

const officeChair: Maker = (k, i, s) => {
  const boss = i.variant === 90;
  const cover: Look = boss
    ? { mat: 'leather', color: ['#2a2725', '#5b3b29', '#3a3f45'][Math.round(i.x * 10 + 30) % 3] }
    : i.variant % 3
      ? { mat: 'fabric', color: '#303338' }
      : s.cloth;
  const frame: Look = i.variant % 2 ? BLACK : { color: '#d9d8d4', rough: 0.4 };
  for (let j = 0; j < 5; j++) {
    const a = (j / 5) * Math.PI * 2 + 0.3;
    const [x, z] = [Math.cos(a) * 0.29, Math.sin(a) * 0.29];
    k.bar([0, 0.105, 0], [x, 0.07, z], 0.021, { ...(boss ? CHROME : frame), end: 0.013 });
    k.cyl(0.027, 0.027, 0.018, x, 0.018, z, { ...BLACK, rz: Math.PI / 2, ry: a });
    k.cyl(0.027, 0.027, 0.018, x - 0.012, 0.018, z + 0.016, { ...BLACK, rz: Math.PI / 2, ry: a });
  }
  k.cyl(0.022, 0.03, 0.3, 0, 0.09, 0, BLACK);
  k.box(0.2, 0.045, 0.24, 0, 0.36, 0, { ...BLACK, r: 0.012 });
  k.cushion(0.5, 0.095, 0.48, 0, 0.395, 0.01, { ...cover, puff: 0.12 });
  const tall = i.h - 0.54;
  k.within(
    0,
    0.55,
    -0.235,
    0,
    () => {
      if (boss)
        for (let j = 0; j < 4; j++)
          k.cushion(0.5, 0.09, tall / 4 + 0.02, 0, (tall * (j + 0.5)) / 4 - 0.045, 0, {
            ...cover,
            puff: 0.2,
            rx: -Math.PI / 2
          });
      else {
        k.cushion(0.46, 0.05, tall, 0, tall / 2 - 0.025, 0, { ...cover, puff: 0.1, rx: -Math.PI / 2 });
        for (const x of [-1, 1]) k.bar([x * 0.225, 0.02, 0], [x * 0.21, tall - 0.02, -0.005], 0.012, frame);
      }
    },
    -0.12
  );
  k.tube(
    [
      [0, 0.37, -0.1],
      [0, 0.37, -0.25],
      [0, 0.46, -0.285],
      [0, 0.72, -0.3]
    ],
    0.02,
    frame
  );
  for (const x of [-1, 1]) {
    k.tube(
      [
        [x * 0.2, 0.38, 0],
        [x * 0.285, 0.39, 0],
        [x * 0.285, 0.62, 0.01]
      ],
      0.014,
      frame
    );
    k.box(0.07, 0.026, 0.25, x * 0.285, 0.62, 0.03, { ...BLACK, r: 0.012 });
  }
};

const stackChair: Maker = (k, i, s) => {
  const cover: Look = i.variant ? { mat: 'fabric', color: s.style.fabric } : s.cloth;
  for (const x of [-1, 1]) {
    k.tube(
      [
        [x * 0.21, 0.008, 0.22],
        [x * 0.205, 0.44, 0.19],
        [x * 0.205, 0.44, -0.2],
        [x * 0.2, i.h, -0.27]
      ],
      0.0095,
      { ...STEEL, smooth: false, steps: 24 }
    );
    k.tube(
      [
        [x * 0.205, 0.44, -0.12],
        [x * 0.21, 0.008, -0.25]
      ],
      0.0095,
      STEEL
    );
  }
  k.cushion(0.44, 0.05, 0.43, 0, 0.43, 0.01, { ...cover, puff: 0.1 });
  k.cushion(0.42, 0.035, 0.3, 0, 0.64, -0.245, { ...cover, puff: 0.1, rx: -Math.PI / 2 + 0.14 });
};

const stool: Maker = (k, i, s) => {
  const { h } = i;
  const metal: Look = { ...s.metal, rough: 0.4 };
  if (i.variant % 2) {
    k.cyl(0.165, 0.16, 0.035, 0, h - 0.035, 0, { ...s.wood, r: 0.012 });
    legs(k, 0.2, 0.2, h - 0.03, 0.012, metal, 0.075);
    k.tube(circle(0.185, 0.25), 0.008, metal);
  } else {
    k.cyl(0.17, 0.165, 0.07, 0, h - 0.07, 0, { ...upholstery(i, s), r: 0.025 });
    k.cyl(0.022, 0.022, h - 0.08, 0, 0.01, 0, metal);
    k.cyl(0.19, 0.2, 0.014, 0, 0, 0, metal);
    k.tube(circle(0.15, 0.24), 0.008, metal);
  }
};

const sofa: Maker = (k, i, s) => {
  const { w, d } = i;
  const cover = upholstery(i, s);
  const slim = i.variant % 2 === 0;
  const arm = slim ? 0.11 : 0.19;
  const inner = w - 2 * arm;
  const armH = slim ? 0.58 : 0.6;
  k.box(w - 0.03, 0.16, d - 0.05, 0, 0.13, 0, { ...cover, r: 0.03 });
  for (const x of [-1, 1])
    k.cushion(arm, armH - 0.13, d - 0.02, x * (w / 2 - arm / 2), 0.13, 0, { ...cover, puff: 0.06 });
  k.cushion(w - 0.04, i.h - 0.16, 0.19, 0, 0.14, -d / 2 + 0.1, { ...cover, puff: 0.08 });
  const n = w > 1.7 ? 2 : 1;
  for (let j = 0; j < n; j++) {
    const x = ((j + 0.5) / n - 0.5) * inner;
    k.cushion(inner / n - 0.008, 0.16, d - 0.26, x, 0.275, 0.09, { ...cover, puff: 0.16 });
    k.cushion(inner / n - 0.015, 0.15, 0.4, x, 0.54, -d / 2 + 0.255, {
      ...cover,
      puff: 0.2,
      rx: -Math.PI / 2 + 0.2
    });
  }
  const accents = [s.style.accent, s.style.fabric2, '#e4dccb'];
  for (const [j, x] of [-1, 1].entries())
    if ((i.variant >> j) % 3 !== 0)
      k.cushion(0.4, 0.12, 0.4, x * (inner / 2 - 0.2), 0.56, -d / 2 + 0.36, {
        mat: 'fabric',
        color: accents[(i.variant + j) % 3],
        puff: 0.42,
        rx: -Math.PI / 2 + 0.36,
        rz: x * 0.12
      });
  if (i.variant % 5 === 1) {
    // A throw over the arm.
    k.box(arm + 0.04, 0.012, 0.42, w / 2 - arm / 2, armH - 0.004, 0.1, {
      mat: 'fabric',
      color: '#d6c9b0',
      r: 0.005
    });
    k.box(0.012, 0.3, 0.42, w / 2 + 0.008, armH - 0.3, 0.1, { mat: 'fabric', color: '#d6c9b0', r: 0.005 });
  }
  legs(k, w - 0.16, d - 0.18, 0.14, 0.018, i.variant % 3 ? s.wood : s.metal, 0.01);
};

const armchair: Maker = (k, i, s) => {
  const { w, d, h } = i;
  const cover = i.variant % 2 ? s.cloth2 : upholstery(i, s);
  if (i.variant % 3 === 0) {
    // A tub: one round shell around the seat.
    const n = 15;
    for (let j = 0; j < n; j++) {
      const a = Math.PI * (0.98 + (j / (n - 1)) * 1.04);
      const [x, z] = [Math.cos(a) * (w / 2 - 0.07), Math.sin(a) * (d / 2 - 0.08) + 0.02];
      const top = 0.58 + 0.2 * Math.max(0, -Math.sin(a)) ** 1.5 * ((h - 0.58) / 0.2);
      k.cushion(0.17, top - 0.12, 0.12, x, 0.12, z, { ...cover, puff: 0.05, ry: Math.PI / 2 - a });
    }
    k.cushion(w - 0.16, 0.18, d - 0.14, 0, 0.255, 0.05, { ...cover, puff: 0.14 });
    k.cyl(w / 2 - 0.12, w / 2 - 0.14, 0.14, 0, 0.12, 0.03, cover);
    legs(k, w - 0.28, d - 0.28, 0.13, 0.016, s.wood, 0.02);
    return;
  }
  k.box(w - 0.06, 0.14, d - 0.08, 0, 0.17, 0, { ...cover, r: 0.03 });
  for (const x of [-1, 1])
    k.cushion(0.12, 0.42, d - 0.06, x * (w / 2 - 0.07), 0.17, 0.0, { ...cover, puff: 0.08 });
  k.cushion(w - 0.24, 0.15, d - 0.22, 0, 0.29, 0.07, { ...cover, puff: 0.18 });
  k.cushion(w - 0.1, 0.15, h - 0.22, 0, 0.42, -d / 2 + 0.13, {
    ...cover,
    puff: 0.14,
    rx: -Math.PI / 2 + 0.14
  });
  legs(k, w - 0.16, d - 0.18, 0.18, 0.017, s.wood, 0.02);
};

const bench: Maker = (k, i, s) => {
  k.box(i.w, 0.045, i.d, 0, i.h - 0.045, 0, { ...s.wood, r: 0.008 });
  for (const x of [-1, 1]) {
    k.box(0.04, i.h - 0.045, i.d - 0.06, x * (i.w / 2 - 0.12), 0, 0, { ...s.wood, r: 0.006 });
  }
  k.cushion(i.w - 0.06, 0.055, i.d - 0.05, 0, i.h - 0.005, 0, { ...s.cloth, puff: 0.08 });
};

/** A long church-like bench for the public. */
const pew: Maker = (k, i, s) => {
  const { w, d, h } = i;
  k.box(w, 0.045, 0.42, 0, 0.41, 0.03, { ...s.wood, r: 0.01 });
  k.box(w, h - 0.48, 0.03, 0, 0.48, -d / 2 + 0.09, { ...s.wood, r: 0.006, rx: -0.12 });
  k.box(w, 0.05, 0.07, 0, h - 0.04, -d / 2 + 0.055, { ...s.wood, r: 0.014 });
  for (const x of [-1, 0, 1]) {
    k.plate(
      [
        [-0.25, 0],
        [0.24, 0],
        [0.24, 0.42],
        [0.2, 0.6],
        [-0.06, 0.62],
        [-0.16, h],
        [-0.27, h]
      ].map(([a, b]) => [a, b] as const),
      0.045,
      x * (w / 2 - 0.024) + 0.022,
      0,
      0,
      { ...s.wood, ry: -Math.PI / 2 }
    );
  }
};

const beamSeats: Maker = (k, i, s) => {
  const { w } = i;
  const n = Math.max(2, Math.round(w / 0.6));
  const pitch = w / n;
  const cover: Look =
    i.variant % 3 === 0
      ? { mat: 'leather', color: '#2b2d30' }
      : i.variant % 3 === 1
        ? { color: s.style.accent, rough: 0.45 }
        : { color: '#8b8e90', rough: 0.35, metal: 0.8 };
  k.box(w - 0.3, 0.06, 0.07, 0, 0.33, -0.03, { ...DARK, r: 0.008 });
  for (const x of [-1, 1]) {
    k.bar([x * (w / 2 - 0.45), 0.34, -0.03], [x * (w / 2 - 0.45), 0.03, -0.03], 0.028, STEEL);
    k.box(0.07, 0.03, 0.56, x * (w / 2 - 0.45), 0, -0.02, { ...STEEL, r: 0.012 });
  }
  for (let j = 0; j < n; j++) {
    const x = (j - (n - 1) / 2) * pitch;
    k.cushion(pitch - 0.07, 0.06, 0.45, x, 0.4, 0.03, { mat: 'solid', ...cover, puff: 0.08, rx: 0.04 });
    k.cushion(pitch - 0.07, 0.05, 0.46, x, 0.63, -0.235, {
      mat: 'solid',
      ...cover,
      puff: 0.08,
      rx: -Math.PI / 2 + 0.2
    });
  }
  for (let j = 0; j <= n; j++) {
    const x = (j - n / 2) * pitch * 0.985;
    k.tube(
      [
        [x, 0.36, 0.12],
        [x, 0.6, 0.16],
        [x, 0.61, -0.16],
        [x, 0.38, -0.2]
      ],
      0.014,
      { ...STEEL, smooth: false }
    );
    k.box(0.045, 0.02, 0.26, x, 0.6, 0.01, { ...BLACK, r: 0.008 });
  }
};

/** A row in a plane, a train or a car: high backs with a head cloth, armrests between the seats. */
const cabinSeats: Maker = (k, i, s) => {
  const { w, d, h } = i;
  const n = Math.max(1, Math.round(w / 0.52));
  const pitch = w / n;
  const cover: Look = { mat: 'fabric', color: s.style.fabric, rough: 0.9 };
  k.box(w - 0.06, 0.3, d - 0.24, 0, 0.02, 0.02, { ...DARK, r: 0.03 });
  for (let j = 0; j < n; j++) {
    const x = (j - (n - 1) / 2) * pitch;
    k.cushion(pitch - 0.05, 0.13, d - 0.14, x, 0.32, 0.05, { ...cover, puff: 0.06 });
    k.box(pitch - 0.05, h - 0.42, 0.11, x, 0.4, -d / 2 + 0.09, { ...cover, r: 0.045, rx: -0.1 });
    k.box(pitch - 0.16, 0.2, 0.02, x, h - 0.27, -d / 2 + 0.135, { color: '#e8eaec', rough: 0.8, r: 0.008 });
    // The table and the pocket whoever sits behind looks at.
    k.box(pitch - 0.11, 0.24, 0.02, x, 0.66, -d / 2 + 0.005, { color: '#c8ccd0', rough: 0.5, r: 0.008 });
  }
  for (let j = 0; j <= n; j++)
    k.box(0.045, 0.04, d - 0.3, (j - n / 2) * (pitch - 0.02), 0.6, -0.02, {
      color: '#4a4f56',
      rough: 0.6,
      r: 0.015
    });
};

/** Lockers above the windows, one lid beside the other. */
const overheadBins: Maker = (k, i) => {
  const { w, d, h } = i;
  const n = Math.round(w / 0.9);
  k.box(w, h - 0.02, d - 0.04, 0, 0.01, -0.02, { color: '#dfe2e4', rough: 0.6, r: 0.03 });
  for (let j = 0; j < n; j++) {
    const x = ((j + 0.5) / n - 0.5) * w;
    k.box(w / n - 0.02, h - 0.06, 0.03, x, 0.03, d / 2 - 0.04, { color: '#f1f3f4', rough: 0.45, r: 0.02 });
    k.box(0.14, 0.018, 0.012, x, 0.06, d / 2 - 0.02, STEEL);
  }
};

const dashboard: Maker = (k, i) => {
  const { w, d, h } = i;
  k.box(w, 0.34, d, 0, h - 0.36, 0, { ...DARK, r: 0.08 });
  k.box(w - 0.1, h - 0.34, 0.1, 0, 0.02, -d / 2 + 0.1, DARK);
  k.box(0.3, 0.17, 0.02, 0, h - 0.1, d / 2 - 0.06, { mat: 'screen', color: 'rgb(60,120,40)', rough: 0.2 });
  const ring: [number, number, number][] = Array.from({ length: 21 }, (_, j) => {
    const a = (j / 20) * Math.PI * 2;
    return [-0.42 + Math.cos(a) * 0.18, h - 0.06 + Math.sin(a) * 0.16, d / 2 + 0.12 + Math.sin(a) * -0.08];
  });
  k.tube(ring, 0.015, { ...BLACK });
  k.bar([-0.42, h - 0.06, d / 2 + 0.12], [-0.42, h - 0.14, d / 2 - 0.1], 0.02, BLACK);
};

export const SEATS: Record<string, Maker> = {
  cabinSeats,
  dashboard,
  overheadBins,
  chair,
  bentwood,
  shellChair,
  metalChair,
  dinerChair,
  armChairWood,
  meetingChair,
  officeChair,
  stackChair,
  stool,
  sofa,
  armchair,
  bench,
  pew,
  beamSeats
};
