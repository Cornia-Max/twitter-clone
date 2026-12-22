import { BLACK, BOOKS, BRASS, legs, PAPER, STEEL, WHITE } from './make';
import type { Kit, Look } from '../kit';
import type { Maker, Workshop } from './make';

/** A run of books of different size, some leaning, some lying. */
export function books(
  k: Kit,
  s: Workshop,
  from: number,
  to: number,
  y: number,
  z: number,
  high: number,
  deep: number,
  legal = false
): void {
  const { r } = s;
  let x = from;
  const series = r.pick(BOOKS);
  while (x < to - 0.05) {
    if (!legal && r.chance(0.1)) {
      const wide = Math.min(0.24, to - x);
      if (wide > 0.14)
        for (let j = 0, at = y; j < r.int(2, 4); j++) {
          const thick = r.float(0.018, 0.035);
          k.box(wide - r.float(0, 0.04), thick, deep * 0.85, x + wide / 2, at, z, {
            color: r.pick(BOOKS),
            rough: 0.7,
            r: 0.002
          });
          at += thick;
        }
      x += wide + 0.02;
      continue;
    }
    if (!legal && r.chance(0.08)) {
      x += r.float(0.08, 0.22);
      continue;
    }
    const run = legal ? r.int(6, 14) : r.int(1, 5);
    const color = legal ? r.pick(['#7a2f2a', '#8a6a3f', '#23382e', '#22304a', series]) : r.pick(BOOKS);
    const tall = high * (legal ? 0.8 : r.float(0.58, 0.9));
    const thick = legal ? 0.042 : r.float(0.016, 0.042);
    for (let j = 0; j < run && x + thick < to; j++) {
      const depth = deep * (legal ? 0.86 : r.float(0.7, 0.92));
      k.box(thick - 0.0015, tall, depth, x + thick / 2, y, z + deep / 2 - depth / 2 - 0.012, {
        color,
        rough: 0.65,
        r: 0.003
      });
      if (legal) {
        k.box(thick - 0.001, 0.012, 0.002, x + thick / 2, y + tall * 0.78, z + deep / 2 - 0.0115, {
          ...BRASS,
          r: 0.0005
        });
        k.box(thick - 0.001, 0.05, 0.002, x + thick / 2, y + tall * 0.55, z + deep / 2 - 0.0115, {
          color: '#1d1a18',
          rough: 0.6,
          r: 0.0005
        });
      }
      x += thick;
    }
  }
}

function shelves(
  k: Kit,
  w: number,
  h: number,
  d: number,
  look: Look,
  rows: number,
  cols: number,
  back = true
): { x0: number; wide: number; y0: number; high: number }[] {
  const t = 0.022;
  for (const x of [-1, 1]) k.box(t, h, d, x * (w / 2 - t / 2), 0, 0, look);
  k.box(w, t, d, 0, h - t, 0, look);
  k.box(w - 2 * t, 0.07, d - 0.03, 0, 0, -0.01, look);
  if (back) k.box(w - 0.01, h - 0.02, 0.008, 0, 0.01, -d / 2 + 0.006, look);
  const cells = [];
  const pitch = (h - 0.07 - t) / rows;
  const wide = (w - 2 * t) / cols;
  for (let c = 1; c < cols; c++) k.box(t, h - 0.09, d - 0.01, -w / 2 + t + wide * c, 0.07, 0, look);
  for (let r = 0; r < rows; r++) {
    k.box(w - 2 * t, t, d - 0.01, 0, 0.07 + r * pitch - (r ? t / 2 : 0), 0, look);
    for (let c = 0; c < cols; c++)
      cells.push({
        x0: -w / 2 + t + wide * c + (c ? t / 2 : 0),
        wide: wide - t / 2,
        y0: 0.07 + r * pitch + (r ? t / 2 : t),
        high: pitch - t
      });
  }
  return cells;
}

const bookcase: Maker = (k, i, s) => {
  const { w, h, d } = i;
  const legal = i.variant === 7;
  const look = i.variant % 4 === 1 && !legal ? { ...WHITE } : s.wood;
  const rows = Math.max(2, Math.round((h - 0.1) / 0.36));
  const cols = Math.max(1, Math.round(w / 0.85));
  for (const cell of shelves(k, w, h, d, look, rows, cols)) {
    if (!legal && s.r.chance(0.14)) {
      const kind = s.r.int(0, 2);
      const x = cell.x0 + cell.wide / 2;
      if (kind === 0)
        k.box(cell.wide * 0.5, cell.high * 0.62, d * 0.7, x, cell.y0, 0, {
          mat: 'fabric',
          color: '#b9a88a',
          r: 0.012
        });
      else if (kind === 1) vaseShape(k, s, x, cell.y0, 0, cell.high * 0.7);
      else k.box(0.16, 0.2, 0.015, x, cell.y0, 0.02, { ...s.metal, rx: -0.12 });
      continue;
    }
    books(
      k,
      s,
      cell.x0 + 0.01,
      cell.x0 + cell.wide * (legal ? 1 : s.r.float(0.75, 1)) - 0.02,
      cell.y0,
      0,
      cell.high,
      d - 0.03,
      legal
    );
  }
  if (h > 1.9) k.box(w + 0.03, 0.035, d + 0.02, 0, h - 0.034, 0.005, { ...look, r: 0.012 });
};

export function vaseShape(k: Kit, s: Workshop, x: number, y: number, z: number, h: number): void {
  const r = Math.min(0.09, h * s.r.float(0.26, 0.42));
  const color = s.r.pick(['#e6dfd2', '#7d8a7a', '#b9724f', '#3c4650', '#c9b28a', '#efece5']);
  const neck = s.r.float(0.3, 0.6);
  k.lathe(
    [
      [r * 0.6, 0],
      [r * 0.86, h * 0.12],
      [r, h * 0.4],
      [r * 0.8, h * 0.68],
      [r * neck, h * 0.86],
      [r * neck * 1.15, h],
      [r * neck * 0.95, h],
      [r * neck * 0.8, h * 0.85]
    ],
    x,
    y,
    z,
    { color, rough: s.r.float(0.25, 0.8) }
  );
}

const credenza: Maker = (k, i, s) => {
  const { w, h, d } = i;
  const leg = i.variant % 2 ? 0.14 : 0.05;
  k.box(w, h - leg, d, 0, leg, 0, { ...s.wood, r: 0.006 });
  const n = Math.round(w / 0.45);
  const painted: Look = i.variant % 3 === 0 ? { color: '#ece9e2', rough: 0.45 } : s.wood;
  for (let j = 0; j < n; j++) {
    const x = ((j + 0.5) / n - 0.5) * (w - 0.04);
    k.box((w - 0.04) / n - 0.006, h - leg - 0.05, 0.014, x, leg + 0.02, d / 2 + 0.004, {
      ...painted,
      turn: true,
      r: 0.004
    });
    if (i.variant % 2)
      k.bar(
        [x + (j % 2 ? -1 : 1) * ((w / n) * 0.36), h - 0.28, d / 2 + 0.025],
        [x + (j % 2 ? -1 : 1) * ((w / n) * 0.36), h - 0.14, d / 2 + 0.025],
        0.005,
        s.metal
      );
  }
  if (leg > 0.1) legs(k, w - 0.24, d - 0.12, leg, 0.015, s.metal, 0.02);
  else k.box(w - 0.06, leg, d - 0.06, 0, 0, -0.01, BLACK);
};

const filing: Maker = (k, i, s) => {
  const { w, h, d } = i;
  const n = Math.round(w / 0.47);
  const color = ['#c9cac7', '#8d9396', '#e4e2dc', '#6d777c'][i.variant % 4];
  const rows = Math.round(h / 0.34);
  for (let j = 0; j < n; j++) {
    const x = ((j + 0.5) / n - 0.5) * w;
    const wide = w / n - 0.006;
    k.box(wide, h, d - 0.02, x, 0, -0.01, { color, rough: 0.45, metal: 0.15, r: 0.004 });
    for (let r = 0; r < rows; r++) {
      const high = (h - 0.05) / rows;
      k.box(wide - 0.02, high - 0.012, 0.014, x, 0.035 + r * high, d / 2 - 0.018, {
        color,
        rough: 0.42,
        metal: 0.15,
        r: 0.004
      });
      k.box(0.11, 0.014, 0.018, x, 0.035 + (r + 0.62) * high, d / 2 - 0.004, { ...STEEL, r: 0.004 });
      k.box(0.07, 0.03, 0.003, x, 0.035 + (r + 0.74) * high, d / 2 - 0.01, PAPER);
    }
  }
  const z = -0.02;
  for (let j = 0; j < 3; j++)
    if (s.r.chance(0.7))
      k.box(0.3, 0.09, 0.24, s.r.float(-w / 2 + 0.2, w / 2 - 0.2), h, z, {
        color: s.r.pick(['#b99c72', '#3a4a5c', '#7d2f2b']),
        rough: 0.8
      });
};

const wallShelf: Maker = (k, i, s) => {
  for (const y of [0.05, 0.42]) {
    k.box(i.w, 0.03, i.d - 0.08, 0, y, -0.03, { ...s.wood, r: 0.005 });
    for (const x of [-1, 1])
      k.tube(
        [
          [x * (i.w / 2 - 0.2), y - 0.12, -i.d / 2 + 0.01],
          [x * (i.w / 2 - 0.2), y - 0.01, -i.d / 2 + 0.01],
          [x * (i.w / 2 - 0.2), y - 0.008, 0.06]
        ],
        0.007,
        { ...s.metal, smooth: false }
      );
    let x = -i.w / 2 + 0.12;
    while (x < i.w / 2 - 0.12) {
      const kind = s.r.int(0, 4);
      if (kind === 0) vaseShape(k, s, x, y + 0.03, -0.03, s.r.float(0.12, 0.24));
      else if (kind === 1)
        for (let j = 0; j < 3; j++) bowl(k, x, y + 0.03 + j * 0.022, -0.03, 0.075, '#eeeae2');
      else if (kind === 2)
        k.cyl(0.045, 0.045, s.r.float(0.12, 0.2), x, y + 0.03, -0.03, {
          mat: 'glass',
          color: '#dfe8e8',
          rough: 0.05
        }).cyl(0.047, 0.047, 0.02, x, y + 0.2, -0.03, s.wood);
      else if (kind === 3) books(k, s, x - 0.05, x + 0.12, y + 0.03, -0.03, 0.27, 0.2);
      x += kind === 3 ? 0.24 : 0.18;
    }
  }
};

const bowl = (k: Kit, x: number, y: number, z: number, r: number, color: string): Kit =>
  k.lathe(
    [
      [r * 0.45, 0],
      [r * 0.8, r * 0.25],
      [r, r * 0.62],
      [r * 0.95, r * 0.62],
      [r * 0.74, r * 0.28],
      [0.001, r * 0.1]
    ],
    x,
    y,
    z,
    { color, rough: 0.3 }
  );

const kitchenFront = (s: Workshop): Look => {
  const pick = Math.floor(s.style.lampWarmth * 1000) % 4;
  return pick === 0 ? s.wood : { color: ['', '#e9e6de', '#4f6157', '#33424d'][pick], rough: 0.5 };
};

const wallCabinet: Maker = (k, i, s) => {
  const front = kitchenFront(s);
  const n = Math.round(i.w / 0.55);
  k.box(i.w, i.h, i.d - 0.02, 0, 0, -0.01, { ...front, r: 0.003 });
  for (let j = 0; j < n; j++) {
    const x = ((j + 0.5) / n - 0.5) * i.w;
    k.box(i.w / n - 0.005, i.h - 0.006, 0.018, x, 0.003, i.d / 2 - 0.009, { ...front, turn: true, r: 0.004 });
    k.box(0.1, 0.009, 0.014, x, 0.02, i.d / 2 + 0.006, s.metal);
  }
  k.box(i.w - 0.1, 0.008, 0.03, 0, -0.008, 0.02, { mat: 'glow', color: '#ffdca8', rough: 1.2 });
  s.lamp(0, -0.06, 0.05, 0.4, 2);
};

const kitchen: Maker = (k, i, s) => {
  const { w, h, d } = i;
  const front = kitchenFront(s);
  const stone: Look = { mat: i.variant % 3 ? 'terrazzo' : 'marble', color: s.style.stone };
  const n = Math.round(w / 0.6);
  k.box(w, 0.09, d - 0.08, 0, 0, -0.03, BLACK);
  k.box(w, h - 0.13, d - 0.03, 0, 0.09, -0.012, { ...front, r: 0.003 });
  k.box(w + 0.02, 0.035, d + 0.02, 0, h - 0.035, 0.005, { ...stone, r: 0.004 });
  k.box(w, 0.52, 0.012, 0, h, -d / 2 + 0.006, i.variant % 2 ? { mat: 'wallTiles', color: '#e9e4d8' } : stone);
  for (let j = 0; j < n; j++) {
    const x = ((j + 0.5) / n - 0.5) * w;
    const wide = w / n - 0.006;
    if (j === n - 2) {
      // Oven with a glass door, the hob above it.
      k.box(wide, 0.59, 0.02, x, 0.16, d / 2 - 0.012, { color: '#17181a', rough: 0.15 });
      k.bar(
        [x - wide / 2 + 0.05, 0.69, d / 2 + 0.03],
        [x + wide / 2 - 0.05, 0.69, d / 2 + 0.03],
        0.008,
        STEEL
      );
      k.box(wide, 0.1, 0.02, x, 0.76, d / 2 - 0.012, { color: '#c9cac9', metal: 1, rough: 0.3 });
      for (let q = -1; q <= 1; q++)
        k.cyl(0.018, 0.018, 0.02, x + q * 0.12, 0.81, d / 2 + 0.006, { ...BLACK, rx: Math.PI / 2 });
      k.box(wide - 0.02, 0.006, 0.5, x, h, 0, { color: '#0f1011', rough: 0.08 });
      // A pot.
      k.cyl(0.1, 0.1, 0.12, x - 0.12, h + 0.006, -0.1, { ...STEEL, sides: 28, r: 0.006 });
      k.cyl(0.098, 0.103, 0.012, x - 0.12, h + 0.126, -0.1, { ...STEEL, sides: 28 });
      k.ball(0.014, x - 0.12, h + 0.148, -0.1, { ...BLACK, sides: 10 });
      continue;
    }
    const drawers = j % 2 === 0;
    for (let q = 0; q < (drawers ? 3 : 1); q++) {
      const high = (h - 0.14) / (drawers ? 3 : 1);
      k.box(wide, high - 0.006, 0.02, x, 0.095 + q * high, d / 2 - 0.012, {
        ...front,
        turn: !drawers,
        r: 0.004
      });
      k.box(
        drawers ? 0.16 : 0.012,
        drawers ? 0.012 : 0.16,
        0.022,
        drawers ? x : x + wide / 2 - 0.05,
        drawers ? 0.095 + (q + 1) * high - 0.05 : h - 0.36,
        d / 2 + 0.008,
        s.metal
      );
    }
  }
  const sink = -w / 2 + (w / n) * 0.5;
  k.box(0.46, 0.003, 0.38, sink, h, 0.02, { ...STEEL, rough: 0.35 });
  k.box(0.4, 0.002, 0.32, sink, h + 0.002, 0.02, { color: '#6c6e6f', rough: 0.35, metal: 0.8 });
  k.tube(
    [
      [sink, h, -0.2],
      [sink, h + 0.26, -0.2],
      [sink, h + 0.31, -0.14],
      [sink, h + 0.27, -0.06]
    ],
    0.011,
    STEEL
  );
  // What stands around in a kitchen.
  k.box(0.3, 0.02, 0.2, sink + 0.55, h, -0.16, { ...s.wood, rx: -1.35, r: 0.01 });
  k.cyl(0.045, 0.05, 0.13, sink + 0.42, h, 0.02, { color: '#e8e4da', rough: 0.4 });
  for (let j = 0; j < 4; j++)
    k.bar(
      [sink + 0.42, h + 0.1, 0.02],
      [sink + 0.42 + (j - 1.5) * 0.025, h + 0.28, 0.02 + (j % 2) * 0.03 - 0.02],
      0.005,
      s.wood
    );
  k.lathe(
    [
      [0.07, 0],
      [0.085, 0.03],
      [0.08, 0.15],
      [0.055, 0.2],
      [0.001, 0.21]
    ],
    w / 2 - 0.2,
    h,
    -0.1,
    { color: '#c4c5c4', rough: 0.25, metal: 0.9 }
  );
};

const fridge: Maker = (k, i) => {
  const { w, h, d } = i;
  const steel: Look =
    i.variant % 2 ? { color: '#c4c6c6', rough: 0.36, metal: 0.85 } : { color: '#eeece7', rough: 0.35 };
  k.box(w, h - 0.03, d - 0.04, 0, 0.03, -0.02, { ...steel, r: 0.012 });
  const split = h * 0.36;
  k.box(w - 0.004, split - 0.04, 0.035, 0, 0.035, d / 2 - 0.022, { ...steel, r: 0.012 });
  k.box(w - 0.004, h - split - 0.01, 0.035, 0, split, d / 2 - 0.022, { ...steel, r: 0.012 });
  for (const [a, b] of [
    [split - 0.32, split - 0.06],
    [split + 0.06, split + 0.5]
  ])
    k.bar([-w / 2 + 0.05, a, d / 2 + 0.025], [-w / 2 + 0.05, b, d / 2 + 0.025], 0.009, STEEL);
  for (const [x, y, c] of [
    [0.1, h - 0.4, '#f1e9c9'],
    [0.02, h - 0.62, '#dfe8ee'],
    [0.18, h - 0.68, '#eec8b8']
  ] as const)
    k.box(0.09, 0.11, 0.002, x, y, d / 2 - 0.004, { color: c, rough: 0.9, r: 0.0005 });
};

const shopShelf: Maker = (k, i, s) => {
  const { w, h, d } = i;
  const { r } = s;
  const what = i.variant;
  const look = what === 2 ? { ...WHITE } : what === 3 ? { color: '#d9d8d3', rough: 0.5 } : s.wood;
  const cells = shelves(k, w, h, d, look, what === 1 ? 4 : 5, Math.max(1, Math.round(w / 0.95)));
  for (const { x0, wide, y0, high } of cells) {
    let x = x0 + 0.03;
    const end = x0 + wide - 0.04;
    if (what === 1) {
      // Folded clothes in piles.
      while (x + 0.24 < end) {
        const color = r.pick(['#d8cfc0', '#3a4552', '#8a9a8c', '#b5674a', '#25282c', '#e8e4da', '#6b7a8a']);
        const n = r.int(3, 7);
        for (let j = 0; j < n; j++)
          k.box(0.23, 0.034, 0.28, x + 0.12, y0 + j * 0.035, 0.02, { mat: 'fabric', color, r: 0.013 });
        x += 0.27;
      }
    } else if (what === 2) {
      while (x + 0.2 < end) {
        const wideBox = r.float(0.12, 0.24);
        const tall = r.float(0.12, high * 0.75);
        const color = r.pick(['#f1f0ec', '#26282b', '#e2e4e6', '#c9ccd0', s.style.accent]);
        const n = tall < high * 0.35 ? 2 : 1;
        for (let j = 0; j < n; j++)
          k.box(wideBox, tall, 0.2, x + wideBox / 2, y0 + j * (tall + 0.001), 0.03, {
            color,
            rough: 0.5,
            r: 0.002
          });
        k.box(wideBox * 0.5, tall * 0.3, 0.002, x + wideBox / 2, y0 + tall * 0.4, 0.132, {
          color: r.pick(['#4b5a68', '#b9bdc1', '#8f5a3a']),
          rough: 0.4,
          r: 0.0005
        });
        x += wideBox + r.float(0.02, 0.06);
      }
    } else {
      while (x + 0.08 < end) {
        const round = r.chance(0.5);
        const wideItem = r.float(0.065, 0.11);
        const tall = Math.min(high * 0.85, r.float(0.12, 0.27));
        const color = r.pick([
          '#a8382c',
          '#e0b03c',
          '#2f6a4c',
          '#f0ece2',
          '#31507a',
          '#d9772e',
          '#6d3b56',
          '#b9c7a0',
          '#efe3c0'
        ]);
        const n = Math.min(r.int(2, 5), Math.floor((end - x) / wideItem));
        for (let j = 0; j < n; j++) {
          const at = x + wideItem * (j + 0.5);
          if (round)
            k.cyl(wideItem / 2 - 0.003, wideItem / 2 - 0.003, tall, at, y0, d / 2 - 0.1, {
              color,
              rough: 0.35,
              sides: 14
            });
          else k.box(wideItem - 0.004, tall, 0.09, at, y0, d / 2 - 0.09, { color, rough: 0.6, r: 0.003 });
        }
        x += n * wideItem + 0.012;
      }
    }
    k.box(wide, 0.028, 0.004, x0 + wide / 2, y0 - 0.026, d / 2 + 0.0, {
      color: '#f3f1ec',
      rough: 0.5,
      r: 0.001
    });
  }
};

const clothesRail: Maker = (k, i, s) => {
  const { w, h, d } = i;
  for (const x of [-1, 1]) {
    k.bar([x * (w / 2 - 0.02), 0.03, 0], [x * (w / 2 - 0.02), h - 0.02, 0], 0.013, s.metal);
    k.bar(
      [x * (w / 2 - 0.02), 0.03, -d / 2 + 0.05],
      [x * (w / 2 - 0.02), 0.03, d / 2 - 0.05],
      0.013,
      s.metal
    );
  }
  k.bar([-w / 2 + 0.02, h - 0.02, 0], [w / 2 - 0.02, h - 0.02, 0], 0.013, s.metal);
  for (let x = -w / 2 + 0.12; x < w / 2 - 0.12; x += s.r.float(0.04, 0.075)) {
    const color = s.r.pick([
      '#d8cfc0',
      '#3a4552',
      '#8a9a8c',
      '#b5674a',
      '#25282c',
      '#e8e4da',
      '#6b7a8a',
      '#7a4a3a'
    ]);
    const long = s.r.float(0.62, 0.98);
    k.tube(
      [
        [x, h - 0.02, 0],
        [x, h + 0.02, 0.012],
        [x, h - 0.045, 0],
        [x, h - 0.09, 0]
      ],
      0.0025,
      STEEL
    );
    k.plate(
      [
        [-0.06, 0],
        [-0.21, -0.075],
        [-0.235, -0.3],
        [-0.19, -0.3],
        [-0.19, -long],
        [0.19, -long],
        [0.19, -0.3],
        [0.235, -0.3],
        [0.21, -0.075],
        [0.06, 0],
        [0, -0.03]
      ],
      0.028,
      x - 0.014,
      h - 0.08,
      0,
      { mat: 'fabric', color, ry: Math.PI / 2 }
    );
  }
};

const displayTable: Maker = (k, i, s) => {
  const { w, d, h } = i;
  const { r } = s;
  k.box(w, 0.035, d, 0, h - 0.035, 0, { ...s.wood, r: 0.008 });
  legs(k, w - 0.12, d - 0.12, h - 0.03, 0.028, s.wood);
  k.box(w - 0.14, 0.02, d - 0.14, 0, 0.18, 0, s.wood);
  for (let j = 0; j < 3; j++)
    k.box(0.34, 0.24, 0.46, (j - 1) * 0.44, 0.2, 0, {
      mat: 'fabric',
      color: r.pick(['#c2ad8a', '#a99474', '#8f8675']),
      r: 0.02
    });
  for (let a = 0; a < 5; a++)
    for (let b = 0; b < 2; b++) {
      const [x, z] = [(a - 2) * 0.27, (b - 0.5) * 0.32];
      if (i.variant === 0) {
        const n = r.int(2, 6);
        const color = r.pick(BOOKS);
        for (let j = 0; j < n; j++)
          k.box(0.15, 0.024, 0.21, x + r.float(-0.004, 0.004), h + j * 0.0245, z, {
            color,
            rough: 0.6,
            r: 0.002
          });
        k.box(0.09, 0.001, 0.05, x, h + n * 0.0245, z - 0.03, {
          color: r.pick(['#f0e9d8', '#d9c08a', '#1d1d1f']),
          rough: 0.6,
          r: 0.0004
        });
      } else if (i.variant === 2) {
        k.box(0.12, 0.012, 0.2, x, h, z, { ...WHITE, r: 0.004 });
        k.box(0.072, 0.008, 0.148, x, h + 0.05, z, {
          color: r.pick(['#1b1c1f', '#c9cdd2', '#e7e2d8', '#39485a']),
          rough: 0.2,
          rx: 0.45,
          r: 0.004
        });
        k.bar([x, h, z - 0.03], [x, h + 0.05, z - 0.02], 0.01, STEEL);
      } else {
        const color = r.pick(['#a8382c', '#e0b03c', '#7f9a3c', '#d9772e', '#8a4a2e']);
        k.box(0.24, 0.07, 0.28, x, h, z, { mat: 'wood', color: '#b99466', r: 0.004 });
        for (let j = 0; j < 9; j++)
          k.ball(0.04, x + ((j % 3) - 1) * 0.074, h + 0.085, z + (Math.floor(j / 3) - 1) * 0.082, {
            color,
            rough: 0.35,
            sides: 10
          });
      }
    }
};

const wineShelf: Maker = (k, i, s) => {
  const { w, h, d } = i;
  const { r } = s;
  for (const { x0, wide, y0, high } of shelves(k, w, h, d, s.wood, 5, 2)) {
    if (y0 < 0.5) {
      k.box(wide - 0.02, high - 0.01, 0.018, x0 + wide / 2, y0, d / 2 - 0.02, { ...s.wood, turn: true });
      continue;
    }
    if (r.chance(0.3)) {
      for (let j = 0; j < 7; j++)
        glass(k, x0 + 0.08 + (j * (wide - 0.14)) / 6, y0, r.float(-0.05, 0.06), 0.17);
      continue;
    }
    for (let x = x0 + 0.06; x < x0 + wide - 0.05; x += r.float(0.082, 0.1))
      bottle(
        k,
        x,
        y0,
        r.float(-0.04, 0.05),
        r.pick(['#1e2f22', '#2a1a16', '#5a3c1c', '#c9d3c4', '#1b1c1e', '#7c5a24'])
      );
  }
  k.box(w - 0.06, 0.01, 0.02, 0, h - 0.035, d / 2 - 0.03, { mat: 'glow', color: '#ffcf8e', rough: 1.3 });
  s.lamp(0, h * 0.62, d / 2 + 0.12, 1.1, 2.6);
};

export function bottle(k: Kit, x: number, y: number, z: number, color: string, h = 0.29): void {
  k.lathe(
    [
      [0.035, 0],
      [0.037, 0.01],
      [0.037, h * 0.6],
      [0.03, h * 0.7],
      [0.0135, h * 0.78],
      [0.0135, h * 0.97],
      [0.0155, h * 0.97],
      [0.0155, h],
      [0.001, h]
    ],
    x,
    y,
    z,
    { color, rough: 0.12, sides: 14 }
  );
  k.cyl(0.0375, 0.0375, h * 0.27, x, y + h * 0.18, z, {
    color: '#ece5d2',
    rough: 0.8,
    sides: 14,
    open: true
  });
}

export function glass(k: Kit, x: number, y: number, z: number, h: number): void {
  k.lathe(
    [
      [0.032, 0],
      [0.03, 0.004],
      [0.004, 0.008],
      [0.004, h * 0.45],
      [0.02, h * 0.52],
      [0.036, h * 0.72],
      [0.03, h]
    ],
    x,
    y,
    z,
    { mat: 'glass', color: '#eef3f3', rough: 0.03, sides: 14 }
  );
}

const keyRack: Maker = (k, i, s) => {
  const { w, h, d } = i;
  const cells = shelves(k, w, h, d, s.wood, 4, 8);
  for (const { x0, wide, y0, high } of cells) {
    const x = x0 + wide / 2;
    if (s.r.chance(0.75)) {
      k.ball(0.011, x, y0 + high * 0.72, d / 2 - 0.005, { ...BRASS, sides: 8 });
      k.box(0.022, 0.06, 0.006, x, y0 + high * 0.28, d / 2 - 0.004, { ...BRASS, r: 0.003 });
    }
    if (s.r.chance(0.3)) k.box(wide - 0.04, 0.09, 0.004, x, y0, 0, { ...PAPER, rx: -0.25 });
  }
};

const coatRack: Maker = (k, i, s) => {
  k.bar([0, 0, 0], [0, i.h - 0.03, 0], 0.016, s.wood);
  for (let j = 0; j < 4; j++) {
    const a = (j * Math.PI) / 2 + 0.4;
    k.bar([Math.cos(a) * 0.18, 0, Math.sin(a) * 0.18], [0, 0.18, 0], 0.012, s.wood);
    k.tube(
      [
        [0, i.h - 0.12, 0],
        [Math.cos(a) * 0.09, i.h - 0.1, Math.sin(a) * 0.09],
        [Math.cos(a) * 0.15, i.h - 0.02, Math.sin(a) * 0.15]
      ],
      0.009,
      s.wood
    );
  }
  if (i.variant % 4) {
    const color = s.r.pick(['#4a4f45', '#8a7355', '#2b3440', '#6d4038']);
    k.plate(
      [
        [-0.05, 0],
        [-0.17, -0.1],
        [-0.19, -0.62],
        [-0.15, -0.64],
        [-0.15, -0.95],
        [0.15, -0.95],
        [0.15, -0.64],
        [0.19, -0.62],
        [0.17, -0.1],
        [0.05, 0]
      ],
      0.07,
      0.0,
      i.h - 0.08,
      0.12,
      { mat: 'fabric', color, ry: 0.7 }
    );
    k.tube(
      [
        [-0.12, i.h - 0.1, -0.1],
        [-0.15, i.h - 0.45, -0.13],
        [-0.14, i.h - 0.75, -0.12]
      ],
      0.028,
      { mat: 'fabric', color: s.style.accent }
    );
  }
};

const shoes: Maker = (k, _i, s) => {
  const color = s.r.pick(['#e8e6e1', '#2a2826', '#7a5a3f']);
  for (const x of [-0.07, 0.07]) {
    k.box(0.088, 0.022, 0.26, x, 0, 0, { color: '#efeeea', rough: 0.7, r: 0.01, ry: x * 0.8 });
    k.cushion(0.084, 0.07, 0.25, x, 0.018, 0, { mat: 'solid', color, rough: 0.7, ry: x * 0.8 });
  }
};

const brochures: Maker = (k, i, s) => {
  const { w, h, d } = i;
  k.box(w, 0.03, d, 0, 0, 0, s.metal);
  k.box(w - 0.04, h - 0.03, 0.02, 0, 0.03, -0.06, { ...s.metal, rx: -0.09 });
  for (let r = 0; r < 4; r++)
    for (let c = 0; c < 3; c++)
      k.box(0.12, 0.21, 0.018, (c - 1) * 0.152, 0.22 + r * 0.32, 0.02 - r * 0.028, {
        color: s.r.pick(['#2b4a6b', '#e9e4d8', '#b9543c', '#4f6f5a', '#d9b25a']),
        rough: 0.4,
        rx: -0.2,
        r: 0.002
      });
};

export const STORAGE: Record<string, Maker> = {
  bookcase,
  credenza,
  filing,
  wallShelf,
  wallCabinet,
  kitchen,
  fridge,
  shopShelf,
  clothesRail,
  displayTable,
  wineShelf,
  keyRack,
  coatRack,
  shoes,
  brochures
};
