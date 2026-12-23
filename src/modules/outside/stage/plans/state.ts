import { Planner } from '../plan';
import { style } from './styles';
import type { Draw } from '../plan';

const quarter = Math.PI / 2;

/** Where a head of government receives somebody: nobody draws a number here. */
export const audience: Draw = (r) => {
  const w = r.float(7.6, 8.4);
  const d = r.float(6.4, 7);
  const look = style(r, 'formal', ['herringbone', 'walnut', 'carpet'], ['wainscot', 'plaster', 'wainscot']);
  if (look.floor === 'carpet') look.floorTint = r.pick(['#3a4a58', '#6a6257', '#4a5344']);
  look.metal = '#a98a55';
  const p = new Planner(r, w, d, 3.5, look);
  p.view = r.float(42, 52);
  p.door('left', d / 2 - 1.0, { width: 1.3, head: 2.4, panes: [2, 1] });
  const x = r.float(0.2, 0.5);
  for (const dx of [-1.5, 0, 1.5])
    p.open({
      wall: 'back',
      kind: 'window',
      at: x + dx,
      width: 1,
      sill: 0.55,
      head: 3,
      panes: [2, 4],
      dress: 'curtain'
    });
  p.open({ wall: 'front', kind: 'window', at: 0, width: 3, sill: 0.8, head: 2.8 });
  const z = -d / 2 + 1.75;
  const desk = p.must('executiveDesk', x, z, 0, [2.05, 0.95, 0.77], { variant: r.int(0, 3) });
  p.on(desk, -0.75, -0.05, 'deskLamp', [0.2, 0.2, 0.46], { turn: 2.6 });
  p.on(desk, 0.05, 0.02, 'papers', [0.24, 0.3, 0.03], { variant: 1 });
  p.on(desk, 0.6, 0.05, 'papers', [0.24, 0.3, 0.07]);
  p.seat('desk', 'behind the big desk', 'officeChair', x, z - 0.86, 0, {
    size: [0.68, 0.66, 1.16],
    seat: 0.48,
    top: 0.77,
    role: 'host',
    variant: 90,
    must: true
  });
  for (const [i, dx] of [-0.5, 0.5].entries())
    p.seat(
      `visitor-${i + 1}`,
      `the ${i ? 'right' : 'left'} chair in front of the desk`,
      'dinerChair',
      x + dx,
      z + 0.9,
      Math.PI,
      { size: [0.54, 0.54, 0.88], top: 0.77, role: 'guest', must: true, under: 0.05 }
    );
  p.add('flag', x - 2.3, -d / 2 + 0.4, 0, [0.4, 0.4, 2.4], { variant: 1 });
  p.add('flag', x + 2.3, -d / 2 + 0.4, 0, [0.4, 0.4, 2.4], { variant: 2 });
  p.hang('left', -0.4, 1.6, 'seal', [0.8, 0.06, 0.8]);
  p.against('left', -d / 2 + 1.7, 'bookcase', [1.5, 0.34, 2.2], { variant: 7 });
  const sofa = p.add('sofa', w / 2 - 0.55, 0.9, -quarter, [1.9, 0.82, 0.76], { variant: 2 });
  if (sofa)
    for (const [i, dz] of [-0.45, 0.45].entries())
      p.spot(
        `sofa-${i + 1}`,
        `the sofa by the wall, ${i ? 'left' : 'right'} side`,
        'seat',
        sofa.x - 0.05,
        sofa.z + dz,
        -quarter,
        { seat: 0.42, role: 'guest', from: [sofa.x - 0.75, sofa.z + dz] }
      );
  p.add('sideTable', w / 2 - 0.4, 2.2, -quarter, [0.45, 0.45, 0.55]);
  p.add('rug', x, z + 1.5, 0, [3.4, 2.6, 0.012], { solid: false, variant: 3 });
  p.spot('aide', 'by the door, where the aide waits', 'stand', -w / 2 + 0.7, d / 2 - 2.35, quarter, {
    role: 'aide'
  });
  p.spot('window', 'by the window', 'stand', w / 2 - 1.0, -d / 2 + 1.1, Math.PI);
  return {
    planner: p,
    describe: `The office of a head of government, about ${Math.round(w)} by ${Math.round(d)} metres: a big desk in front of three tall windows, two flags, two chairs for visitors, a sofa by the wall, and an aide by the door.`
  };
};

/** A committee in public: they sit higher than whoever answers. */
export const hearing: Draw = (r) => {
  const w = r.float(9.6, 10.6);
  const d = r.float(8, 8.8);
  const look = style(r, 'formal', ['carpet', 'walnut'], ['wainscot', 'panel']);
  if (look.floor === 'carpet') look.floorTint = r.pick(['#5a2f33', '#3a4a58', '#4a5344']);
  look.accentWall = { wall: 'back', material: 'panel', tint: look.wood };
  look.metal = '#a98a55';
  const p = new Planner(r, w, d, 3.8, look);
  p.view = r.float(44, 56);
  p.door('left', d / 2 - 1.05, { width: 1.5, head: 2.4, panes: [2, 1] });
  p.open({ wall: 'left', kind: 'window', at: -d / 2 + 2, width: 1.2, sill: 1.2, head: 3.2, panes: [2, 3] });
  p.open({ wall: 'front', kind: 'window', at: 0, width: 4, sill: 1.3, head: 3.2 });
  const z = -d / 2 + 1.7;
  const wide = 1.55;
  for (const i of [0, 1, 2, 3, 4]) {
    const x = (i - 2) * wide;
    const desk = p.must('conferenceTable', x, z, 0, [wide - 0.02, 0.7, 0.78], { variant: 1 });
    p.on(desk, -0.3, 0.05, 'papers', [0.24, 0.3, 0.05]);
    p.seat(
      i === 2 ? 'chair' : `member-${i < 2 ? i + 1 : i}`,
      i === 2 ? 'the middle of the long table, for whoever chairs' : `the long table, seat ${i + 1}`,
      'officeChair',
      x,
      z - 0.75,
      0,
      { size: [0.62, 0.62, 1.1], seat: 0.48, top: 0.78, role: 'member', variant: 90, must: true }
    );
  }
  p.hang('back', 0, 2.1, 'seal', [0.95, 0.06, 0.95]);
  p.add('flag', -w / 2 + 0.5, -d / 2 + 0.35, 0, [0.4, 0.4, 2.5], { variant: 1 });
  p.add('flag', w / 2 - 0.5, -d / 2 + 0.35, 0, [0.4, 0.4, 2.5], { variant: 2 });
  const tz = 0.35;
  const table = p.must('conferenceTable', 0, tz, 0, [2, 0.8, 0.75], { variant: 1 });
  p.on(table, -0.1, -0.1, 'papers', [0.24, 0.3, 0.04]);
  p.on(table, 0.7, -0.1, 'jug', [0.3, 0.18, 0.24]);
  for (const [i, dx] of [-0.45, 0.45].entries())
    p.seat(
      i ? 'counsel' : 'witness',
      i ? 'the chair next to the witness, for a lawyer' : 'the chair at the table for witnesses',
      'dinerChair',
      dx,
      tz + 0.68,
      Math.PI,
      { size: [0.52, 0.52, 0.88], top: 0.75, role: i ? 'counsel' : 'guest', must: true }
    );
  for (const [i, x] of [-1.6, 1.9].entries()) {
    const bench = p.must('pew', x, d / 2 - 0.62, Math.PI, [2.9, 0.58, 0.95]);
    for (const [j, dx] of [0.9, 0, -0.9].entries())
      p.spot(
        `public-${i * 3 + j + 1}`,
        `the benches for the public, ${i ? 'right' : 'left'}, seat ${j + 1}`,
        'seat',
        x + dx,
        bench.z - 0.03,
        Math.PI,
        { role: 'public', seat: 0.45, from: [x + dx, bench.z - 0.65] }
      );
  }
  return {
    planner: p,
    describe: `A hearing room of about ${Math.round(w)} by ${Math.round(d)} metres: a long table with five seats for the committee, a small table with a microphone and water for the witness opposite, two flags, and benches for the public and the press.`
  };
};

/** Where somebody is locked up: benches along the walls, a table, a window one cannot look out of. */
export const cell: Draw = (r) => {
  const w = r.float(5.2, 6.4);
  const d = r.float(5, 6);
  const look = style(r, 'plain', ['concrete', 'terrazzo'], ['concrete', 'plaster', 'tile']);
  look.wallTint = r.pick(['#d5d8d2', '#cfd3d4', '#dcd8cb', '#c9cfc6']);
  look.metal = r.pick(['#6f757a', '#4e5458', '#8a8f92']);
  look.lampWarmth = r.float(0.15, 0.3);
  const p = new Planner(r, w, d, r.float(2.8, 3.1), look);
  p.view = r.float(38, 48);
  p.door('left', d / 2 - 1, { width: 1, head: 2.1, panes: [1, 1] });
  p.open({
    wall: 'back',
    kind: 'window',
    at: r.float(-0.6, 0.6),
    width: r.float(1, 1.4),
    sill: 2,
    head: 2.55,
    panes: [r.int(6, 8), 1]
  });
  const bench = p.must('pew', 0, -d / 2 + 0.42, 0, [Math.min(2.9, w - 1.6), 0.58, 0.95]);
  for (const [i, dx] of [-0.85, 0, 0.85].entries())
    p.spot(
      `bunk-${i + 1}`,
      `the bench under the window, ${['left end', 'middle', 'right end'][i]}`,
      'seat',
      dx,
      bench.z + 0.03,
      0,
      { role: i === 1 ? 'the player' : 'inmate', seat: 0.45, from: [dx, bench.z + 0.65] }
    );
  const side = p.must('bench', w / 2 - 0.32, 0.5, -quarter, [1.6, 0.42, 0.45]);
  p.spot('side', 'the bench along the wall', 'seat', side.x - 0.03, side.z, -quarter, {
    role: 'inmate',
    seat: 0.45,
    from: [side.x - 0.7, side.z]
  });
  p.spot(
    'hatch',
    'at the door with the hatch, where the officer stands',
    'stand',
    -w / 2 + 0.8,
    d / 2 - 2,
    quarter,
    {
      role: 'officer'
    }
  );
  return {
    planner: p,
    describe: `A room somebody is locked in, about ${Math.round(w)} by ${Math.round(d)} metres: bare walls, a bench under a high barred window, another along the wall, a heavy door with a hatch, one lamp that never quite goes out.`
  };
};
