import { style } from './styles';
import { Planner } from '../plan';
import type { Draw } from '../plan';

const quarter = Math.PI / 2;

/** Somebody's flat: one room to live, cook, eat and work in. */
export const home: Draw = (r) => {
  const w = r.float(6.6, 7.8);
  const d = r.float(5.6, 6.6);
  const look = style(
    r,
    r.pick(['warm', 'cool']),
    ['oak', 'walnut', 'herringbone', 'oak', 'concrete'],
    ['plaster', 'plaster', 'brick']
  );
  if (look.wall === 'brick') {
    look.wall = 'plaster';
    look.accentWall = { wall: 'left', material: 'brick', tint: '#a8705a' };
  }
  const p = new Planner(r, w, d, 2.75, look);
  p.view = r.float(40, 52);

  p.door('left', d / 2 - 0.85);
  // Kitchen line on the back wall's left half, living corner on the left wall, desk under the window.
  const kitchen = r.float(2.4, 3.0);
  const kx = -w / 2 + 0.62 + kitchen / 2 + r.float(0.02, 0.2);
  const windowAt = r.float(w / 2 - 1.75, w / 2 - 1.45);
  p.open({
    wall: 'back',
    kind: 'window',
    at: windowAt,
    width: r.float(1.9, 2.4),
    sill: r.pick([0.45, 0.85]),
    head: 2.3,
    panes: [r.int(2, 3), 1],
    dress: r.pick(['curtain', 'curtain', 'blind'])
  });
  p.open({
    wall: 'left',
    kind: 'window',
    at: -d / 2 + 1.9,
    width: 1.3,
    sill: 0.95,
    head: 2.25,
    panes: [2, 1],
    dress: r.pick(['curtain', undefined])
  });
  p.open({ wall: 'front', kind: 'window', at: 0, width: 2.6, sill: 0.4, head: 2.3 });

  p.must('fridge', -w / 2 + 0.33, -d / 2 + 0.36, 0, [0.62, 0.66, r.pick([1.75, 1.95])]);
  p.must('kitchen', kx, -d / 2 + 0.31, 0, [kitchen, 0.6, 0.91], { clear: 0.75, spotId: 'kitchen' });
  p.hang('back', kx, 1.45, r.pick(['wallCabinet', 'wallShelf']), [kitchen * 0.8, 0.33, 0.7]);
  p.spot('kitchen', 'the kitchen counter', 'object', kx, -d / 2 + 1.0, Math.PI, { top: 0.91 });

  const deskWide = r.float(1.25, 1.5);
  const deskX = Math.min(w / 2 - deskWide / 2 - 0.12, windowAt + r.float(-0.1, 0.2));
  const desk = p.must('desk', deskX, -d / 2 + 0.45, 0, [deskWide, 0.7, 0.74], {
    variant: r.int(0, 3),
    spotId: 'desk'
  });
  p.on(desk, r.float(-0.2, 0), -0.13, 'monitor', [0.61, 0.2, 0.46], { turn: 0 });
  p.on(desk, 0, 0.16, 'keyboard', [0.44, 0.14, 0.02], { turn: Math.PI });
  p.on(desk, deskWide / 2 - 0.16, -0.14, 'deskLamp', [0.2, 0.2, 0.46], { turn: 0.6 });
  p.on(desk, -deskWide / 2 + 0.17, 0.1, r.pick(['books', 'papers', 'mug']), [0.24, 0.2, 0.12]);
  p.seat('desk', 'the desk with the computer', 'officeChair', deskX, -d / 2 + 1.14, Math.PI, {
    size: [0.6, 0.6, 0.95],
    seat: 0.47,
    top: 0.74,
    role: 'resident',
    must: true,
    look: [deskX, 1.05, -d / 2 + 0.3]
  });

  // Living corner: a sofa against the left wall, a low table, an armchair across.
  const sofaLong = r.float(1.9, 2.15);
  const sofaZ = r.float(-0.05, 0.25) + (d / 2 - 1.55 - sofaLong / 2) * 0.5;
  const sofa = p.must('sofa', -w / 2 + 0.47, sofaZ, quarter, [sofaLong, 0.9, 0.78], { variant: r.int(0, 3) });
  const low = p.must('coffeeTable', -w / 2 + 1.55, sofaZ, quarter, [r.float(0.9, 1.15), 0.55, 0.38]);
  p.add('rug', -w / 2 + 1.55, sofaZ, quarter, [sofaLong + 0.5, 2.1, 0.012], { solid: false });
  p.on(low, 0.18, 0, r.pick(['books', 'vase']), [0.24, 0.2, 0.1]);
  p.on(low, -0.2, 0.08, 'mug', [0.09, 0.09, 0.1]);
  for (const [i, dz] of [-0.45, 0.45].entries())
    p.spot(
      `sofa-${i + 1}`,
      i ? 'the near end of the sofa' : 'the far end of the sofa',
      'seat',
      sofa.x + 0.06,
      sofaZ + dz * (sofaLong / 2.1),
      quarter,
      { seat: 0.42, role: 'guest', from: [sofa.x + 0.72, sofaZ + dz * 2.6] }
    );
  p.seat(
    'armchair',
    'the armchair',
    'armchair',
    -w / 2 + 2.62,
    sofaZ + r.float(-0.2, 0.2),
    -quarter + r.float(-0.25, 0.25),
    { size: [0.76, 0.8, 0.8], seat: 0.41, role: 'guest', under: 0 }
  );
  p.add('floorLamp', -w / 2 + 0.3, sofaZ - sofaLong / 2 - 0.3, quarter, [0.38, 0.38, 1.6]);
  p.add('plant', -w / 2 + 0.36, sofaZ + sofaLong / 2 + 0.38, 0, [0.5, 0.5, r.float(1.1, 1.6)]);
  p.hang('left', sofaZ, 1.35, 'pictures', [r.float(0.9, 1.5), 0.03, r.float(0.5, 0.75)]);

  // Table to eat at.
  const tx = w / 2 - r.float(1.35, 1.6);
  const tz = d / 2 - r.float(1.35, 1.6);
  const round = r.chance(0.5);
  const table = p.must('table', tx, tz, 0, round ? [1.0, 1.0, 0.74] : [1.35, 0.8, 0.74], {
    variant: round ? 1 : 0
  });
  p.on(table, 0, 0, r.pick(['vase', 'fruit', 'books']), [0.2, 0.2, 0.22]);
  p.add('pendant', tx, tz, 0, [0.42, 0.42, 1.05], { y: 1.7, solid: false });
  const reach = round ? 0.62 : 0.88;
  const chair = r.pick(['chair', 'shellChair']);
  p.seat('table-1', 'the left side of the dining table', chair, tx - reach, tz, quarter, {
    top: 0.74,
    role: 'guest',
    must: true
  });
  p.seat('table-2', 'the right side of the dining table', chair, tx + reach, tz, -quarter, {
    top: 0.74,
    role: 'guest',
    must: true
  });
  p.seat('table-3', 'the far side of the dining table', chair, tx, tz - 0.62, 0, {
    top: 0.74,
    role: 'guest'
  });
  p.on(table, -0.25, 0.1, 'mug', [0.09, 0.09, 0.1]);

  const shelf = p.against('left', -d / 2 + 1.35, 'bookcase', [0.8, 0.3, r.pick([0.8, 0.9])], { gap: 0.02 });
  if (shelf) p.on(shelf, 0.1, 0, 'smallPlant', [0.2, 0.2, 0.3]);
  p.spot('window', 'the window', 'object', windowAt - 1.35, -d / 2 + 1.45, Math.PI, {
    look: [windowAt, 1.5, -d / 2 - 2]
  });
  p.add('plant', w / 2 - 0.32, -d / 2 + 1.35, 0, [0.46, 0.46, r.float(0.9, 1.4)]);
  p.add('coatRack', -w / 2 + 0.28, d / 2 - 1.75, quarter, [0.4, 0.4, 1.7]);
  p.add('shoes', -w / 2 + 0.2, d / 2 - 0.2, quarter, [0.3, 0.3, 0.12], { solid: false });

  return {
    planner: p,
    describe: `A lived-in flat, one room of about ${Math.round(w)} by ${Math.round(d)} metres: a kitchen line, a desk with a computer at the window, a sofa and an armchair around a low table, and a dining table for ${p.spots.filter((s) => s.id.startsWith('table')).length}.`
  };
};

/** A small café: a counter to order at, tables, a bench at the window. */
export const cafe: Draw = (r) => {
  const w = r.float(7, 8.2);
  const d = r.float(5.8, 6.8);
  const look = style(
    r,
    r.pick(['warm', 'warm', 'cool']),
    ['oak', 'concrete', 'terrazzo', 'tile', 'herringbone'],
    ['plaster', 'tile', 'brick', 'panel']
  );
  if (look.wall === 'brick') look.wallTint = r.pick(['#b07a62', '#d9d2c6', '#a0604a']);
  if (look.wall === 'tile') look.wallTint = r.pick(['#e9e6de', '#c4d0c6', '#d9cdb8']);
  const p = new Planner(r, w, d, 3, look);
  p.view = r.float(38, 50);
  p.door('left', d / 2 - 0.95, { width: 1, kind: 'door', head: 2.25 });
  const pane = r.float(1.7, 2.3);
  p.open({
    wall: 'left',
    kind: 'shopfront',
    at: d / 2 - 1.75 - pane / 2,
    width: pane,
    sill: 0.45,
    head: 2.45,
    panes: [r.int(1, 2), 1]
  });
  p.open({ wall: 'front', kind: 'window', at: 0, width: w - 2, sill: 0.4, head: 2.5 });
  if (r.chance(0.5))
    p.open({
      wall: 'back',
      kind: 'window',
      at: w / 2 - 1.1,
      width: 1.2,
      sill: 1.1,
      head: 2.4,
      panes: [2, 2]
    });

  const long = r.float(3.1, 3.7);
  const cx = -w / 2 + 0.75 + long / 2 + r.float(0, 0.25);
  const cz = -d / 2 + 1.85;
  const counter = p.must('counter', cx, cz, 0, [long, 0.68, 1.02], {
    variant: r.int(0, 4),
    tint: look.accent
  });
  const back = p.must('backCounter', cx, -d / 2 + 0.3, 0, [long, 0.56, 0.92]);
  p.on(back, -long / 2 + 0.7, 0, 'espresso', [0.86, 0.5, 0.5]);
  p.on(back, -long / 2 + 1.36, 0, 'grinder', [0.2, 0.3, 0.52]);
  p.on(back, long / 2 - 0.45, 0, 'cups', [0.5, 0.3, 0.22]);
  p.hang('back', cx + 0.25, 1.72, 'menuBoard', [long * 0.62, 0.04, 0.72]);
  p.on(counter, long / 2 - 0.62, 0, 'pastryCase', [1.0, 0.56, 0.38], { spotId: 'pastries' });
  p.on(counter, -0.35, 0.02, 'till', [0.32, 0.3, 0.32], { turn: Math.PI, spotId: 'order' });
  p.on(counter, -long / 2 + 0.3, 0.05, r.pick(['cups', 'vase', 'jar']), [0.3, 0.24, 0.24]);
  p.spot('counter', 'behind the counter', 'counter', cx - 0.35, cz - 0.7, 0, { role: 'barista', top: 1.02 });
  p.spot(
    'machine',
    'behind the counter at the espresso machine',
    'counter',
    cx - long / 2 + 0.75,
    cz - 0.72,
    0,
    { role: 'barista', top: 1.02 }
  );
  p.spot('order', 'the till, where one orders', 'stand', cx - 0.35, cz + 0.75, Math.PI, {
    role: 'guest',
    top: 1.02
  });
  p.spot('pastries', 'the glass case with pastries', 'object', cx + long / 2 - 0.65, cz + 0.78, Math.PI);
  p.reserve(cx, cz + 0.8, long, 0.8);
  for (const i of [-1, 0, 1])
    p.add('pendant', cx + (i * long) / 3, cz, 0, [0.28, 0.28, 1.2], { y: 1.85, solid: false, variant: 40 });

  const chair = r.pick(['chair', 'bentwood', 'shellChair', 'metalChair']);
  const round = r.chance(0.6);
  const wide = round ? 0.68 : 0.64;
  let n = 0;
  const setTable = (x: number, z: number, along: boolean, where: string): void => {
    const table = p.add('table', x, z, 0, [wide, wide, 0.74], { variant: round ? 1 : 2 });
    if (!table) return;
    n++;
    const ids = [`table-${n}-a`, `table-${n}-b`];
    const reach = wide / 2 + 0.17;
    const a = p.seat(
      ids[0],
      `${where}, ${along ? 'left' : 'far'} seat`,
      chair,
      x - (along ? reach : 0),
      z - (along ? 0 : reach),
      along ? quarter : 0,
      { top: 0.74, role: 'guest' }
    );
    const b = p.seat(
      ids[1],
      `${where}, ${along ? 'right' : 'near'} seat`,
      chair,
      x + (along ? reach : 0),
      z + (along ? 0 : reach),
      along ? -quarter : Math.PI,
      { top: 0.74, role: 'guest' }
    );
    if (!a || !b) p.failed = true;
    p.on(table, 0.02, -0.12, r.pick(['sugar', 'vase', 'sugar', 'candle']), [0.09, 0.09, 0.14]);
    if (r.chance(0.5)) p.on(table, 0.14, 0.16, 'cup', [0.13, 0.13, 0.07]);
  };
  setTable(w / 2 - 0.95, -d / 2 + 0.95, w > 7.4, 'the corner table at the back');
  setTable(w / 2 - 1.0, d / 2 - 1.05, true, 'the table by the front window');
  setTable(w / 2 - 1.05, r.float(-0.35, 0.05), true, 'the table on the right');
  setTable(w / 2 - 3.1, d / 2 - 1.1, r.chance(0.5), 'the table in the middle');
  if (n < 2) p.failed = true;
  const bench = p.against('left', d / 2 - 1.75 - pane / 2, 'bench', [Math.min(1.6, pane), 0.42, 0.45], {
    spotId: 'bench',
    variant: 1
  });
  if (bench)
    p.spot('bench', 'the bench at the street window', 'seat', bench.x + 0.03, bench.z, quarter, {
      seat: 0.45,
      role: 'guest',
      from: [bench.x + 0.65, bench.z]
    });
  p.add('plant', w / 2 - 0.35, d / 2 - 2.35, 0, [0.5, 0.5, r.float(1.2, 1.8)]);
  p.add('plant', -w / 2 + 0.34, -d / 2 + 2.6, 0, [0.46, 0.46, 1.3]);
  p.hang('back', w / 2 - 1.1, 1.3, 'pictures', [0.9, 0.03, 0.6]);
  p.hang('left', -d / 2 + 0.8, 1.35, 'pictures', [0.7, 0.03, 0.55]);
  p.add('sandwichBoard', -w / 2 + 0.45, d / 2 - 0.27, quarter, [0.42, 0.4, 0.75]);

  return {
    planner: p,
    describe: `A café of about ${Math.round(w)} by ${Math.round(d)} metres with one long counter, an espresso machine, a case of pastries, ${n} small tables and a big window to the street.`
  };
};

export const restaurant: Draw = (r) => {
  const w = r.float(7.6, 8.8);
  const d = r.float(6.2, 7.2);
  const look = style(
    r,
    r.pick(['warm', 'formal', 'warm']),
    ['walnut', 'herringbone', 'oak', 'tile', 'carpet'],
    ['plaster', 'panel', 'wainscot', 'brick']
  );
  if (look.wall === 'brick') look.wallTint = '#9c6450';
  else if (r.chance(0.5)) look.wallTint = r.pick(['#4c5a50', '#5a3b36', '#3d4852', '#b99f82', '#cbb79c']);
  const p = new Planner(r, w, d, 3.05, look);
  p.view = r.float(40, 50);
  p.door('left', d / 2 - 0.95, { width: 1.05 });
  p.open({
    wall: 'back',
    kind: 'window',
    at: r.float(-0.6, 0.6),
    width: r.float(2.4, 3.4),
    sill: 0.75,
    head: 2.55,
    panes: [r.int(2, 4), 1],
    dress: r.pick(['curtain', undefined])
  });
  p.open({ wall: 'front', kind: 'window', at: 0, width: 3, sill: 0.6, head: 2.5 });

  const barLong = r.float(2.1, 2.5);
  const barZ = -d / 2 + 0.85 + barLong / 2;
  const bar = p.must('counter', -w / 2 + 1.45, barZ, quarter, [barLong, 0.6, 1.1], {
    variant: r.int(0, 4),
    tint: look.wood
  });
  p.must('wineShelf', -w / 2 + 0.2, barZ, quarter, [barLong - 0.1, 0.36, 2.1]);
  p.on(bar, -0.7, 0.02, 'cups', [0.4, 0.3, 0.2]);
  p.on(bar, 0.65, 0, r.pick(['vase', 'candle']), [0.14, 0.14, 0.3]);
  p.spot('bar', 'behind the bar', 'counter', -w / 2 + 0.78, barZ, quarter, { role: 'bartender', top: 1.1 });
  for (const [i, dz] of [-0.55, 0.45].entries())
    p.seat(
      `stool-${i + 1}`,
      `a stool at the bar, ${i ? 'near' : 'far'} end`,
      'stool',
      -w / 2 + 2.05,
      barZ + dz,
      -quarter,
      { size: [0.36, 0.36, 0.76], seat: 0.76, top: 1.1, role: 'guest' }
    );
  const stand = p.add('lectern', -w / 2 + 1.55, d / 2 - 0.62, quarter, [0.5, 0.42, 1.08], { variant: 1 });
  p.spot('host', "the host's stand by the door", 'stand', -w / 2 + 2.25, d / 2 - 0.7, -quarter, {
    role: 'host',
    top: stand ? 1.08 : undefined
  });

  let n = 0;
  const cloth = r.chance(0.65);
  const chair = r.pick(['chair', 'bentwood', 'dinerChair']);
  const setTable = (x: number, z: number, long: boolean, where: string): void => {
    const size: [number, number, number] = long ? [1.25, 0.78, 0.75] : [0.84, 0.84, 0.75];
    const table = p.add('table', x, z, 0, size, { variant: cloth ? 3 : long ? 0 : 1 });
    if (!table) return;
    n++;
    const seats = long
      ? ([
          [-0.32, -1, 'far left'],
          [0.32, -1, 'far right'],
          [-0.32, 1, 'near left'],
          [0.32, 1, 'near right']
        ] as const)
      : ([
          [-1, 0, 'left'],
          [1, 0, 'right']
        ] as const);
    let set = 0;
    for (const [a, b, side] of seats) {
      const sx = long ? x + a : x + a * (size[0] / 2 + 0.2);
      const sz = long ? z + b * (size[1] / 2 + 0.2) : z;
      const face = long ? (b < 0 ? 0 : Math.PI) : a < 0 ? quarter : -quarter;
      if (
        p.seat(`table-${n}-${++set}`, `${where}, ${side} seat`, chair, sx, sz, face, {
          top: 0.75,
          role: 'guest'
        })
      ) {
        const inX = long ? a : a * (size[0] / 2 - 0.17);
        const inZ = long ? b * (size[1] / 2 - 0.17) : 0;
        p.on(table, inX, inZ, 'setting', [0.42, 0.3, 0.17], { turn: face + Math.PI });
      } else p.failed = true;
    }
    p.on(table, 0, 0, r.pick(['candle', 'vase', 'candle']), [0.09, 0.09, 0.18]);
    p.add('pendant', x, z, 0, [0.4, 0.4, 1.25], {
      y: 1.8,
      solid: false,
      variant: look.lampWarmth > 0.8 ? 41 : 20
    });
  };
  setTable(w / 2 - 1.25, -d / 2 + 1.3, true, 'the long table at the window');
  setTable(w / 2 - 1.15, d / 2 - 1.0, false, 'the quiet table in the corner');
  setTable(w / 2 - 3.35, d / 2 - 1.05, false, 'the table in the middle');
  setTable(w / 2 - 1.2, 0.5, false, 'the table on the right');
  setTable(w / 2 - 3.5, -d / 2 + 2.3, false, 'the table near the bar');
  if (n < 3) p.failed = true;
  p.add('plant', w / 2 - 0.34, 1.6, 0, [0.5, 0.5, 1.7]);
  p.add('plant', -w / 2 + 0.9, -d / 2 + 0.35, 0, [0.45, 0.45, 1.5]);
  p.hang('left', barZ + barLong / 2 + 0.8, 1.3, 'pictures', [0.8, 0.03, 0.6]);

  return {
    planner: p,
    describe: `A restaurant dining room of about ${Math.round(w)} by ${Math.round(d)} metres: ${n} laid tables${cloth ? ' with white cloths' : ''}, a bar with two stools and a wall of bottles, a host's stand by the door.`
  };
};

export const hotel: Draw = (r) => {
  const w = r.float(8.2, 9.4);
  const d = r.float(6.4, 7.4);
  const look = style(
    r,
    r.pick(['warm', 'cool', 'formal']),
    ['marble', 'terrazzo', 'herringbone', 'marble'],
    ['plaster', 'panel', 'wainscot']
  );
  look.accentWall = {
    wall: 'back',
    material: r.pick(['panel', 'plaster']),
    tint: r.pick([look.wood, look.accent])
  };
  const p = new Planner(r, w, d, 3.3, look);
  p.view = r.float(38, 48);
  p.door('left', d / 2 - 1.15, { width: 1.7, head: 2.4, panes: [2, 1] });
  p.open({
    wall: 'left',
    kind: 'window',
    at: -d / 2 + 1.9,
    width: 2.1,
    sill: 0.3,
    head: 2.7,
    panes: [2, 1],
    dress: 'curtain'
  });
  p.open({ wall: 'back', kind: 'lift', at: w / 2 - 1.1, width: 1.1, sill: 0, head: 2.15 });
  p.open({ wall: 'front', kind: 'window', at: 1, width: 4, sill: 0.3, head: 2.7 });

  const long = r.float(2.9, 3.5);
  const cx = r.float(-0.5, 0);
  const cz = -d / 2 + 1.6;
  const desk = p.must('counter', cx, cz, 0, [long, 0.7, 1.08], {
    variant: r.int(0, 4),
    tint: r.pick([look.stone, look.wood])
  });
  p.on(desk, -long / 2 + 0.4, 0, 'tableLamp', [0.3, 0.3, 0.5]);
  p.on(desk, 0.75, -0.05, 'monitor', [0.5, 0.18, 0.36], { turn: Math.PI });
  p.on(desk, -0.3, 0.18, 'bell', [0.09, 0.09, 0.07], { spotId: 'checkin' });
  p.on(desk, long / 2 - 0.3, 0.05, 'vase', [0.2, 0.2, 0.42]);
  p.hang('back', cx, 1.25, 'keyRack', [1.7, 0.12, 0.9]);
  p.against('back', cx, 'credenza', [2.2, 0.36, 0.8]);
  p.spot('reception', 'behind the reception desk', 'counter', cx - 0.3, cz - 0.68, 0, {
    role: 'receptionist',
    top: 1.08
  });
  p.spot('reception-2', 'behind the reception desk, at the screen', 'counter', cx + 0.75, cz - 0.68, 0, {
    role: 'receptionist',
    top: 1.08
  });
  p.spot('checkin', 'in front of the reception desk', 'stand', cx - 0.3, cz + 0.8, Math.PI, {
    role: 'guest',
    top: 1.08
  });
  p.reserve(cx, cz + 0.85, long, 0.9);
  p.spot('lift', 'the lift', 'object', w / 2 - 1.1, -d / 2 + 0.6, Math.PI);
  p.reserve(w / 2 - 1.1, -d / 2 + 0.6, 1.2, 1.1);

  const lx = r.float(0.7, 1.1);
  const lz = d / 2 - 1.75;
  p.add('rug', lx + 0.1, lz, 0, [3.4, 2.5, 0.012], { solid: false });
  const table = p.must('coffeeTable', lx, lz, quarter, [1.0, 0.7, 0.38], { variant: r.int(0, 4) });
  p.on(table, 0.15, 0.05, 'books', [0.28, 0.22, 0.07]);
  p.on(table, -0.25, -0.05, 'vase', [0.16, 0.16, 0.3]);
  const sofa = p.must('sofa', lx - 1.25, lz, quarter, [1.95, 0.88, 0.76], { variant: r.int(0, 3) });
  for (const [i, dz] of [-0.45, 0.45].entries())
    p.spot(
      `sofa-${i + 1}`,
      `the lobby sofa, ${i ? 'near' : 'far'} end`,
      'seat',
      sofa.x + 0.05,
      lz + dz,
      quarter,
      { seat: 0.42, role: 'guest', from: [sofa.x + 0.7, lz + dz * 2.5] }
    );
  p.seat('armchair-1', 'an armchair in the lobby, far one', 'armchair', lx + 1.2, lz - 0.55, -quarter, {
    size: [0.72, 0.76, 0.78],
    seat: 0.42,
    role: 'guest',
    under: 0,
    must: true
  });
  p.seat('armchair-2', 'an armchair in the lobby, near one', 'armchair', lx + 1.2, lz + 0.5, -quarter, {
    size: [0.72, 0.76, 0.78],
    seat: 0.42,
    role: 'guest',
    under: 0,
    must: true
  });
  p.add('floorLamp', lx - 1.35, lz + 1.28, 0, [0.38, 0.38, 1.6]);
  p.add('luggageCart', w / 2 - 0.55, 0.05, 0, [0.62, 1.05, 1.75], { spotId: 'luggage' });
  p.add('plant', -w / 2 + 0.45, -d / 2 + 0.45, 0, [0.6, 0.6, r.float(1.6, 2.1)]);
  p.add('plant', w / 2 - 0.4, d / 2 - 0.4, 0, [0.55, 0.55, r.float(1.4, 1.9)]);
  p.add('plant', w / 2 - 0.35, -d / 2 + 1.0, 0, [0.45, 0.45, 1.3]);
  p.add('chandelier', lx, lz - 0.2, 0, [1.0, 1.0, 1.1], { y: 2.1, solid: false });
  p.hang('left', 0.1, 1.2, 'pictures', [1.1, 0.03, 0.9]);

  return {
    planner: p,
    describe: `A hotel lobby of about ${Math.round(w)} by ${Math.round(d)} metres with a reception desk in front of the key rack, a lift, and a sofa and two armchairs around a low table.`
  };
};
