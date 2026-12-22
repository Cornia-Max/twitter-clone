import { BLACK, BRASS, CHROME, PAPER, STEEL, WHITE } from './make';
import type { Kit, Look } from '../kit';
import type { Maker, Workshop } from './make';

/** Counters, boards, screens and machines of offices, shops and halls. */

const counter: Maker = (k, i, s) => {
  const { w, d, h } = i;
  const front: Look =
    i.tint === s.style.wood
      ? s.wood
      : i.tint === s.style.stone
        ? { mat: 'marble', color: s.style.stone }
        : { color: i.tint ?? '#d9d4c8', rough: 0.55 };
  const slab: Look = [
    s.wood,
    { mat: 'marble', color: '#e8e3da' },
    { mat: 'terrazzo', color: s.style.stone },
    s.wood,
    { mat: 'concrete', color: '#b5b2ab' }
  ][i.variant % 5] as Look;
  const deep = d - 0.1;
  k.box(w - 0.06, 0.08, deep - 0.06, 0, 0, -0.04, BLACK);
  k.box(w - 0.02, h - 0.12, deep, 0, 0.08, -0.04, { ...front, r: 0.005 });
  k.box(w + 0.02, 0.042, d, 0, h - 0.042, 0, { ...slab, r: 0.007 });
  const z = -0.04 + deep / 2;
  if (i.variant % 5 === 0 || i.variant % 5 === 3) {
    const n = Math.round(w / 0.055);
    for (let j = 0; j < n; j++)
      k.box(0.032, h - 0.13, 0.022, ((j + 0.5) / n - 0.5) * (w - 0.04), 0.085, z + 0.01, {
        ...(i.variant % 5 ? front : s.wood),
        r: 0.006,
        turn: false
      });
  } else if (i.variant % 5 === 1) {
    const n = Math.round(w / 0.62);
    for (let j = 0; j < n; j++) {
      const x = ((j + 0.5) / n - 0.5) * (w - 0.04);
      const wide = (w - 0.04) / n - 0.1;
      for (const y of [0.16, h - 0.2]) k.box(wide, 0.02, 0.012, x, y, z + 0.005, { ...front, r: 0.005 });
      for (const q of [-1, 1])
        k.box(0.02, h - 0.36, 0.012, x + (q * wide) / 2, 0.17, z + 0.005, { ...front, r: 0.005 });
    }
  } else if (i.variant % 5 === 2)
    k.box(w - 0.04, h - 0.2, 0.012, 0, 0.1, z + 0.004, { mat: 'wallTiles', color: i.tint ?? '#d9d4c8' });
  k.box(w - 0.1, 0.01, 0.012, 0, 0.085, z + 0.024, { mat: 'glow', color: '#ffd9a6', rough: 0.5 });
  // The working side: shelves.
  k.box(w - 0.1, 0.02, 0.05, 0, h * 0.5, -d / 2 + 0.06, s.wood);
};

const backCounter: Maker = (k, i, s) => {
  const { w, d, h } = i;
  k.box(w - 0.04, 0.08, d - 0.08, 0, 0, -0.03, BLACK);
  k.box(w, h - 0.12, d - 0.03, 0, 0.08, -0.015, { ...s.wood, r: 0.004 });
  const n = Math.round(w / 0.55);
  for (let j = 0; j < n; j++) {
    const x = ((j + 0.5) / n - 0.5) * w;
    k.box(w / n - 0.008, h - 0.14, 0.016, x, 0.09, d / 2 - 0.026, { ...s.wood, turn: true, r: 0.004 });
    k.box(0.012, 0.13, 0.02, x + w / n / 2 - 0.05, h - 0.3, d / 2 - 0.01, s.metal);
  }
  k.box(w + 0.01, 0.036, d, 0, h - 0.036, 0, { color: '#c9cac8', metal: 0.9, rough: 0.36, r: 0.004 });
  k.box(w, 0.5, 0.012, 0, h, -d / 2 + 0.006, { mat: 'wallTiles', color: '#ece8df' });
  // A shelf with cups and jars over the machine.
  k.box(w * 0.9, 0.03, 0.2, 0, h + 0.62, -d / 2 + 0.11, s.wood);
  for (let j = 0, x = -w * 0.42; x < w * 0.42; j++, x += 0.105) {
    if (j % 5 === 4)
      k.cyl(0.04, 0.04, 0.15, x, h + 0.65, -d / 2 + 0.1, {
        color: s.r.pick(['#3d2314', '#c9a878', '#e6ddc8', '#6d4224']),
        rough: 0.6
      });
    else if (s.r.chance(0.7))
      k.lathe(
        [
          [0.024, 0],
          [0.036, 0.01],
          [0.038, 0.07],
          [0.035, 0.07],
          [0.001, 0.06]
        ],
        x,
        h + 0.65,
        -d / 2 + 0.1,
        { color: s.r.pick(['#efebe3', '#e2d9c8', s.style.accent]), rough: 0.3, sides: 14 }
      );
  }
};

/** Lines and strokes of chalk or marker nobody can read from here. */
function scribble(k: Kit, s: Workshop, w: number, h: number, z: number, colors: string[], y0 = 0): void {
  const { r } = s;
  const cols = Math.max(1, Math.round(w / 0.55));
  for (let c = 0; c < cols; c++) {
    const x0 = -w / 2 + (c * w) / cols + 0.05;
    const wide = w / cols - 0.1;
    let y = y0 + h - 0.09;
    k.box(wide * 0.6, 0.018, 0.001, x0 + wide * 0.3, y, z, { color: colors[0], rough: 0.95, r: 0.0003 });
    y -= 0.055;
    while (y > y0 + 0.05) {
      const long = wide * r.float(0.35, 0.62);
      for (let x = 0; x < long;) {
        const word = r.float(0.02, 0.07);
        k.box(word, 0.0075, 0.001, x0 + x + word / 2, y, z, {
          color: r.pick(colors),
          rough: 0.95,
          r: 0.0003
        });
        x += word + 0.012;
      }
      if (r.chance(0.8))
        k.box(0.035, 0.0075, 0.001, x0 + wide - 0.02, y, z, { color: colors[0], rough: 0.95, r: 0.0003 });
      y -= r.pick([0.032, 0.032, 0.055]);
    }
  }
}

const menuBoard: Maker = (k, i, s) => {
  k.box(i.w, i.h, 0.02, 0, 0, 0, { ...s.wood, r: 0.004 });
  k.box(i.w - 0.05, i.h - 0.05, 0.006, 0, 0.025, 0.01, { color: '#22262a', rough: 0.85 });
  scribble(k, s, i.w - 0.08, i.h - 0.05, 0.0138, ['#f0ede4', '#e9e4d6', '#d9b36a'], 0.025);
};

const sandwichBoard: Maker = (k, i, s) => {
  for (const q of [-1, 1])
    k.within(
      0,
      0,
      q * 0.14,
      q < 0 ? Math.PI : 0,
      () => {
        k.box(i.w, i.h, 0.02, 0, 0, 0, { ...s.wood, r: 0.004 });
        k.box(i.w - 0.07, i.h - 0.16, 0.006, 0, 0.11, 0.009, { color: '#22262a', rough: 0.85 });
        if (q > 0) scribble(k, s, i.w - 0.1, i.h - 0.18, 0.0125, ['#f0ede4', '#d9b36a'], 0.12);
      },
      -0.17
    );
};

const whiteboard: Maker = (k, i, s) => {
  const { w, h } = i;
  k.box(w, h, 0.022, 0, 0, 0, { color: '#c9cbcc', metal: 0.7, rough: 0.35, r: 0.004 });
  k.box(w - 0.04, h - 0.04, 0.004, 0, 0.02, 0.011, { color: '#f6f6f4', rough: 0.16 });
  k.box(w * 0.55, 0.014, 0.06, 0, -0.012, 0.035, { color: '#c9cbcc', metal: 0.7, rough: 0.35 });
  for (const [j, c] of ['#1f3f8a', '#a8322a', '#1e6b43'].entries())
    k.bar([-0.2 + j * 0.15, 0.01, 0.04], [-0.08 + j * 0.15, 0.01, 0.045], 0.007, { color: c, rough: 0.4 });
  // Boxes and arrows of somebody's idea.
  const z = 0.0135;
  const line = (x1: number, y1: number, x2: number, y2: number, color: string): void => {
    const long = Math.hypot(x2 - x1, y2 - y1);
    k.box(long, 0.007, 0.0008, (x1 + x2) / 2, (y1 + y2) / 2 - 0.0035, z, {
      color,
      rough: 0.6,
      rz: Math.atan2(y2 - y1, x2 - x1),
      r: 0.0002
    });
  };
  const { r } = s;
  const spots = Array.from(
    { length: r.int(3, 5) },
    (_, j) => [-w / 2 + 0.3 + j * ((w - 0.5) / 4.2), h * r.float(0.35, 0.72)] as const
  );
  for (const [j, [x, y]] of spots.entries()) {
    const [a, b] = [r.float(0.11, 0.15), r.float(0.06, 0.09)];
    const color = r.pick(['#1f3f8a', '#26282c', '#1f3f8a']);
    line(x - a, y - b, x + a, y - b, color);
    line(x - a, y + b, x + a, y + b, color);
    line(x - a, y - b, x - a, y + b, color);
    line(x + a, y - b, x + a, y + b, color);
    line(x - a * 0.6, y, x + a * 0.6, y, '#4a4c50');
    if (j) line(spots[j - 1][0] + 0.15, spots[j - 1][1], x - a, y, '#a8322a');
  }
  for (let j = 0; j < 5; j++)
    line(-w / 2 + 0.16, 0.2 - j * 0.026, -w / 2 + 0.16 + r.float(0.15, 0.5), 0.2 - j * 0.026, '#4a4c50');
};

const noticeBoard: Maker = (k, i, s) => {
  k.box(i.w, i.h, 0.02, 0, 0, 0, { ...s.wood, r: 0.004 });
  k.box(i.w - 0.05, i.h - 0.05, 0.006, 0, 0.025, 0.01, { mat: 'carpet', color: '#b98f5e' });
  for (let a = 0; a < 5; a++)
    for (let b = 0; b < 3; b++) {
      if (s.r.chance(0.2)) continue;
      const [x, y] = [(a - 2) * 0.235 + s.r.float(-0.02, 0.02), 0.07 + b * 0.29];
      const color = s.r.pick(['#f4f2ec', '#f4f2ec', '#efe6b8', '#dbe6ee', '#eed6ce']);
      const turn = s.r.float(-0.05, 0.05);
      k.box(0.15, 0.21, 0.001, x, y, 0.0145, { color, rough: 0.9, rz: turn, r: 0.0003 });
      for (let j = 0; j < 6; j++)
        k.box(s.r.float(0.06, 0.12), 0.005, 0.0004, x - 0.005, y + 0.16 - j * 0.022, 0.0155, {
          color: '#77787c',
          rough: 0.9,
          rz: turn,
          r: 0.0001
        });
      k.ball(0.006, x, y + 0.195, 0.017, {
        color: s.r.pick(['#b5342a', '#2a5a8a', '#d9a62e']),
        rough: 0.35,
        sides: 8
      });
    }
};

const screen: Maker = (k, i, s) => {
  k.box(i.w, i.h, 0.035, 0, 0, 0, { ...BLACK, r: 0.006 });
  k.card(i.w - 0.02, i.h - 0.03, 0, i.h / 2 + 0.004, 0.0185, {
    mat: 'screen',
    color: `rgb(${s.r.int(10, 240)},${s.r.chance(0.5) ? 230 : 10},230)`,
    rough: 0.22
  });
  s.lamp(0, i.h / 2, 0.3, 0.55, 3, 0);
};

const projectorScreen: Maker = (k, i, s) => {
  k.box(i.w + 0.1, 0.08, 0.08, 0, i.h - 0.04, 0, { ...WHITE, r: 0.01 });
  k.box(i.w, i.h - 0.03, 0.006, 0, 0, 0, { ...BLACK, r: 0.001 });
  k.card(i.w - 0.08, i.h - 0.14, 0, i.h / 2 - 0.01, 0.0045, {
    mat: 'screen',
    color: `rgb(${s.r.int(10, 240)},240,230)`,
    rough: 0.8
  });
  k.box(i.w, 0.025, 0.02, 0, -0.012, 0, BLACK);
  s.lamp(0, i.h / 2, 0.5, 1.6, 4.5, 0);
};

const pictures: Maker = (k, i, s) => {
  const n = i.w > 0.95 ? s.r.int(1, 3) : 1;
  const frame = s.r.pick<Look>([s.wood, BLACK, WHITE, s.wood]);
  for (let j = 0; j < n; j++) {
    const w = i.w / n - 0.05;
    const x = ((j + 0.5) / n - 0.5) * i.w;
    k.box(w, i.h, 0.022, x, 0, 0, { ...frame, r: 0.004 });
    k.box(w - 0.035, i.h - 0.035, 0.002, x, 0.0175, 0.011, { color: '#f3efe6', rough: 0.85 });
    painting(
      k,
      s,
      x,
      0.0175 + (i.h - 0.035) / 2,
      w - 0.035 - (w > 0.4 ? 0.14 : 0.08),
      i.h - 0.035 - (w > 0.4 ? 0.14 : 0.08)
    );
  }
};

/** Quiet abstract prints: fields, arcs, horizons. */
function painting(k: Kit, s: Workshop, x: number, y: number, w: number, h: number): void {
  const { r } = s;
  const tones = r.pick([
    ['#e3d5bd', '#b56b4a', '#3f5159', '#d9a860'],
    ['#dfe3e0', '#6d8791', '#24343f', '#c9b28a'],
    ['#ece3d2', '#7d8a68', '#3a4a3c', '#c98a5c'],
    ['#e9e2d6', '#1f2326', '#b0a28c', '#8a3f34']
  ]);
  const flat = (wide: number, high: number, dx: number, low: number, color: string, z: number): Kit =>
    k.box(wide, high, 0.0008, x + dx, y - h / 2 + low, z, { color, rough: 0.9, r: 0.0002 });
  flat(w, h, 0, 0, tones[0], 0.0132);
  if (r.chance(0.5)) {
    const line = r.float(0.3, 0.55) * h;
    flat(w, line, 0, 0, tones[1], 0.0142);
    flat(w, line * r.float(0.35, 0.7), 0, 0, tones[2], 0.0152);
    k.cyl(
      Math.min(w, h) * 0.13,
      Math.min(w, h) * 0.13,
      0.001,
      x + w * r.float(-0.25, 0.25),
      y + h * 0.18,
      0.0145,
      { color: tones[3], rough: 0.9, rx: Math.PI / 2, sides: 40, r: 0.0002 }
    );
  } else {
    const n = r.int(2, 4);
    for (let j = 0; j < n; j++)
      flat(
        w * r.float(0.2, 0.42),
        h * r.float(0.3, 0.75),
        w * r.float(-0.26, 0.26),
        h * r.float(0.04, 0.22),
        tones[1 + (j % 3)],
        0.0142 + j * 0.0009
      );
  }
}

const certificates: Maker = (k, i, s) => {
  for (let j = 0; j < 2; j++) {
    const y = j * (i.h / 2) + 0.02;
    k.box(i.w * 0.86, i.h / 2 - 0.05, 0.02, 0, y, 0, { ...s.wood, r: 0.004 });
    k.box(i.w * 0.86 - 0.04, i.h / 2 - 0.09, 0.002, 0, y + 0.02, 0.01, { color: '#f3ecd8', rough: 0.85 });
    for (let q = 0; q < 6; q++)
      k.box(
        (q ? 0.2 : 0.26) - (q === 5 ? 0.08 : 0),
        q ? 0.005 : 0.014,
        0.0006,
        0,
        y + i.h / 2 - 0.13 - q * 0.027,
        0.0118,
        { color: '#5a5348', rough: 0.9, r: 0.0001 }
      );
    k.cyl(0.02, 0.02, 0.002, 0.11, y + 0.065, 0.0115, { color: '#a8322a', rough: 0.5, rx: Math.PI / 2 });
  }
};

const acousticScreen: Maker = (k, i, s) => k.box(i.w, i.h, i.d, 0, 0, 0, { ...s.cloth2, r: 0.008 });

const flipchart: Maker = (k, i, s) => {
  const { h } = i;
  for (const x of [-1, 1]) k.bar([x * 0.32, 0, 0.12], [x * 0.2, h, -0.05], 0.011, STEEL);
  k.bar([0, 0, -0.28], [0, h - 0.1, -0.06], 0.011, STEEL);
  k.within(
    0,
    h - 0.98,
    0.02,
    0,
    () => {
      k.box(0.68, 0.98, 0.012, 0, 0, 0, { ...WHITE, r: 0.004 });
      k.box(0.64, 0.86, 0.012, 0, 0.07, 0.01, { ...PAPER, r: 0.001 });
      scribble(k, s, 0.56, 0.78, 0.0168, ['#1f3f8a', '#26282c'], 0.1);
    },
    -0.13
  );
};

const lectern: Maker = (k, i, s) => {
  const { w, d, h } = i;
  k.box(w - 0.12, 0.04, d - 0.06, 0, 0, 0, { ...s.wood, r: 0.008 });
  k.box(w - 0.2, h - 0.12, d - 0.2, 0, 0.04, 0, { ...s.wood, turn: true, r: 0.006 });
  k.box(w, 0.03, d, 0, h - 0.07, 0, { ...s.wood, r: 0.008, rx: -0.2 });
  k.box(w - 0.04, 0.03, 0.02, 0, h - 0.11, -d / 2 + 0.03, s.wood);
  k.box(0.21, 0.004, 0.29, -0.02, h - 0.036, -0.01, { ...PAPER, rx: -0.2, r: 0.001 });
  if (i.variant !== 1) {
    k.tube(
      [
        [0.18, h - 0.04, 0.12],
        [0.18, h + 0.12, 0.13],
        [0.12, h + 0.21, 0.04],
        [0.09, h + 0.22, -0.02]
      ],
      0.004,
      BLACK
    );
    k.ball(0.014, 0.085, h + 0.222, -0.03, { ...BLACK, sides: 10 });
  } else s.lamp(0, h + 0.2, 0, 0.3, 1.4);
};

const queuePost: Maker = (k, i) => {
  k.cyl(0.03, 0.15, 0.03, 0, 0, 0, { ...CHROME, sides: 32 });
  k.cyl(0.024, 0.024, i.h - 0.04, 0, 0.02, 0, CHROME);
  k.cyl(0.032, 0.032, 0.06, 0, i.h - 0.06, 0, BLACK);
  // The belt runs to the neighbour.
  k.box(1.02, 0.045, 0.002, 0.52, i.h - 0.052, 0, { mat: 'fabric', color: '#27344a', r: 0.0008 });
};

const glassScreen: Maker = (k, i) => {
  k.card(i.w - 0.06, i.h - 0.1, 0, i.h / 2, 0, { mat: 'glass', color: '#dce7e8', rough: 0.05 });
  k.box(i.w - 0.06, 0.3, 0.002, 0, 0.95, 0, { mat: 'glass', color: '#ffffff', rough: 0.9 });
  k.box(i.w, 0.05, 0.05, 0, 0, 0, STEEL);
  k.box(i.w, 0.03, 0.04, 0, i.h - 0.03, 0, STEEL);
  for (const x of [-1, 1]) k.box(0.04, i.h, 0.04, x * (i.w / 2 - 0.02), 0, 0, STEEL);
};

const tellerCounter: Maker = (k, i, s) => {
  const { w, d, h } = i;
  counter(k, { ...i, variant: i.variant * 5 + 1, d: d - 0.02 }, s);
  // Glass up to head height, a cut-out to talk and pay through.
  const top = h + 0.95;
  for (let j = 0; j <= 2; j++)
    k.box(0.035, top - h, 0.05, (j - 1) * (w / 2 - 0.02), h, 0.08, { ...STEEL, r: 0.004 });
  k.box(w, 0.04, 0.06, 0, top - 0.04, 0.08, { ...STEEL, r: 0.004 });
  for (let j = 0; j < 2; j++) {
    const x = (j - 0.5) * (w / 2);
    k.card(w / 2 - 0.05, top - h - 0.2, x, h + 0.16 + (top - h - 0.2) / 2, 0.08, {
      mat: 'glass',
      color: '#dfe9e9',
      rough: 0.04
    });
    k.box(0.36, 0.012, 0.3, x, h + 0.001, 0.08, { ...STEEL, r: 0.004 });
    k.box(0.32, 0.12, 0.012, x, top - 0.18, 0.1, { color: s.style.accent, rough: 0.4 });
    k.box(0.46, 0.3, 0.02, x + 0.42, h, -0.22, { ...BLACK, r: 0.006, ry: Math.PI - 0.4 });
  }
};

const signBand: Maker = (k, i, s) => {
  k.box(i.w, i.h, 0.03, 0, 0, 0, { color: s.style.accent, rough: 0.35, r: 0.006 });
  const n = 7;
  for (let j = 0; j < n; j++)
    k.box(0.13, 0.13, 0.012, (j - (n - 1) / 2) * 0.2, i.h / 2 - 0.065, 0.02, {
      mat: 'glow',
      color: '#fff3dc',
      rough: 0.9,
      r: 0.02
    });
};

const atm: Maker = (k, i, s) => {
  const { w, d, h } = i;
  k.box(w, h, d, 0, 0, 0, { color: '#d9dbdb', rough: 0.4, r: 0.02 });
  k.box(w - 0.08, 0.5, 0.02, 0, h - 0.6, d / 2 - 0.004, { ...BLACK, r: 0.01 });
  k.card(0.36, 0.26, -0.05, h - 0.32, d / 2 + 0.008, { mat: 'screen', color: 'rgb(90,20,20)', rough: 0.2 });
  k.box(w - 0.1, 0.03, 0.22, 0, h - 0.7, d / 2 - 0.05, { ...STEEL, r: 0.006 });
  for (let a = 0; a < 3; a++)
    for (let b = 0; b < 4; b++)
      k.box(0.026, 0.008, 0.02, (a - 1) * 0.036, h - 0.67, d / 2 - 0.02 + (b - 1.5) * 0.027, {
        ...STEEL,
        r: 0.003
      });
  k.box(0.1, 0.02, 0.02, 0.24, h - 0.36, d / 2 + 0.006, { mat: 'glow', color: '#7fc8a0', rough: 0.9 });
  k.box(0.3, 0.02, 0.02, 0, h - 0.78, d / 2, BLACK);
  k.box(w, 0.16, 0.02, 0, h - 0.17, d / 2 + 0.004, { color: s.style.accent, rough: 0.35, r: 0.006 });
  // The bank's colour runs all the way round; behind it the door to the safe, with lock and vents.
  k.box(w + 0.006, 0.05, d + 0.006, 0, h - 0.21, 0, { color: s.style.accent, rough: 0.35, r: 0.003 });
  k.box(w - 0.1, h * 0.56, 0.012, 0, 0.1, -d / 2 - 0.004, { color: '#cfd1d1', rough: 0.45, r: 0.005 });
  for (const y of [0.22, h * 0.56 - 0.06])
    k.box(0.02, 0.09, 0.022, w / 2 - 0.05, y, -d / 2 - 0.008, { ...STEEL, r: 0.004 });
  k.cyl(0.02, 0.02, 0.018, -w / 2 + 0.13, h * 0.34, -d / 2 - 0.019, { ...STEEL, rx: Math.PI / 2 });
  for (let q = 0; q < 7; q++)
    k.box(w - 0.3, 0.012, 0.008, 0, h * 0.56 + 0.16 + q * 0.034, -d / 2 - 0.003, { ...BLACK, r: 0.002 });
};

const serviceDesk: Maker = (k, i, s) => {
  const { w, d, h } = i;
  k.box(w, 0.032, d, 0, h - 0.032, 0, { ...s.wood, r: 0.006 });
  k.box(w - 0.06, h - 0.1, 0.022, 0, 0.06, 0.1, { color: '#e7e5df', rough: 0.5 });
  for (const x of [-1, 1]) {
    k.box(0.03, h + 0.55, d, x * (w / 2 - 0.016), 0, 0, { ...s.wood, turn: true, r: 0.005 });
  }
  k.card(w - 0.5, 0.55, 0.12, h + 0.36, 0.12, { mat: 'glass', color: '#e2ebeb', rough: 0.04 });
  k.bar([-w / 2 + 0.36, h, 0.12], [-w / 2 + 0.36, h + 0.62, 0.12], 0.01, STEEL);
  // The number of the counter on a sign above it.
  k.bar([-w / 2 + 0.36, h + 0.6, 0.12], [-w / 2 + 0.36, 1.95, 0.12], 0.01, STEEL);
  k.box(0.34, 0.34, 0.05, -w / 2 + 0.36, 1.92, 0.12, { color: i.tint ?? '#41606e', rough: 0.35, r: 0.008 });
  digits(k, i.text ?? '1', -w / 2 + 0.36, 1.975, 0.148, 0.22, { mat: 'glow', color: '#ffffff', rough: 0.95 });
};

const SEGMENTS: Record<string, string> = {
  '0': 'abcdef',
  '1': 'bc',
  '2': 'abged',
  '3': 'abgcd',
  '4': 'fgbc',
  '5': 'afgcd',
  '6': 'afgedc',
  '7': 'abc',
  '8': 'abcdefg',
  '9': 'abcdfg',
  A: 'abcefg',
  B: 'cdefg',
  C: 'adef',
  D: 'bcdeg'
};

/** Numbers and letters out of strokes, as on departure boards. Middle at x, standing on y. */
export function digits(k: Kit, text: string, x: number, y: number, z: number, h: number, look: Look): void {
  const w = h * 0.52;
  const t = h * 0.13;
  const pitch = w * 1.35;
  for (const [j, c] of [...text].entries()) {
    const at = x + (j - (text.length - 1) / 2) * pitch;
    const bar = (wide: number, high: number, dx: number, low: number): Kit =>
      k.box(wide, high, 0.004, at + dx, y + low, z, { ...look, r: 0.001 });
    for (const segment of SEGMENTS[c] ?? '') {
      if (segment === 'a') bar(w, t, 0, h - t);
      if (segment === 'g') bar(w, t, 0, h / 2 - t / 2);
      if (segment === 'd') bar(w, t, 0, 0);
      if (segment === 'f') bar(t, h / 2, -w / 2 + t / 2, h / 2);
      if (segment === 'b') bar(t, h / 2, w / 2 - t / 2, h / 2);
      if (segment === 'e') bar(t, h / 2, -w / 2 + t / 2, 0);
      if (segment === 'c') bar(t, h / 2, w / 2 - t / 2, 0);
    }
  }
}

const numberDisplay: Maker = (k, i, s) => {
  k.box(i.w, i.h, i.d, 0, 0, 0, { ...BLACK, r: 0.01 });
  digits(k, String(s.r.int(100, 799)), -0.18, 0.07, i.d / 2 + 0.002, 0.22, {
    mat: 'glow',
    color: '#ff7a4a',
    rough: 1.5
  });
  digits(k, String(s.r.int(1, 3)), 0.36, 0.07, i.d / 2 + 0.002, 0.22, {
    mat: 'glow',
    color: '#ff7a4a',
    rough: 1.5
  });
};

const ticketMachine: Maker = (k, i, s) => {
  k.cyl(0.03, 0.03, 1.0, 0, 0, 0, STEEL);
  k.cyl(0.05, 0.18, 0.02, 0, 0, 0, { ...STEEL, sides: 32 });
  k.box(0.3, 0.38, 0.16, 0, 0.96, 0, { color: s.style.accent, rough: 0.4, r: 0.015 });
  k.card(0.2, 0.14, 0, 1.22, 0.082, { mat: 'screen', color: 'rgb(60,20,20)', rough: 0.2 });
  k.box(0.1, 0.012, 0.01, 0, 1.08, 0.08, BLACK);
  k.box(0.07, 0.06, 0.001, 0, 1.025, 0.085, { ...PAPER, r: 0.0003 });
};

const stagePlatform: Maker = (k, i) => {
  k.box(i.w, 0.04, i.d, 0, i.h - 0.04, 0, { mat: 'planks', color: '#4a3a30', r: 0.004 });
  k.box(i.w - 0.03, i.h - 0.04, i.d - 0.02, 0, 0, -0.01, { color: '#1e1f21', rough: 0.85 });
  k.box(i.w - 0.02, 0.01, 0.01, 0, i.h - 0.06, i.d / 2 - 0.004, {
    mat: 'glow',
    color: '#ffd9a6',
    rough: 0.55
  });
  // A step up at the side.
  k.box(0.9, 0.16, 0.32, -i.w / 2 + 0.9, 0, i.d / 2 + 0.16, { mat: 'planks', color: '#4a3a30' });
};

const speaker: Maker = (k, i) => {
  k.bar([0, 0, 0], [0, 1.0, 0], 0.018, BLACK);
  for (let j = 0; j < 3; j++)
    k.bar([Math.cos(j * 2.094) * 0.24, 0, Math.sin(j * 2.094) * 0.24], [0, 0.45, 0], 0.01, BLACK);
  k.box(0.34, i.h - 0.95, 0.32, 0, 0.95, 0, { color: '#1a1b1d', rough: 0.75, r: 0.015 });
  k.cyl(0.13, 0.13, 0.01, 0, 1.18, 0.162, { color: '#2b2d2f', rough: 0.9, rx: Math.PI / 2, sides: 32 });
  k.cyl(0.055, 0.055, 0.01, 0, 1.55, 0.162, { color: '#2b2d2f', rough: 0.9, rx: Math.PI / 2, sides: 28 });
};

const camera: Maker = (k, i) => {
  for (let j = 0; j < 3; j++)
    k.bar(
      [Math.cos(j * 2.094 + 0.5) * 0.28, 0, Math.sin(j * 2.094 + 0.5) * 0.28],
      [0, i.h - 0.24, 0],
      0.013,
      BLACK
    );
  k.box(0.13, 0.14, 0.24, 0, i.h - 0.2, 0, { ...BLACK, r: 0.012 });
  k.cyl(0.045, 0.045, 0.14, 0, i.h - 0.13, 0.18, { ...BLACK, rx: Math.PI / 2 });
  k.cyl(0.04, 0.04, 0.003, 0, i.h - 0.13, 0.255, { color: '#2a3550', rough: 0.05, rx: Math.PI / 2 });
  k.box(0.12, 0.08, 0.01, -0.1, i.h - 0.14, -0.06, { ...BLACK, ry: 0.4 });
  k.box(0.008, 0.008, 0.004, 0.04, i.h - 0.08, 0.122, { mat: 'glow', color: '#ff4a3a', rough: 2.2 });
};

const truss: Maker = (k, i, s) => {
  const { w, h } = i;
  const look: Look = { color: '#b9bbbc', metal: 1, rough: 0.35 };
  for (const y of [0, h])
    for (const z of [-1, 1]) k.bar([-w / 2, y, (z * h) / 2], [w / 2, y, (z * h) / 2], 0.02, look);
  const n = Math.round(w / 0.36);
  for (let j = 0; j < n; j++) {
    const [a, b] = [-w / 2 + (j * w) / n, -w / 2 + ((j + 1) * w) / n];
    for (const z of [-1, 1])
      k.bar([a, j % 2 ? 0 : h, (z * h) / 2], [b, j % 2 ? h : 0, (z * h) / 2], 0.008, look);
    k.bar([a, h, -h / 2], [b, h, h / 2], 0.008, look);
  }
  for (let j = 0; j < 5; j++) {
    const x = (j - 2) * (w / 5.4);
    k.within(
      x,
      -0.06,
      0,
      0,
      () => {
        k.cyl(0.07, 0.085, 0.2, 0, -0.2, 0, { ...BLACK, sides: 22 });
        k.cyl(0.066, 0.066, 0.004, 0, -0.202, 0, { mat: 'glow', color: '#fff0d4', rough: 3 });
      },
      0.6
    );
    s.lamp(x, -0.35, -0.2, 2.2, 5, 0.4);
  }
};

const gateCounter: Maker = (k, i, s) => {
  counter(k, { ...i, variant: 1 }, s);
  k.box(i.w * 0.5, 0.24, 0.02, -i.w * 0.2, i.h + 0.02, i.d / 2 - 0.08, {
    mat: 'glass',
    color: '#e2ebeb',
    rough: 0.05
  });
};

const gateScreen: Maker = (k, i, s) => {
  const { w, h } = i;
  for (const x of [-1, 1]) k.bar([x * (w / 2 - 0.1), 0, 0], [x * (w / 2 - 0.1), h - 0.1, 0], 0.022, STEEL);
  k.box(w, 0.72, 0.07, 0, h - 0.74, 0, { ...BLACK, r: 0.01 });
  k.card(w * 0.62, 0.62, w * 0.16, h - 0.38, 0.037, { mat: 'screen', color: 'rgb(120,240,10)', rough: 0.2 });
  k.box(w * 0.3, 0.62, 0.004, -w * 0.33, h - 0.69, 0.035, { color: '#e8b33a', rough: 0.4 });
  digits(k, i.text ?? 'A1', -w * 0.33, h - 0.5, 0.039, (i.text ?? '').length > 2 ? 0.17 : 0.24, {
    color: '#1a1b1d',
    rough: 0.5
  });
  k.box(w, 0.72, 0.004, 0, h - 0.74, -0.037, { color: '#e8b33a', rough: 0.4 });
  s.lamp(0, h - 0.4, 0.4, 0.4, 2.2, 0);
};

const bin: Maker = (k, i) => {
  const n = 3;
  k.box(i.w, i.h, i.d, 0, 0, 0, { color: '#c4c6c5', metal: 0.7, rough: 0.4, r: 0.012 });
  for (let j = 0; j < n; j++) {
    k.box(i.w / n - 0.05, 0.12, 0.01, ((j + 0.5) / n - 0.5) * i.w, i.h - 0.26, i.d / 2, BLACK);
    // Lids of a darker metal, a seam between the three and a door behind each.
    k.box(i.w / n - 0.02, 0.014, i.d - 0.03, ((j + 0.5) / n - 0.5) * i.w, i.h, 0, {
      color: '#8f9291',
      metal: 0.7,
      rough: 0.45
    });
    k.box(i.w / n - 0.03, i.h - 0.12, 0.008, ((j + 0.5) / n - 0.5) * i.w, 0.06, -i.d / 2 - 0.003, {
      color: '#b4b7b6',
      metal: 0.7,
      rough: 0.42
    });
    k.box(i.w / n - 0.05, 0.05, 0.004, ((j + 0.5) / n - 0.5) * i.w, i.h - 0.1, i.d / 2 + 0.002, {
      color: ['#3a6ea8', '#d9a62e', '#5a5d60'][j],
      rough: 0.5
    });
  }
};

const suitcase: Maker = (k, i, s) => {
  const color = s.r.pick(['#2c3e50', '#7a2f2a', '#c9a24a', '#35383c', '#5a6f66']);
  k.box(i.w, i.h - 0.06, i.d, 0, 0.05, 0, { color, rough: 0.4, r: 0.035 });
  for (let j = 0; j < 5; j++)
    k.box(0.02, i.h - 0.14, 0.006, (j - 2) * 0.075, 0.09, i.d / 2, { color, rough: 0.4, r: 0.002 });
  for (const x of [-1, 1])
    for (const z of [-1, 1])
      k.cyl(0.022, 0.022, 0.02, x * (i.w / 2 - 0.06), 0.012, z * (i.d / 2 - 0.05), {
        ...BLACK,
        rz: Math.PI / 2
      });
  k.tube(
    [
      [-0.09, i.h, -0.06],
      [-0.09, i.h + 0.3, -0.06],
      [0.09, i.h + 0.3, -0.06],
      [0.09, i.h, -0.06]
    ],
    0.008,
    { ...STEEL, smooth: false }
  );
};

const luggageCart: Maker = (k, i, s) => {
  const { w, d, h } = i;
  k.box(w, 0.04, d, 0, 0.16, 0, { mat: 'carpet', color: '#6a2f30' });
  k.box(w + 0.02, 0.05, d + 0.02, 0, 0.125, 0, { ...BRASS, r: 0.012 });
  for (const x of [-1, 1]) {
    k.tube(
      [
        [(x * w) / 2.2, 0.16, -d / 2.2],
        [(x * w) / 2.2, h - 0.3, -d / 2.2],
        [(x * w) / 2.2, h - 0.04, -d / 4],
        [(x * w) / 2.2, h, 0],
        [(x * w) / 2.2, h - 0.04, d / 4],
        [(x * w) / 2.2, h - 0.3, d / 2.2],
        [(x * w) / 2.2, 0.16, d / 2.2]
      ],
      0.014,
      { ...BRASS, steps: 40 }
    );
    for (const z of [-1, 1])
      k.cyl(0.055, 0.055, 0.03, (x * w) / 2.6, 0.04, (z * d) / 2.6, { ...BLACK, rz: Math.PI / 2 });
  }
  k.bar([-w / 2.2, h, 0], [w / 2.2, h, 0], 0.012, BRASS);
  k.box(0.44, 0.26, 0.6, 0.02, 0.2, 0.12, { mat: 'leather', color: '#7a5233', r: 0.03 });
  k.box(0.36, 0.2, 0.45, -0.01, 0.46, 0.15, { color: s.style.accent, rough: 0.6, r: 0.03 });
};

export const FIXTURES: Record<string, Maker> = {
  counter,
  backCounter,
  menuBoard,
  sandwichBoard,
  whiteboard,
  noticeBoard,
  screen,
  projectorScreen,
  pictures,
  certificates,
  acousticScreen,
  flipchart,
  lectern,
  queuePost,
  glassScreen,
  tellerCounter,
  signBand,
  atm,
  serviceDesk,
  numberDisplay,
  ticketMachine,
  stagePlatform,
  speaker,
  camera,
  truss,
  gateCounter,
  gateScreen,
  bin,
  suitcase,
  luggageCart,
  rug: (k, i, s) => {
    const color = s.r.pick([s.style.fabric2, '#c9bda6', '#8a5a48', '#5f6e74', '#d8cfbd']);
    k.box(i.w, i.h, i.d, 0, 0, 0, { mat: 'rug', color, r: 0.004 });
    const border = s.r.pick(['#e6dcc8', '#3b3f42', s.style.accent]);
    const frame = (inset: number, wide: number): void => {
      const look: Look = { mat: 'rug', color: border, r: 0.0008 };
      for (const x of [-1, 1])
        k.box(wide, 0.002, i.d - 2 * inset + wide, x * (i.w / 2 - inset), i.h - 0.001, 0, look);
      for (const z of [-1, 1])
        k.box(i.w - 2 * inset - wide, 0.002, wide, 0, i.h - 0.001, z * (i.d / 2 - inset), look);
    };
    frame(0.12, 0.05);
    if (i.variant % 3 === 0) {
      frame(0.2, 0.014);
      frame(0.36, 0.014);
    }
  }
};
