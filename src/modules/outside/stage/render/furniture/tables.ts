import { BLACK, BRASS, DARK, legs, STEEL, WHITE } from './make';
import type { Look } from '../kit';
import type { Item } from '../../plan';
import type { Maker, Workshop } from './make';

const top = (i: Item, s: Workshop): Look => {
  const pick = i.variant % 7;
  if (pick === 1) return { mat: 'marble', color: '#e9e5de' };
  if (pick === 5) return { color: '#efece6', rough: 0.35 };
  return s.wood;
};

/** 0 long table, 1 round, 2 small square, 3 with a cloth, 4 metal garden table. */
const table: Maker = (k, i, s) => {
  const { w, d, h } = i;
  const shape = i.variant;
  if (shape === 4) {
    k.cyl(w / 2, w / 2, 0.012, 0, h - 0.012, 0, { ...DARK, metal: 0.3, sides: 40 });
    k.cyl(w / 2, w / 2, 0.025, 0, h - 0.03, 0, { ...DARK, metal: 0.3, sides: 40, open: true });
    k.bar([0, 0, 0], [0, h - 0.02, 0], 0.018, DARK);
    for (let j = 0; j < 3; j++)
      k.tube(
        [
          [0, 0.16, 0],
          [Math.cos(j * 2.094) * 0.14, 0.1, Math.sin(j * 2.094) * 0.14],
          [Math.cos(j * 2.094) * 0.24, 0.01, Math.sin(j * 2.094) * 0.24]
        ],
        0.012,
        DARK
      );
    return;
  }
  if (shape === 3) {
    const round = Math.abs(w - d) < 0.05;
    const linen: Look = { mat: 'fabric', color: '#f3f0ea' };
    if (round) {
      k.cyl(w / 2, w / 2, 0.02, 0, h - 0.02, 0, { ...linen, r: 0.008, sides: 40 });
      const n = 56;
      const outline: [number, number, number][] = [];
      for (let j = 0; j < n; j++) {
        const a = (j / n) * Math.PI * 2;
        const wave = 0.012 * Math.sin(a * 9);
        outline.push([Math.cos(a) * (w / 2 + wave), 0, Math.sin(a) * (w / 2 + wave)]);
      }
      for (let j = 0; j < n; j++) {
        const [a, b] = [outline[j], outline[(j + 1) % n]];
        const mid = [(a[0] + b[0]) / 2, (a[2] + b[2]) / 2];
        const turn = Math.atan2(mid[0], mid[1]);
        k.box(Math.hypot(a[0] - b[0], a[2] - b[2]) + 0.006, 0.27, 0.004, mid[0], h - 0.28, mid[1], {
          ...linen,
          ry: turn,
          r: 0.001
        });
      }
      k.cyl(0.04, 0.04, h - 0.03, 0, 0, 0, BLACK);
      k.cyl(0.03, 0.24, 0.03, 0, 0, 0, { ...BLACK, sides: 28 });
    } else {
      k.box(w + 0.012, 0.012, d + 0.012, 0, h - 0.012, 0, linen);
      for (const z of [-1, 1])
        k.box(w + 0.012, 0.24, 0.005, 0, h - 0.25, z * (d / 2 + 0.004), { ...linen, r: 0.002 });
      for (const x of [-1, 1])
        k.box(0.005, 0.24, d + 0.012, x * (w / 2 + 0.004), h - 0.25, 0, { ...linen, r: 0.002 });
      legs(k, w - 0.16, d - 0.16, h - 0.02, 0.026, s.wood);
    }
    return;
  }
  if (shape === 1) {
    const look = Math.floor(i.x * 100) % 3 === 0 ? { mat: 'marble' as const, color: '#e6e1d9' } : s.wood;
    const deep = w > 0.9 ? 0.028 : 0.024;
    k.cyl(w / 2, w / 2 - 0.012, deep, 0, h - deep, 0, { ...look, sides: 48, r: 0.007 });
    if (w > 0.9) {
      for (let j = 0; j < 4; j++) {
        const a = (j / 4) * Math.PI * 2 + 0.785;
        k.bar(
          [Math.cos(a) * 0.36, 0, Math.sin(a) * 0.36],
          [Math.cos(a) * 0.12, h - 0.03, Math.sin(a) * 0.12],
          0.017,
          { ...s.wood, end: 0.024 }
        );
      }
      k.cyl(0.2, 0.2, 0.02, 0, h - 0.05, 0, s.wood);
    } else {
      k.cyl(0.026, 0.026, h - 0.04, 0, 0.01, 0, s.metal);
      k.lathe(
        [
          [0.235, 0],
          [0.235, 0.012],
          [0.2, 0.02],
          [0.045, 0.034],
          [0.026, 0.06]
        ],
        0,
        0,
        0,
        s.metal
      );
      k.cyl(0.1, 0.1, 0.008, 0, h - 0.034, 0, s.metal);
    }
    return;
  }
  if (shape === 2) {
    k.box(w, 0.028, d, 0, h - 0.028, 0, { ...s.wood, r: 0.006 });
    k.box(0.045, h - 0.04, 0.045, 0, 0.01, 0, s.metal);
    k.box(0.42, 0.012, 0.42, 0, 0, 0, { ...s.metal, r: 0.004 });
    k.box(0.26, 0.008, 0.26, 0, h - 0.036, 0, s.metal);
    return;
  }
  k.box(w, 0.034, d, 0, h - 0.034, 0, { ...s.wood, r: 0.007 });
  k.box(w - 0.18, 0.07, d - 0.18, 0, h - 0.104, 0, s.wood);
  legs(k, w - 0.14, d - 0.14, h - 0.034, 0.028, s.wood, 0.02);
};

const conferenceTable: Maker = (k, i, s) => {
  const { w, d, h } = i;
  const look = i.variant === 1 ? s.wood : top(i, s);
  k.box(w, 0.032, d, 0, h - 0.032, 0, { ...look, r: 0.008 });
  if (i.variant % 2) {
    k.box(w - 0.1, 0.06, d - 0.1, 0, h - 0.092, 0, look);
    for (const x of [-1, 1]) k.box(0.05, h - 0.03, d - 0.16, x * (w / 2 - 0.14), 0, 0, { ...look, r: 0.008 });
    k.box(w - 0.32, h * 0.55, 0.024, 0, h * 0.38, i.w < 2.2 ? -d * 0.28 : 0, look);
  } else {
    for (const x of [-1, 1]) {
      const at = x * (w / 2 - 0.45);
      k.box(0.09, 0.02, d - 0.24, at, 0, 0, { ...s.metal, r: 0.006 });
      for (const z of [-1, 1]) k.box(0.07, h - 0.05, 0.05, at, 0.02, z * 0.18, { ...s.metal, r: 0.005 });
      k.box(0.09, 0.02, d - 0.34, at, h - 0.052, 0, s.metal);
    }
    k.box(w - 0.9, 0.05, 0.03, 0, h - 0.1, 0, s.metal);
  }
  k.box(Math.min(0.42, w * 0.2), 0.003, 0.11, w > 2.2 ? 0.3 : 0, h, 0, { color: '#2a2b2d', rough: 0.4 });
};

const desk: Maker = (k, i, s) => {
  const { w, d, h } = i;
  const bench = i.variant >= 10;
  const look = bench
    ? Math.round(s.style.lampWarmth * 100) % 2
      ? { color: '#efede8', rough: 0.4 }
      : s.wood
    : i.variant === 1
      ? { color: '#efede8', rough: 0.4 }
      : s.wood;
  k.box(w, 0.026, d, 0, h - 0.026, 0, { ...look, r: 0.005 });
  const frame = bench ? (s.style.metal === '#a98a55' ? DARK : s.metal) : i.variant === 0 ? s.wood : s.metal;
  if (i.variant === 0) legs(k, w - 0.12, d - 0.12, h - 0.026, 0.025, frame, 0.015);
  else
    for (const x of [-1, 1]) {
      k.box(0.06, 0.02, d - 0.06, x * (w / 2 - 0.12), 0, 0, { ...frame, r: 0.006 });
      k.box(0.065, h - 0.05, 0.05, x * (w / 2 - 0.12), 0.02, -0.02, { ...frame, r: 0.005 });
      k.box(0.05, 0.02, d - 0.16, x * (w / 2 - 0.12), h - 0.046, 0, frame);
    }
  k.box(w - 0.3, 0.035, 0.03, 0, h - 0.07, -d / 2 + 0.12, frame);
  if (i.variant === 2) {
    k.box(w - 0.24, 0.36, 0.018, 0, h - 0.42, -d / 2 + 0.05, look);
    k.box(0.4, 0.5, d - 0.14, -w / 2 + 0.3, h - 0.54, 0.0, { ...look, r: 0.006 });
    for (let j = 0; j < 3; j++)
      k.box(0.36, 0.145, 0.014, -w / 2 + 0.3, h - 0.53 + j * 0.16, d / 2 - 0.066, { ...look, r: 0.004 });
  } else if (bench && i.variant && s.r.chance(0.6)) {
    // A drawer unit on wheels, a waste-paper basket, the cable tail.
    k.box(0.38, 0.52, 0.5, w / 2 - 0.36, 0.05, -0.04, { color: '#d9d8d3', rough: 0.45, r: 0.006 });
    for (let j = 0; j < 3; j++)
      k.box(0.36, 0.155, 0.012, w / 2 - 0.36, 0.065 + j * 0.168, 0.212, { color: '#e3e2de', rough: 0.45 });
  }
  if (bench)
    k.tube(
      [
        [0.1, h - 0.05, -0.2],
        [0.12, 0.4, -0.24],
        [0.05, 0.12, -0.2],
        [0.0, 0.006, -0.1]
      ],
      0.006,
      BLACK
    );
};

const executiveDesk: Maker = (k, i, s) => {
  const { w, d, h } = i;
  const look = s.wood;
  k.box(w, 0.045, d, 0, h - 0.045, 0, { ...look, r: 0.012 });
  if (i.variant === 1) {
    // Slim: a leather top on a metal frame.
    k.box(w - 0.5, 0.003, d - 0.3, 0, h, -0.05, { mat: 'leather', color: '#3c2f27' });
    for (const x of [-1, 1]) {
      k.box(0.05, h - 0.045, 0.05, x * (w / 2 - 0.06), 0, d / 2 - 0.08, BRASS);
      k.box(0.05, h - 0.045, 0.05, x * (w / 2 - 0.06), 0, -d / 2 + 0.08, BRASS);
      k.box(0.03, 0.03, d - 0.16, x * (w / 2 - 0.06), 0.02, 0, BRASS);
    }
    k.box(w - 0.14, 0.13, d - 0.12, 0, h - 0.175, 0, { ...look, r: 0.006 });
    return;
  }
  for (const x of [-1, 1]) {
    k.box(0.46, h - 0.1, d - 0.12, x * (w / 2 - 0.27), 0.055, 0, { ...look, r: 0.008 });
    k.box(0.48, 0.055, d - 0.1, x * (w / 2 - 0.27), 0, 0, { ...look, r: 0.012 });
    for (let j = 0; j < 3; j++) {
      k.box(0.4, 0.17, 0.016, x * (w / 2 - 0.27), 0.09 + j * 0.19, -d / 2 + 0.056, { ...look, r: 0.006 });
      k.ball(0.012, x * (w / 2 - 0.27), 0.175 + j * 0.19, -d / 2 + 0.04, { ...BRASS, sides: 10 });
    }
    k.box(0.36, h - 0.24, 0.014, x * (w / 2 - 0.27), 0.12, d / 2 - 0.054, { ...look, r: 0.006 });
  }
  k.box(w - 1.0, h - 0.2, 0.025, 0, 0.13, d / 2 - 0.12, look);
  k.box(w - 0.7, 0.003, d - 0.32, 0, h, -0.06, {
    mat: 'leather',
    color: s.style.accent === '#5a2328' ? '#5a2328' : '#26362e'
  });
};

const coffeeTable: Maker = (k, i, s) => {
  const { w, d, h } = i;
  if (i.variant % 3 === 0) {
    k.cyl(d / 2 + 0.06, d / 2 + 0.05, 0.028, 0, h - 0.028, 0, { ...s.wood, sides: 44, r: 0.008 });
    legs(k, d * 0.5, d * 0.5, h - 0.02, 0.018, s.wood, 0.05);
  } else if (i.variant % 3 === 1) {
    k.box(w, 0.03, d, 0, h - 0.03, 0, { ...top(i, s), r: 0.008 });
    for (const x of [-1, 1]) {
      k.box(0.02, h - 0.03, 0.02, x * (w / 2 - 0.04), 0, d / 2 - 0.04, s.metal);
      k.box(0.02, h - 0.03, 0.02, x * (w / 2 - 0.04), 0, -d / 2 + 0.04, s.metal);
      k.box(0.02, 0.02, d - 0.08, x * (w / 2 - 0.04), 0, 0, s.metal);
    }
    k.box(w - 0.12, 0.016, d - 0.1, 0, 0.11, 0, s.wood);
  } else {
    k.box(w, 0.045, d, 0, h - 0.045, 0, { ...s.wood, r: 0.012 });
    for (const x of [-1, 1])
      k.box(0.05, h - 0.045, d - 0.06, x * (w / 2 - 0.14), 0, 0, { ...s.wood, r: 0.008 });
  }
};

const sideTable: Maker = (k, i, s) => {
  k.cyl(i.w / 2, i.w / 2 - 0.01, 0.022, 0, i.h - 0.022, 0, { ...s.wood, sides: 36, r: 0.006 });
  for (let j = 0; j < 3; j++)
    k.bar(
      [Math.cos(j * 2.094) * i.w * 0.4, 0, Math.sin(j * 2.094) * i.w * 0.4],
      [Math.cos(j * 2.094) * i.w * 0.22, i.h - 0.02, Math.sin(j * 2.094) * i.w * 0.22],
      0.012,
      { ...s.wood, end: 0.016 }
    );
};

const bistroTable: Maker = (k, i, s) => {
  k.cyl(i.w / 2, i.w / 2 - 0.008, 0.026, 0, i.h - 0.026, 0, { ...s.wood, sides: 40, r: 0.007 });
  k.cyl(0.032, 0.032, i.h - 0.03, 0, 0, 0, s.metal);
  k.cyl(0.05, 0.24, 0.022, 0, 0, 0, { ...s.metal, sides: 36 });
};

const chargingTable: Maker = (k, i, s) => {
  k.box(i.w, 0.045, i.d, 0, i.h - 0.045, 0, { ...s.wood, r: 0.01 });
  for (const x of [-1, 1])
    k.box(0.05, i.h - 0.045, i.d - 0.12, x * (i.w / 2 - 0.12), 0, 0, { ...s.metal, r: 0.006 });
  for (const x of [-0.45, 0.45]) {
    k.box(0.2, 0.05, 0.07, x, i.h, 0.12, { ...DARK, r: 0.008 });
    for (const dx of [-0.055, 0.0]) k.box(0.032, 0.002, 0.03, x + dx, i.h + 0.05, 0.12, WHITE);
    k.box(0.01, 0.003, 0.006, x + 0.06, i.h + 0.05, 0.12, { mat: 'glow', color: '#8fe0b0', rough: 1.4 });
  }
  k.box(i.w - 0.3, 0.03, 0.03, 0, 0.28, 0, STEEL);
};

const formsTable: Maker = (k, i, s) => {
  const { w, d, h } = i;
  k.box(w, 0.03, d, 0, h - 0.06, 0, { ...s.wood, r: 0.006, rx: 0.12 });
  for (const x of [-1, 1]) k.box(0.04, h - 0.05, d - 0.12, x * (w / 2 - 0.08), 0, 0, s.metal);
  k.box(w - 0.16, 0.02, d - 0.14, 0, 0.35, 0, s.wood);
  for (let j = 0; j < 4; j++)
    k.box(0.21, 0.015 + (j % 3) * 0.012, 0.29, (j - 1.5) * 0.27, h - 0.036, 0.0, {
      color: ['#f4f2ec', '#efe9d5', '#e3ebf0', '#f4f2ec'][j],
      rough: 0.9,
      rx: 0.12,
      r: 0.001
    });
  for (const x of [-0.13, 0.4])
    k.bar([x, h, 0.17], [x + 0.13, h + 0.004, 0.14], 0.004, { color: '#28415e', rough: 0.4 });
};

const workbench: Maker = (k, i) => {
  const { w, d, h } = i;
  k.box(w, 0.04, d, 0, h - 0.04, 0, { mat: 'wood', color: '#c2a37a', r: 0.004 });
  k.box(w - 0.1, 0.002, d - 0.12, 0, h, 0, { color: '#4a6a78', rough: 0.8 });
  legs(k, w - 0.1, d - 0.1, h - 0.04, 0.025, DARK);
  k.box(w - 0.1, 0.02, d - 0.1, 0, 0.22, 0, DARK);
  for (let j = 0; j < 4; j++)
    k.box(0.32, 0.18, 0.42, (j - 1.5) * 0.39, 0.24, 0, {
      color: ['#c9a878', '#3a5a78', '#c9a878', '#8b8e90'][j],
      rough: 0.8,
      r: 0.008
    });
};

export const TABLES: Record<string, Maker> = {
  table,
  conferenceTable,
  desk,
  executiveDesk,
  coffeeTable,
  sideTable,
  bistroTable,
  chargingTable,
  formsTable,
  workbench
};
