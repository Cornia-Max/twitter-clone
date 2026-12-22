import { BLACK, BRASS } from './make';
import type { Look } from '../kit';
import type { Maker, Workshop } from './make';

const bulb = (s: Workshop, power = 1.6): Look => ({
  mat: 'glow',
  color: s.style.lampWarmth > 0.6 ? '#ffd092' : '#ffe9c8',
  rough: power
});

const shadeCloth = (s: Workshop): Look => ({
  mat: 'glow',
  color: s.style.lampWarmth > 0.6 ? '#ffcf96' : '#ffe6c4',
  rough: 1.05
});

/** Hangs from the ceiling that is not there: its cord ends where the ceiling would be. */
const pendant: Maker = (k, i, s) => {
  const { w } = i;
  const r = w / 2;
  const kind = i.variant % 5;
  k.bar([0, r * 1.2, 0], [0, s.ceiling - i.y, 0], 0.004, BLACK);
  k.cyl(0.045, 0.045, 0.025, 0, s.ceiling - i.y - 0.025, 0, BLACK);
  const metal: Look = s.r.chance(0.4)
    ? { color: s.style.accent, rough: 0.35 }
    : s.style.metal === '#a98a55'
      ? BRASS
      : { color: s.r.pick(['#1f2022', '#e8e5de', '#2f3a36']), rough: 0.4 };
  if (kind === 0 || kind === 3) {
    k.lathe(
      [
        [r, 0],
        [r * 0.94, r * 0.28],
        [r * 0.6, r * 0.75],
        [r * 0.18, r * 0.98],
        [r * 0.14, r * 1.2],
        [0.001, r * 1.22]
      ],
      0,
      0,
      0,
      { ...metal, sides: 40 }
    );
    k.lathe(
      [
        [0.001, r * 0.94],
        [r * 0.17, r * 0.94],
        [r * 0.57, r * 0.72],
        [r * 0.9, r * 0.27],
        [r * 0.985, 0]
      ],
      0,
      0,
      0,
      { mat: 'glow', color: '#ffe3b5', rough: 0.55, sides: 36 }
    );
    k.ball(r * 0.24, 0, r * 0.36, 0, { ...bulb(s, 2.6), sides: 16 });
  } else if (kind === 1) {
    k.ball(r * 0.82, 0, r * 0.82, 0, { mat: 'glow', color: '#ffe2ba', rough: 1.15, sides: 28 });
    k.cyl(r * 0.2, r * 0.24, r * 0.2, 0, r * 1.56, 0, BRASS);
  } else if (kind === 2) {
    k.cyl(r * 0.86, r, r * 1.1, 0, 0, 0, { ...shadeCloth(s), open: true, sides: 40 });
    for (const y of [0, r * 1.09])
      k.cyl(y ? r * 0.865 : r * 1.005, y ? r * 0.865 : r * 1.005, 0.006, 0, y, 0, {
        color: '#d9cbb0',
        rough: 0.7,
        open: true,
        sides: 40
      });
  } else {
    k.cyl(r * 0.55, r * 0.55, r * 1.5, 0, 0, 0, { ...metal, sides: 28 });
    k.cyl(r * 0.5, r * 0.5, 0.006, 0, -0.004, 0, { ...bulb(s, 2.4), sides: 28 });
  }
  s.lamp(0, -0.04, 0, 1.9 * Math.max(0.75, w / 0.4), 4.2);
};

const chandelier: Maker = (k, i, s) => {
  k.bar([0, 0.4, 0], [0, s.ceiling - i.y, 0], 0.006, BRASS);
  k.cyl(0.07, 0.05, 0.04, 0, s.ceiling - i.y - 0.04, 0, BRASS);
  const n = 9;
  const r = i.w / 2 - 0.08;
  k.tube(
    Array.from(
      { length: 33 },
      (_, j) => [Math.cos((j / 32) * 6.2832) * r, 0.26, Math.sin((j / 32) * 6.2832) * r] as const
    ),
    0.008,
    { ...BRASS, steps: 64 }
  );
  for (let j = 0; j < 3; j++)
    k.bar([0, 0.6, 0], [Math.cos(j * 2.094) * r, 0.26, Math.sin(j * 2.094) * r], 0.003, BRASS);
  for (let j = 0; j < n; j++) {
    const a = (j / n) * 6.2832;
    k.cyl(0.018, 0.018, 0.04, Math.cos(a) * r, 0.23, Math.sin(a) * r, BRASS);
    k.ball(0.052, Math.cos(a) * r, 0.17, Math.sin(a) * r, {
      mat: 'glow',
      color: '#ffe0b4',
      rough: 1.35,
      sides: 18
    });
  }
  s.lamp(0, 0.05, 0, 4.4, 5.5);
};

const floorLamp: Maker = (k, i, s) => {
  const { h, w } = i;
  const metal = s.style.metal === '#e6e5e1' ? BLACK : s.metal;
  if (i.variant % 2) {
    k.cyl(0.02, 0.15, 0.022, 0, 0, 0, { ...metal, sides: 32 });
    k.bar([0, 0.01, 0], [0, h - 0.25, 0], 0.009, metal);
  } else
    for (let j = 0; j < 3; j++)
      k.bar([Math.cos(j * 2.094 + 0.5) * 0.19, 0, Math.sin(j * 2.094 + 0.5) * 0.19], [0, h - 0.4, 0], 0.012, {
        ...s.wood,
        end: 0.01
      });
  k.bar([0, h - 0.42, 0], [0, h - 0.12, 0], 0.007, metal);
  k.cyl(w * 0.34, w * 0.48, 0.29, 0, h - 0.29, 0, { ...shadeCloth(s), open: true, sides: 36 });
  s.lamp(0, h - 0.32, 0, 1.0, 3.6);
  s.lamp(0, h + 0.05, 0, 0.9, 2.8);
};

const tableLamp: Maker = (k, i, s) => {
  const { h, w } = i;
  k.lathe(
    [
      [0.055, 0],
      [0.058, 0.01],
      [0.03, 0.03],
      [0.055, 0.1],
      [0.05, 0.17],
      [0.014, 0.23],
      [0.01, 0.3]
    ],
    0,
    0,
    0,
    s.r.chance(0.5) ? BRASS : { color: s.style.accent, rough: 0.3 }
  );
  k.cyl(w * 0.33, w * 0.5, 0.19, 0, h - 0.19, 0, { ...shadeCloth(s), open: true, sides: 32 });
  s.lamp(0, h - 0.2, 0, 1.0, 2.8);
};

const deskLamp: Maker = (k, i, s) => {
  const look =
    s.style.metal === '#a98a55'
      ? BRASS
      : { color: s.r.pick(['#1f2022', '#e8e5de', s.style.accent]), rough: 0.35 };
  k.cyl(0.055, 0.07, 0.018, -0.06, 0, 0, { ...look, sides: 28 });
  k.bar([-0.06, 0.01, 0], [-0.12, 0.25, 0], 0.006, look);
  k.bar([-0.12, 0.25, 0], [0.05, i.h - 0.03, 0], 0.006, look);
  k.within(
    0.075,
    i.h - 0.06,
    0,
    0,
    () => {
      k.lathe(
        [
          [0.06, 0],
          [0.052, 0.03],
          [0.024, 0.075],
          [0.016, 0.1],
          [0.001, 0.102]
        ],
        0,
        -0.05,
        0,
        look
      );
      k.ball(0.024, 0, -0.03, 0, { ...bulb(s, 3), sides: 14 });
    },
    0,
    0.3
  );
  s.lamp(0.09, i.h - 0.15, 0, 0.8, 2.0);
};

const linearLamp: Maker = (k, i, s) => {
  const { w, d } = i;
  k.box(w, 0.045, d, 0, 0.004, 0, {
    ...(s.style.metal === '#e6e5e1' ? { color: '#eeece7', rough: 0.4 } : BLACK),
    r: 0.004
  });
  k.box(w - 0.02, 0.004, d - 0.014, 0, 0, 0, { mat: 'glow', color: '#fff1dc', rough: 1.7 });
  for (const x of [-1, 1])
    k.bar([x * (w / 2 - 0.1), 0.05, 0], [x * (w / 2 - 0.1), s.ceiling - i.y, 0], 0.0015, {
      color: '#9a9a98',
      metal: 0.8
    });
  for (const x of w > 1.2 ? [-0.3, 0.3] : [0]) s.lamp(x * w, -0.05, 0, 1.7, 4, 0.35);
};

export const LAMPS: Record<string, Maker> = {
  pendant,
  chandelier,
  floorLamp,
  tableLamp,
  deskLamp,
  linearLamp
};
