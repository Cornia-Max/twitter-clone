import { style } from './styles';
import { Planner } from '../plan';
import type { Rng } from '@/kernel/rng';
import type { Draw } from '../plan';

const quarter = Math.PI / 2;

const officeStyle = (r: Rng): ReturnType<typeof style> =>
  style(
    r,
    r.pick(['cool', 'warm', 'plain', 'cool']),
    ['carpet', 'oak', 'concrete', 'carpet', 'herringbone'],
    ['plaster', 'plaster', 'concrete', 'panel']
  );

const openPlan: Draw = (r) => {
  const w = r.float(8.2, 9.4);
  const d = r.float(6.4, 7.4);
  const look = officeStyle(r);
  const p = new Planner(r, w, d, 2.95, look);
  p.view = r.float(40, 50);
  p.door('left', d / 2 - 0.9);
  const panes = r.int(3, 5);
  p.open({
    wall: 'back',
    kind: 'window',
    at: 0.35,
    width: w - 2.2,
    sill: r.pick([0.35, 0.8]),
    head: 2.55,
    panes: [panes, 1],
    dress: r.pick(['blind', undefined, 'blind'])
  });
  p.open({ wall: 'front', kind: 'window', at: 0, width: w - 3, sill: 0.8, head: 2.5 });

  const rows = r.int(2, 3);
  const deskWide = 1.4;
  const cz = -d / 2 + r.float(2.25, 2.5);
  const x0 = w / 2 - 0.45 - rows * deskWide;
  let n = 0;
  for (let i = 0; i < rows; i++)
    for (const side of [-1, 1]) {
      const x = x0 + deskWide * (i + 0.5);
      const z = cz + side * 0.37;
      const rot = side < 0 ? Math.PI : 0;
      const desk = p.must('desk', x, z, rot, [deskWide - 0.012, 0.72, 0.73], {
        variant: 10,
        spotId: `desk-${n + 1}`
      });
      p.on(desk, r.float(-0.12, 0.12), -0.2, 'monitor', [0.61, 0.2, 0.46]);
      p.on(desk, 0.02, 0.17, 'keyboard', [0.44, 0.14, 0.02], { turn: Math.PI });
      if (r.chance(0.7))
        p.on(
          desk,
          r.pick([-0.52, 0.52]),
          r.float(0, 0.15),
          r.pick(['mug', 'papers', 'books', 'smallPlant', 'laptop']),
          [0.24, 0.2, 0.14]
        );
      n++;
      p.seat(
        `desk-${n}`,
        `the ${side < 0 ? 'window-side' : 'aisle-side'} desk, ${rows > 2 ? ['left', 'middle', 'right'][i] : i ? 'right' : 'left'}`,
        'officeChair',
        x + r.float(-0.05, 0.05),
        cz + side * 1.08,
        side < 0 ? 0 : Math.PI,
        { size: [0.6, 0.6, 0.95], seat: 0.47, top: 0.73, role: 'colleague', must: true, look: [x, 1, cz] }
      );
    }
  p.add('acousticScreen', x0 + (rows * deskWide) / 2, cz, 0, [rows * deskWide - 0.1, 0.022, 0.35], {
    y: 0.78,
    solid: false
  });

  // A round table to talk at, a board, somewhere to make coffee.
  const tx = w / 2 - r.float(1.4, 1.7);
  const tz = d / 2 - r.float(1.3, 1.45);
  const table = p.must('table', tx, tz, 0, [1.1, 1.1, 0.74], { variant: 1 });
  p.on(table, 0.1, 0.1, 'laptop', [0.32, 0.23, 0.22], { turn: r.float(0, 6) });
  p.on(table, -0.28, 0.05, 'papers', [0.24, 0.3, 0.02]);
  const chair = r.pick(['shellChair', 'chair', 'meetingChair']);
  for (const [i, [a, b, side]] of (
    [
      [-1, 0, 'left'],
      [0, -1, 'far'],
      [1, 0, 'right'],
      [0, 1, 'near']
    ] as const
  ).entries())
    p.seat(
      `meeting-${i + 1}`,
      `the meeting table, ${side} side`,
      chair,
      tx + a * 0.72,
      tz + b * 0.72,
      Math.atan2(-a, -b),
      { top: 0.74, role: 'guest', must: i < 3 }
    );
  const boardZ = -d / 2 + r.float(1.5, 1.7);
  p.hang('left', boardZ, 0.95, 'whiteboard', [1.7, 0.06, 1.05], { spotId: 'whiteboard' });
  p.spot('whiteboard', 'the whiteboard', 'object', -w / 2 + 0.75, boardZ, -quarter);
  const bar = p.against('left', boardZ + 2.0, 'credenza', [1.3, 0.45, 0.88], {
    spotId: 'coffee',
    clear: 0.6
  });
  if (bar) {
    p.on(bar, -0.3, 0, 'coffeeMaker', [0.26, 0.36, 0.36]);
    p.on(bar, 0.25, 0, 'cups', [0.36, 0.24, 0.16]);
    p.spot('coffee', 'the coffee machine', 'object', -w / 2 + 0.85, boardZ + 2.0, -quarter);
  }
  p.add('plant', -w / 2 + 0.36, -d / 2 + 0.36, 0, [0.5, 0.5, r.float(1.3, 1.9)]);
  p.add('plant', w / 2 - 0.34, d / 2 - 2.55, 0, [0.46, 0.46, r.float(1.1, 1.6)]);
  p.add('bookcase', r.float(-0.9, -0.4), d / 2 - 0.25, Math.PI, [1.2, 0.34, 0.86], { variant: 3 });
  for (const i of [-1, 1])
    p.add('linearLamp', x0 + (rows * deskWide) / 2 + i * rows * 0.32, cz, 0, [rows * 0.55, 0.07, 0.8], {
      y: 2.15,
      solid: false
    });
  return {
    planner: p,
    describe: `An open-plan office of about ${Math.round(w)} by ${Math.round(d)} metres: ${n} desks with screens back to back at a row of windows, a round meeting table, a whiteboard and a coffee corner.`
  };
};

const meetingRoom: Draw = (r) => {
  const w = r.float(6.6, 7.6);
  const d = r.float(5.4, 6.2);
  const look = officeStyle(r);
  if (r.chance(0.6))
    look.accentWall = {
      wall: 'left',
      material: r.pick(['panel', 'plaster', 'concrete']),
      tint: r.pick([look.accent, look.wood, '#8f8f8a'])
    };
  const p = new Planner(r, w, d, 2.85, look);
  p.view = r.float(40, 52);
  p.door('left', d / 2 - 0.8, { panes: [1, 1] });
  p.open({
    wall: 'back',
    kind: 'window',
    at: 0,
    width: w - 1.4,
    sill: r.pick([0.2, 0.7]),
    head: 2.5,
    panes: [r.int(3, 4), 1],
    dress: r.pick(['blind', undefined])
  });
  const side = r.int(2, 3);
  const long = side * 0.82 + 0.65;
  const x = r.float(0.25, 0.5);
  const z = r.float(-0.15, 0.1);
  const table = p.must('conferenceTable', x, z, 0, [long, 1.12, 0.74], { variant: r.int(0, 4) });
  p.on(table, 0, 0, 'conferencePhone', [0.24, 0.24, 0.06]);
  const chair = r.pick(['meetingChair', 'officeChair', 'meetingChair']);
  let n = 0;
  for (let i = 0; i < side; i++)
    for (const row of [-1, 1]) {
      const sx = x + (i - (side - 1) / 2) * 0.82;
      n++;
      p.seat(
        `seat-${n}`,
        `the ${row < 0 ? 'window' : 'near'} side of the table, ${side > 2 ? ['left', 'middle', 'right'][i] : i ? 'right' : 'left'} chair`,
        chair,
        sx,
        z + row * 0.82,
        row < 0 ? 0 : Math.PI,
        { size: [0.58, 0.58, 0.9], top: 0.74, role: row < 0 ? 'host' : 'guest', must: true }
      );
      if (r.chance(0.55))
        p.on(table, sx - x, row * 0.32, r.pick(['laptop', 'papers', 'mug', 'papers']), [0.3, 0.23, 0.2], {
          turn: row < 0 ? Math.PI : 0
        });
    }
  p.seat('head', 'the head of the table', chair, x + long / 2 + 0.28, z, -quarter, {
    size: [0.58, 0.58, 0.9],
    top: 0.74,
    role: 'chair',
    must: true
  });
  p.hang('left', -0.45, 1.0, 'screen', [1.55, 0.06, 0.9], { spotId: 'screen' });
  p.spot('screen', 'the screen on the wall', 'object', -w / 2 + 0.75, -0.45, -quarter, {
    from: [-w / 2 + 0.7, 0.5]
  });
  const cabinet = p.against('front', w / 2 - 1.6, 'credenza', [1.7, 0.42, 0.75]);
  if (cabinet) {
    p.on(cabinet, -0.5, 0, 'jug', [0.34, 0.2, 0.26]);
    p.on(cabinet, 0.45, 0, 'smallPlant', [0.24, 0.24, 0.32]);
  }
  p.add('flipchart', w / 2 - 0.5, -d / 2 + 0.55, -0.5, [0.7, 0.6, 1.75], { spotId: 'flipchart' });
  p.add('plant', -w / 2 + 0.36, -d / 2 + 0.36, 0, [0.5, 0.5, r.float(1.3, 1.9)]);
  p.add('linearLamp', x, z, 0, [long * 0.72, 0.08, 0.75], { y: 2.1, solid: false });
  return {
    planner: p,
    describe: `A meeting room of about ${Math.round(w)} by ${Math.round(d)} metres with a long table for ${n + 1}, a screen on one wall and windows along the other.`
  };
};

const cornerOffice: Draw = (r) => {
  const w = r.float(6.4, 7.4);
  const d = r.float(5.6, 6.4);
  const look = style(
    r,
    r.pick(['formal', 'warm', 'cool']),
    ['walnut', 'herringbone', 'carpet', 'oak'],
    ['plaster', 'panel', 'wainscot']
  );
  const p = new Planner(r, w, d, 2.95, look);
  p.view = r.float(40, 50);
  p.door('left', d / 2 - 0.85);
  p.open({
    wall: 'back',
    kind: 'glazing',
    at: 0.45,
    width: w - 1.5,
    sill: 0.12,
    head: 2.75,
    panes: [r.int(3, 5), 1],
    dress: r.pick([undefined, 'curtain'])
  });
  p.open({
    wall: 'left',
    kind: 'window',
    at: -d / 2 + 1.35,
    width: 1.7,
    sill: 0.12,
    head: 2.75,
    panes: [2, 1]
  });
  p.open({ wall: 'right', kind: 'window', at: 0, width: 3, sill: 0.3, head: 2.7 });
  const x = r.float(0.7, 1.1);
  const z = -d / 2 + r.float(1.65, 1.85);
  const desk = p.must('executiveDesk', x, z, 0, [r.float(1.75, 2.0), 0.85, 0.75], { variant: r.int(0, 3) });
  p.on(desk, 0.58, 0.02, 'monitor', [0.55, 0.2, 0.42], { turn: Math.PI - 0.4 });
  p.on(desk, -0.05, -0.16, 'laptop', [0.32, 0.23, 0.22], { turn: Math.PI });
  p.on(desk, -0.62, 0.05, 'deskLamp', [0.2, 0.2, 0.46], { turn: 0.5 });
  p.on(desk, 0.1, 0.2, 'papers', [0.24, 0.3, 0.03]);
  p.seat('desk', 'behind the desk', 'officeChair', x, z - 0.82, 0, {
    size: [0.64, 0.64, 1.12],
    seat: 0.48,
    top: 0.75,
    role: 'host',
    variant: 90,
    must: true
  });
  const chair = r.pick(['dinerChair', 'meetingChair', 'armChairWood']);
  for (const [i, dx] of [-0.45, 0.45].entries())
    p.seat(
      `visitor-${i + 1}`,
      `the ${i ? 'right' : 'left'} chair in front of the desk`,
      chair,
      x + dx,
      z + 0.82,
      Math.PI,
      { size: [0.56, 0.56, 0.84], top: 0.75, role: 'guest', must: true, under: 0.05 }
    );
  const sz = d / 2 - 1.95;
  const sofa = p.add('sofa', w / 2 - 1.55, d / 2 - 0.5, Math.PI, [1.8, 0.84, 0.76], { variant: r.int(0, 3) });
  if (sofa) {
    p.spot('sofa', 'the sofa', 'seat', sofa.x, sofa.z - 0.05, Math.PI, {
      seat: 0.42,
      role: 'guest',
      from: [sofa.x - 1.1, sofa.z - 0.55]
    });
    const low = p.add('coffeeTable', sofa.x, sofa.z - 1.0, 0, [0.8, 0.5, 0.38]);
    if (low) p.on(low, 0, 0, 'books', [0.28, 0.22, 0.07]);
  }
  p.against('left', sz - 0.7, 'bookcase', [1.5, 0.34, 2.05], { spotId: 'books' });
  p.add('rug', x, z + 0.3, 0, [2.9, 2.6, 0.012], { solid: false });
  p.add('plant', w / 2 - 0.36, -d / 2 + 0.4, 0, [0.5, 0.5, r.float(1.4, 2)]);
  p.add('floorLamp', -w / 2 + 0.35, -d / 2 + 0.4, 0, [0.38, 0.38, 1.62]);
  p.spot('window', 'the window', 'object', w / 2 - 1.0, -d / 2 + 0.55, Math.PI, {
    from: [-w / 2 + 1.1, -d / 2 + 0.8]
  });
  return {
    planner: p,
    describe: `A corner office of about ${Math.round(w)} by ${Math.round(d)} metres with floor-high windows, a big desk with two chairs in front of it, a wall of books and a sofa.`
  };
};

export const office: Draw = (r, o) =>
  r.weighted([
    { item: openPlan, weight: 4 },
    { item: meetingRoom, weight: 3 },
    { item: cornerOffice, weight: 3 }
  ])(r, o);

/** Racks along two walls around a cold aisle one can look into. */
export const datacenter: Draw = (r, { racks }) => {
  const deep = 1.05;
  const wide = 0.6;
  const side = r.int(5, 6);
  const back = Math.max(r.int(8, 10), racks - side);
  const w = Math.max(8.6, back * wide + deep + 1.5);
  const d = Math.max(6.8, side * wide + 3.1);
  const look = style(r, 'plain', ['raised'], [r.pick(['plaster', 'concrete', 'metal'] as const)]);
  look.wallTint = r.pick(['#dfe2e3', '#cfd4d6', '#e6e6e2', '#b9bec1']);
  look.metal = r.pick(['#1d1f21', '#26292c', '#e4e5e4', '#17191b']);
  look.accent = r.pick(['#2f6f9e', '#d08a2e', '#4a7f5a', '#8a3b3b']);
  const p = new Planner(r, w, d, 3.1, look);
  p.view = r.float(42, 50);
  p.door('left', d / 2 - 0.85, { width: 1.1, head: 2.15 });
  const bx = w / 2 - 0.35 - (back * wide) / 2;
  const bz = -d / 2 + 0.55 + deep / 2;
  const height = r.pick([2.05, 2.2]);
  for (let i = 0; i < back; i++) {
    const x = bx + (i - (back - 1) / 2) * wide;
    p.must('rack', x, bz, 0, [wide - 0.006, deep, height], { variant: r.int(0, 9999), spotId: undefined });
    p.bays.push({ x, z: bz, rot: 0 });
  }
  const sx = -w / 2 + 0.5 + deep / 2;
  const sz0 = bz + deep / 2 + 0.35;
  for (let i = 0; i < side; i++) {
    const z = sz0 + wide * (i + 0.5);
    p.add('rack', sx, z, quarter, [wide - 0.006, deep, height], { variant: r.int(0, 9999) });
    p.bays.push({ x: sx, z, rot: quarter });
  }
  p.add('cableTray', bx, bz + 0.05, 0, [back * wide + 0.6, 0.42, 0.12], { y: height + 0.35, solid: false });
  p.add('cableTray', sx - 0.05, sz0 + (side * wide) / 2 - 0.2, quarter, [side * wide + 0.8, 0.42, 0.12], {
    y: height + 0.35,
    solid: false
  });
  const cool = p.must('crac', w / 2 - 0.5, 0.35, -quarter, [1.7, 0.85, 1.95], {
    spotId: 'cooling',
    clear: 0.6
  });
  p.spot('cooling', 'the cooling unit', 'object', cool.x - 1.0, cool.z, quarter);
  const ups = p.add('ups', w / 2 - 0.5, d / 2 - 1.2, -quarter, [1.2, 0.8, 1.8], { spotId: 'power' });
  if (ups) p.spot('power', 'the UPS and power distribution', 'object', ups.x - 0.95, ups.z, quarter);
  const cart = p.must(
    'crashCart',
    r.float(-0.1, 0.5),
    r.float(0.6, 0.9),
    r.pick([0, quarter]),
    [0.75, 0.5, 1.0],
    { spotId: 'console' }
  );
  p.on(cart, 0, 0, 'laptop', [0.34, 0.24, 0.23], { y: 1.0, turn: 0 });
  const [fx, fz] = [Math.sin(cart.rot), Math.cos(cart.rot)];
  p.spot(
    'console',
    'the console trolley',
    'object',
    cart.x + fx * 0.65,
    cart.z + fz * 0.65,
    cart.rot + Math.PI,
    { top: 1.0 }
  );
  p.spot('aisle', 'the cold aisle in front of the racks', 'stand', bx + 1.2, bz + 1.35, Math.PI, {
    role: 'technician'
  });
  p.spot('aisle-2', 'the other end of the cold aisle', 'stand', bx - 1.3, bz + 1.5, Math.PI, {
    role: 'technician'
  });
  const bench = p.add('workbench', -0.6, d / 2 - 0.42, Math.PI, [1.7, 0.7, 0.9], { spotId: 'bench' });
  if (bench) {
    p.on(bench, -0.35, 0, 'server', [0.45, 0.62, 0.09]);
    p.on(bench, 0.5, -0.05, 'toolbox', [0.36, 0.2, 0.2]);
    p.spot('bench', 'the workbench with spare parts', 'object', bench.x, bench.z - 0.75, 0, {
      top: 0.9,
      role: 'technician'
    });
  }
  p.add('extinguisher', -w / 2 + 0.15, d / 2 - 1.7, quarter, [0.18, 0.18, 0.55]);
  return {
    planner: p,
    describe: `A server room with ${p.bays.length} racks in two rows around a cold aisle, a raised floor, cable trays overhead, a cooling unit, a UPS and a trolley with a console.`
  };
};
