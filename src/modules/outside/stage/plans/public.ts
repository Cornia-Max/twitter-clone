import { style } from './styles';
import { Planner } from '../plan';
import type { Draw } from '../plan';

const quarter = Math.PI / 2;

/** A hall for talks and launches: a low stage with a screen, rows of chairs. */
export const venue: Draw = (r) => {
  const w = r.float(9.4, 10.6);
  const d = r.float(8.2, 9);
  const look = style(
    r,
    r.pick(['cool', 'warm']),
    ['concrete', 'oak', 'walnut', 'carpet'],
    ['brick', 'concrete', 'panel', 'plaster']
  );
  if (look.wall === 'brick') look.wallTint = r.pick(['#a86c55', '#8f5a48', '#d8d3c9']);
  if (look.wall === 'plaster') look.wallTint = r.pick(['#3c4146', '#4a4540', '#e4e1d9']);
  const p = new Planner(r, w, d, 3.8, look);
  p.view = r.float(42, 56);
  p.door('left', d / 2 - 1.0, { width: 1.6, head: 2.3, panes: [2, 1] });
  for (const at of [-0.6, 1.4])
    p.open({ wall: 'left', kind: 'window', at: at - 0.6, width: 1.3, sill: 1.1, head: 3.2, panes: [2, 4] });
  p.open({ wall: 'front', kind: 'window', at: 0, width: 4, sill: 1, head: 3 });
  const deep = 2.3;
  const wide = r.float(6, 6.8);
  const sx = 0.35;
  const front = -d / 2 + deep;
  p.must('stagePlatform', sx, -d / 2 + deep / 2, 0, [wide, deep, 0.32]);
  p.hang('back', sx + 0.5, 1.25, 'projectorScreen', [3.6, 0.06, 2.05], { spotId: 'screen' });
  p.items.push({
    ...p.items[0],
    kind: 'lectern',
    x: sx - wide / 2 + 0.9,
    z: front - 0.75,
    rot: 0,
    w: 0.56,
    d: 0.45,
    h: 1.12,
    y: 0.32,
    solid: false,
    variant: 0,
    spotId: 'podium'
  });
  p.spot('podium', 'the lectern on the stage', 'stand', sx - wide / 2 + 0.9, front + 0.5, 0, {
    role: 'speaker',
    top: 1.44
  });
  for (const [i, dx] of [0.7, 1.75].entries()) {
    p.items.push({
      ...p.items[0],
      kind: 'armchair',
      x: sx + dx,
      z: front - 1.1,
      rot: i ? -0.35 : 0.35,
      w: 0.72,
      d: 0.76,
      h: 0.78,
      y: 0.32,
      solid: false,
      variant: 1
    });
    p.spot(
      `panel-${i + 1}`,
      `the ${i ? 'right' : 'left'} armchair on the stage`,
      'seat',
      sx + dx,
      front - 1.1,
      i ? -0.35 : 0.35,
      { role: i ? 'speaker' : 'host', seat: 0.74, from: [sx + dx, front + 0.45] }
    );
  }
  for (const x of [sx - wide / 2 - 0.35, sx + wide / 2 + 0.35])
    p.add('speaker', x, -d / 2 + 0.6, 0, [0.42, 0.42, 1.75]);

  const cols = r.int(5, 6);
  const rows = 3;
  const pitch = 0.58;
  const cx = 0.75;
  const cz = front + 1.7;
  let n = 0;
  for (let row = 0; row < rows; row++)
    for (let i = 0; i < cols; i++) {
      n++;
      const x = cx + (i - (cols - 1) / 2) * pitch;
      const z = cz + row * 1.06;
      const chair = p.seat(`seat-${n}`, `row ${row + 1}, seat ${i + 1}`, 'stackChair', x, z, Math.PI, {
        size: [0.5, 0.52, 0.82],
        role: 'audience',
        variant: 5,
        from: [x, z - 0.5]
      });
      if (!chair) p.failed = true;
    }
  const bar = p.against('left', d / 2 - 2.9, 'counter', [1.7, 0.6, 1.08], {
    gap: 0.75,
    variant: r.int(0, 4),
    tint: look.accent
  });
  if (bar) {
    p.on(bar, -0.45, 0, 'cups', [0.4, 0.3, 0.2]);
    p.on(bar, 0.4, 0, 'badges', [0.5, 0.36, 0.04]);
    p.spot('desk', 'behind the registration desk', 'counter', -w / 2 + 0.4, d / 2 - 2.9, quarter, {
      role: 'host',
      top: 1.08
    });
    p.spot('registration', 'in front of the registration desk', 'stand', bar.x + 0.85, bar.z, -quarter, {
      role: 'guest',
      top: 1.08
    });
  } else p.failed = true;
  p.add('camera', cx + 0.0, d / 2 - 0.55, Math.PI, [0.6, 0.6, 1.55]);
  p.add('bistroTable', w / 2 - 0.7, d / 2 - 0.75, 0, [0.62, 0.62, 1.08], { spotId: 'bistro' });
  p.spot('bistro', 'the standing table at the back', 'stand', w / 2 - 1.35, d / 2 - 0.8, quarter, {
    role: 'guest',
    top: 1.08
  });
  p.add('plant', w / 2 - 0.4, -d / 2 + 2.7, 0, [0.55, 0.55, 1.8]);
  p.add('truss', sx, front + 0.35, 0, [wide + 0.8, 0.26, 0.26], { y: 3.35, solid: false });
  return {
    planner: p,
    describe: `A hall for talks of about ${Math.round(w)} by ${Math.round(d)} metres: a low stage with a lectern, two armchairs and a big screen, ${n} chairs in ${rows} rows and a registration desk by the door.`
  };
};

export const shop: Draw = (r) => {
  const w = r.float(7, 8.2);
  const d = r.float(5.8, 6.8);
  const goods = r.pick(['bookshop', 'clothes shop', 'electronics shop', 'corner shop'] as const);
  const look = style(
    r,
    goods === 'electronics shop' ? 'cool' : 'warm',
    goods === 'corner shop' ? ['tile', 'terrazzo'] : ['oak', 'concrete', 'herringbone', 'walnut'],
    ['plaster', 'plaster', 'panel', 'brick']
  );
  if (look.wall === 'brick') look.wallTint = r.pick(['#dcd6ca', '#a86f58']);
  const p = new Planner(r, w, d, 3, look);
  p.view = r.float(38, 50);
  p.door('left', d / 2 - 0.95, { width: 1.0, head: 2.25 });
  p.open({ wall: 'left', kind: 'shopfront', at: d / 2 - 1.75 - 0.95, width: 1.8, sill: 0.4, head: 2.45 });
  p.open({ wall: 'front', kind: 'window', at: 0, width: 5, sill: 0.4, head: 2.5 });
  const long = 1.8;
  const cx = w / 2 - 0.62;
  const cz = d / 2 - 1.6;
  const counter = p.must('counter', cx - 0.75, cz, -quarter, [long, 0.62, 0.98], {
    variant: r.int(0, 4),
    tint: look.accent
  });
  p.on(counter, 0.25, 0, 'till', [0.32, 0.3, 0.32], { turn: Math.PI, spotId: 'till' });
  p.on(counter, -0.5, 0.05, r.pick(['jar', 'vase', 'books']), [0.22, 0.2, 0.24]);
  p.spot('counter', 'behind the till', 'counter', cx - 0.05, cz, -quarter, { role: 'shopkeeper', top: 0.98 });
  p.spot('till', 'the till', 'stand', cx - 1.5, cz, quarter, { role: 'customer', top: 0.98 });
  const variant = { bookshop: 0, 'clothes shop': 1, 'electronics shop': 2, 'corner shop': 3 }[goods];
  const kind = goods === 'bookshop' ? 'bookcase' : 'shopShelf';
  let k = 0;
  const shelf = (wall: 'back' | 'left', at: number, wide: number): void => {
    const item = p.against(wall, at, kind, [wide, 0.4, kind === 'bookcase' ? 2.2 : 2.05], {
      variant,
      spotId: `shelf-${k + 1}`,
      clear: 0.6
    });
    if (!item) return;
    k++;
    const [x, z] = p.wallPoint(wall, at, 0.95);
    p.spot(
      `shelf-${k}`,
      `the ${wall === 'back' ? (at < 0 ? 'left' : 'right') : 'side'} shelves`,
      'object',
      x,
      z,
      wall === 'back' ? Math.PI : -quarter
    );
  };
  const half = (w - 0.6) / 2 - 0.05;
  shelf('back', -w / 2 + 0.5 + half / 2, half);
  shelf('back', w / 2 - 0.12 - half / 2, half);
  shelf('left', -d / 2 + 1.55, 1.6);
  if (k < 2) p.failed = true;
  const isle = p.must(
    goods === 'clothes shop' ? 'clothesRail' : 'displayTable',
    r.float(-0.9, -0.4),
    r.float(-0.1, 0.2),
    r.pick([0, 0, quarter]),
    [1.5, 0.75, goods === 'clothes shop' ? 1.45 : 0.82],
    { variant, spotId: 'display' }
  );
  p.spot(
    'display',
    goods === 'clothes shop' ? 'the clothes rail' : 'the display table',
    'object',
    isle.x,
    isle.z + (Math.abs(isle.rot) > 1 ? 1.05 : 0.75),
    Math.PI
  );
  p.seat(
    'stool',
    'the chair in the corner',
    r.pick(['armchair', 'chair']),
    -w / 2 + 1.5,
    d / 2 - 0.55,
    Math.PI - 0.4,
    { size: [0.7, 0.7, 0.8], seat: 0.43, role: 'customer' }
  );
  p.add('plant', w / 2 - 0.36, -0.3, 0, [0.48, 0.48, r.float(1.1, 1.7)]);
  p.add('plant', w / 2 - 0.32, d / 2 - 0.32, 0, [0.42, 0.42, r.float(0.9, 1.4)]);
  for (const x of [-1.6, 0, 1.6])
    p.add('pendant', x, 0, 0, [0.3, 0.3, 0.95], { y: 2.05, solid: false, variant: 40 });
  return {
    planner: p,
    describe: `A ${goods} of about ${Math.round(w)} by ${Math.round(d)} metres with shelves along the walls, a ${goods === 'clothes shop' ? 'rail of clothes' : 'display table'} in the middle and a counter with a till.`
  };
};

export const airport: Draw = (r) => {
  const w = r.float(10, 11.2);
  const d = r.float(7, 7.8);
  const look = style(r, 'cool', ['terrazzo', 'carpet', 'marble', 'tile'], ['panel', 'plaster', 'metal']);
  look.wallTint = r.pick(['#e6e8e8', '#dfe3e6', '#ece9e3']);
  if (look.floor === 'tile') look.floorTint = '#cfd1cf';
  const p = new Planner(r, w, d, 3.9, look);
  p.view = r.float(38, 48);
  p.door('left', d / 2 - 1.4, { kind: 'arch', width: 1.9, head: 2.7 });
  p.open({
    wall: 'back',
    kind: 'glazing',
    at: -0.9,
    width: w - 3.0,
    sill: 0.15,
    head: 3.6,
    panes: [r.int(4, 6), 2]
  });
  p.open({ wall: 'back', kind: 'door', at: w / 2 - 1.15, width: 1.3, sill: 0, head: 2.3, panes: [2, 1] });
  p.open({
    wall: 'left',
    kind: 'glazing',
    at: -d / 2 + 1.7,
    width: 2.4,
    sill: 0.15,
    head: 3.6,
    panes: [2, 2]
  });
  const gx = w / 2 - 2.75;
  const gz = -d / 2 + 1.7;
  const gate = p.must('gateCounter', gx, gz, 0, [1.7, 0.7, 1.08], { tint: look.accent });
  p.on(gate, -0.4, -0.08, 'monitor', [0.5, 0.18, 0.36], { turn: Math.PI });
  p.on(gate, 0.45, -0.05, 'printer', [0.3, 0.26, 0.16], { turn: Math.PI });
  p.spot('gate-agent', 'behind the gate counter', 'counter', gx - 0.25, gz - 0.68, 0, {
    role: 'gate agent',
    top: 1.08
  });
  p.spot('gate', 'the gate counter', 'stand', gx - 0.25, gz + 0.8, Math.PI, { role: 'passenger', top: 1.08 });
  p.spot('jetbridge', 'the door to the aircraft', 'object', w / 2 - 1.15, -d / 2 + 0.7, Math.PI);
  p.reserve(w / 2 - 1.15, -d / 2 + 1.2, 1.2, 2.2);
  p.add('gateScreen', w / 2 - 0.32, gz + 0.5, -quarter, [1.3, 0.3, 2.35], {
    text: `${r.pick(['A', 'B', 'C', 'D'])}${r.int(2, 48)}`
  });
  for (const x of [gx + 0.1, gx + 1.1]) p.add('queuePost', x, gz + 1.8, 0, [0.3, 0.3, 0.95]);
  let n = 0;
  const per = 4;
  const rowsOf = (x: number, z: number, face: number, where: string): void => {
    const bench = p.add('beamSeats', x, z, face, [2.4, 0.66, 0.86], { variant: r.int(0, 3) });
    if (!bench) return void (p.failed = true);
    for (let i = 0; i < per; i++) {
      const dx = (i - 1.5) * 0.59;
      p.spot(
        `seat-${++n}`,
        `${where}, seat ${i + 1}`,
        'seat',
        x + dx * Math.cos(face),
        z - dx * Math.sin(face) + Math.cos(face) * 0.02,
        face,
        { role: 'passenger', seat: 0.44, from: [x + dx * Math.cos(face), z + Math.cos(face) * 0.62] }
      );
    }
  };
  const bx = -w / 2 + 3.5;
  rowsOf(bx, -d / 2 + 1.75, 0, 'the seats at the window');
  rowsOf(bx, -d / 2 + 3.55, Math.PI, 'the seats facing the window');
  rowsOf(w / 2 - 2.2, d / 2 - 0.6, Math.PI, 'the seats at the back');
  const bar = p.add('chargingTable', 0.35, d / 2 - 1.1, 0, [1.7, 0.5, 1.02], { spotId: 'charging' });
  if (bar) {
    for (const [i, dx] of [-0.45, 0.45].entries())
      p.seat(
        `stool-${i + 1}`,
        `the charging bar, ${i ? 'right' : 'left'} stool`,
        'stool',
        bar.x + dx,
        bar.z - 0.45,
        0,
        { size: [0.36, 0.36, 0.72], seat: 0.72, top: 1.02, role: 'passenger' }
      );
    p.on(bar, 0.5, 0, 'laptop', [0.32, 0.23, 0.22], { turn: Math.PI });
  }
  p.add('bin', w / 2 - 0.4, 0.7, -quarter, [0.9, 0.42, 1.0]);
  p.add('suitcase', bx + 1.45, -d / 2 + 1.9, 0.3, [0.42, 0.26, 0.62], { solid: true });
  p.add('planter', -w / 2 + 0.55, 0.15, quarter, [1.5, 0.45, 1.15]);
  p.spot('window', 'the window over the apron', 'object', bx + 2.4, -d / 2 + 0.8, Math.PI, {
    from: [bx + 2.0, -d / 2 + 0.8]
  });
  return {
    planner: p,
    describe: `An airport gate of about ${Math.round(w)} by ${Math.round(d)} metres: a counter in front of the door to the aircraft, ${n} seats, a charging bar with stools and a wall of glass over the apron.`
  };
};

/** Outdoors: a pavement in front of two house fronts, with what stands on pavements. */
export const street: Draw = (r) => {
  const w = r.float(9.5, 11);
  const d = r.float(8, 9);
  const look = style(r, 'warm', ['paving'], ['brick', 'plaster', 'brick', 'concrete']);
  look.wallTint =
    look.wall === 'brick'
      ? r.pick(['#a2614b', '#8f5644', '#b98a6d', '#7f5648'])
      : r.pick(['#ddd2bf', '#cfc3ae', '#c9bfb4', '#d6c4ae']);
  look.accentWall = {
    wall: 'left',
    material: r.pick(['plaster', 'brick', 'concrete']),
    tint: r.pick(['#d6cbb8', '#8c7f72', '#b98a76', '#c7bca9'])
  };
  const p = new Planner(r, w, d, 4.6, look);
  p.outdoor = true;
  p.view = r.float(38, 52);
  const doorAt = r.float(1.0, 1.6);
  p.open({ wall: 'back', kind: 'door', at: doorAt + 1.9, width: 1.05, sill: 0.12, head: 2.45 });
  p.open({
    wall: 'back',
    kind: 'shopfront',
    at: doorAt - 0.3,
    width: 2.7,
    sill: 0.5,
    head: 2.6,
    panes: [3, 1]
  });
  p.open({
    wall: 'back',
    kind: 'shopfront',
    at: -w / 2 + 1.9,
    width: 1.9,
    sill: 0.5,
    head: 2.6,
    panes: [2, 1]
  });
  for (const at of [-w / 2 + 1.9, doorAt - 0.9, doorAt + 0.75, doorAt + 2.2])
    if (at < w / 2 - 0.7)
      p.open({ wall: 'back', kind: 'window', at, width: 1.0, sill: 3.3, head: 4.35, panes: [2, 2] });
  for (const at of [-d / 2 + 2, -d / 2 + 4.2]) {
    p.open({ wall: 'left', kind: 'window', at, width: 1.1, sill: 1.1, head: 2.6, panes: [2, 2] });
    p.open({ wall: 'left', kind: 'window', at, width: 1.1, sill: 3.4, head: 4.35, panes: [2, 2] });
  }
  p.hang('back', doorAt - 0.3, 2.66, 'awning', [3.0, 0.95, 0.6], { tint: look.accent });
  const kerb = d / 2 - 2.0;
  p.spot('door', 'the corner where the side street comes in', 'door', -w / 2 + 0.7, kerb - 0.7, quarter, {
    from: [-w / 2 + 0.7, kerb - 0.7]
  });
  p.reserve(-w / 2 + 0.7, kerb - 0.7, 1.2, 1.2);
  p.add('road', 0, kerb + 1.0, 0, [w, 2.0, 0.02], { solid: false, y: -0.12 });
  p.must('streetLamp', w / 2 - 1.4, kerb - 0.4, Math.PI, [0.3, 0.3, 4.1]);
  p.must('tree', r.float(-1.8, -1.2), kerb - 0.75, 0, [1.0, 1.0, r.float(4, 4.8)]);
  const bench = p.must('parkBench', r.float(0.5, 1.0), kerb - 0.55, Math.PI, [1.6, 0.6, 0.82]);
  for (const [i, dx] of [0.4, -0.4].entries())
    p.spot(
      `bench-${i + 1}`,
      `the bench on the pavement, ${i ? 'left' : 'right'} side`,
      'seat',
      bench.x + dx,
      bench.z - 0.03,
      Math.PI,
      { seat: 0.44, role: 'passer-by', from: [bench.x + dx, bench.z - 0.65] }
    );
  p.add('bicycle', -w / 2 + 0.6, -d / 2 + 3.1, quarter + quarter, [0.5, 1.7, 1.05]);
  p.add('streetBin', bench.x + 1.3, kerb - 0.4, Math.PI, [0.42, 0.42, 0.95]);
  p.add('hydrant', w / 2 - 0.6, kerb - 0.35, 0, [0.3, 0.3, 0.75]);
  p.add('postBox', w / 2 - 0.55, -d / 2 + 0.55, 0, [0.5, 0.48, 1.25], { spotId: 'post' });
  p.add('planter', -w / 2 + 0.6, -d / 2 + 1.0, quarter, [1.1, 0.42, 1.0]);
  const cafe = p.add('table', doorAt - 1.5, -d / 2 + 0.95, 0, [0.6, 0.6, 0.74], { variant: 4 });
  if (cafe) {
    p.seat('table-1', 'the small table outside, left seat', 'metalChair', cafe.x - 0.48, cafe.z, quarter, {
      top: 0.74,
      role: 'passer-by'
    });
    p.seat('table-2', 'the small table outside, right seat', 'metalChair', cafe.x + 0.48, cafe.z, -quarter, {
      top: 0.74,
      role: 'passer-by'
    });
    p.on(cafe, 0, 0, 'cup', [0.13, 0.13, 0.07]);
  }
  p.spot('entrance', 'the entrance of the building', 'object', doorAt + 1.9, -d / 2 + 0.6, Math.PI);
  p.spot('shopfront', 'the shop window', 'object', doorAt - 0.1, -d / 2 + 0.7, Math.PI, {
    from: [doorAt + 0.4, -d / 2 + 0.8]
  });
  p.spot('kerb', 'the kerb', 'stand', -0.2, kerb - 0.3, 0, { role: 'passer-by' });
  p.spot('lamp', 'under the street lamp', 'stand', w / 2 - 1.4, kerb - 1.0, Math.PI, { role: 'passer-by' });
  return {
    planner: p,
    describe: `A street corner: a wide pavement in front of a ${look.wall === 'brick' ? 'brick' : 'rendered'} house with a shop window and an entrance, a bench under a tree, a lamp post and the road.`
  };
};

/** A plain room for everything that has no room of its own. */
export const other: Draw = (r) => {
  const w = r.float(6.2, 7.2);
  const d = r.float(5.4, 6.2);
  const look = style(
    r,
    r.pick(['plain', 'warm', 'cool']),
    ['oak', 'concrete', 'tile', 'carpet'],
    ['plaster', 'plaster', 'panel']
  );
  const p = new Planner(r, w, d, 2.85, look);
  p.view = r.float(40, 50);
  p.door('left', d / 2 - 0.9);
  p.open({
    wall: 'back',
    kind: 'window',
    at: r.float(-0.4, 0.6),
    width: r.float(1.8, 2.6),
    sill: 0.85,
    head: 2.4,
    panes: [r.int(2, 3), 1],
    dress: r.pick(['blind', 'curtain', undefined])
  });
  p.open({ wall: 'front', kind: 'window', at: 0, width: 2, sill: 0.85, head: 2.4 });
  const x = r.float(0.4, 0.8);
  const z = r.float(-0.2, 0.2);
  const table = p.must('table', x, z, 0, [1.7, 0.85, 0.74], { variant: 0 });
  p.on(table, 0.35, 0.05, 'papers', [0.24, 0.3, 0.02]);
  p.on(table, -0.3, -0.05, 'jug', [0.3, 0.18, 0.24]);
  const chair = r.pick(['chair', 'meetingChair', 'shellChair']);
  let n = 0;
  for (const [dx, row] of [
    [-0.42, -1],
    [0.42, -1],
    [-0.42, 1],
    [0.42, 1]
  ] as const)
    p.seat(
      `seat-${++n}`,
      `the ${row < 0 ? 'far' : 'near'} side of the table, ${dx < 0 ? 'left' : 'right'} chair`,
      chair,
      x + dx,
      z + row * 0.65,
      row < 0 ? 0 : Math.PI,
      { top: 0.74, role: row < 0 ? 'host' : 'guest', must: true }
    );
  const board = p.against('left', -d / 2 + 1.6, 'credenza', [1.6, 0.42, 0.78]);
  if (board) p.on(board, 0.4, 0, 'vase', [0.18, 0.18, 0.3]);
  p.hang('left', -d / 2 + 1.6, 1.3, 'pictures', [1.1, 0.03, 0.7]);
  const sofa = p.against('front', w / 2 - 1.5, 'sofa', [1.6, 0.82, 0.76], { variant: r.int(0, 3) });
  if (sofa)
    p.spot('sofa', 'the sofa', 'seat', sofa.x, sofa.z - 0.05, Math.PI, {
      seat: 0.42,
      role: 'guest',
      from: [sofa.x, sofa.z - 0.75]
    });
  p.add('plant', w / 2 - 0.36, -d / 2 + 0.38, 0, [0.5, 0.5, r.float(1.2, 1.8)]);
  p.add('coatRack', -w / 2 + 0.3, d / 2 - 1.8, quarter, [0.4, 0.4, 1.7]);
  p.add('pendant', x, z, 0, [0.44, 0.44, 0.95], { y: 1.85, solid: false });
  p.spot('window', 'the window', 'object', 0, -d / 2 + 0.7, Math.PI);
  return {
    planner: p,
    describe: `A plain, quiet room of about ${Math.round(w)} by ${Math.round(d)} metres with a table for four, a sideboard and a window.`
  };
};
