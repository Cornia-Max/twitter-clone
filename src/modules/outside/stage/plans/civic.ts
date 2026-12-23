import { style } from './styles';
import { Planner } from '../plan';
import type { Draw } from '../plan';

const quarter = Math.PI / 2;

export const bank: Draw = (r) => {
  const w = r.float(8, 9);
  const d = r.float(6.4, 7.2);
  const look = style(
    r,
    r.pick(['formal', 'cool', 'plain']),
    ['marble', 'terrazzo', 'marble', 'carpet'],
    ['plaster', 'panel', 'wainscot']
  );
  look.accentWall = {
    wall: 'back',
    material: r.pick(['panel', 'plaster']),
    tint: r.pick([look.accent, look.wood])
  };
  const p = new Planner(r, w, d, 3.2, look);
  p.view = r.float(40, 50);
  p.door('left', d / 2 - 1.05, { width: 1.5, head: 2.35, panes: [2, 1] });
  p.open({
    wall: 'left',
    kind: 'window',
    at: -0.7,
    width: 2.0,
    sill: 0.7,
    head: 2.7,
    panes: [2, 1],
    dress: 'blind'
  });
  p.open({ wall: 'front', kind: 'window', at: 0, width: 4, sill: 0.7, head: 2.7 });
  const windows = 2;
  const long = 3.4;
  const cx = -w / 2 + 0.7 + long / 2;
  const cz = -d / 2 + 1.55;
  p.must('tellerCounter', cx, cz, 0, [long, 0.7, 1.08], { tint: look.wood, variant: r.int(0, 3) });
  for (let i = 0; i < windows; i++) {
    const x = cx + (i - 0.5) * 1.6;
    const which = i ? 'right' : 'left';
    p.spot(`teller-${i + 1}`, `behind the ${which} teller window`, 'counter', x, cz - 0.7, 0, {
      role: 'teller',
      top: 0.9
    });
    p.spot(`window-${i + 1}`, `the ${which} teller window`, 'stand', x, cz + 0.78, Math.PI, {
      role: 'customer',
      top: 1.08
    });
  }
  p.reserve(cx, cz + 0.9, long, 1.1);
  p.hang('back', cx, 2.35, 'signBand', [2.4, 0.05, 0.34]);
  for (const x of [cx - 1.0, cx + 0.05, cx + 1.1]) p.add('queuePost', x, cz + 1.85, 0, [0.3, 0.3, 0.95]);

  const ax = w / 2 - 1.6;
  const az = -d / 2 + 1.75;
  const desk = p.must('desk', ax, az, Math.PI, [1.5, 0.75, 0.74], { variant: 2 });
  p.on(desk, -0.45, -0.02, 'monitor', [0.52, 0.2, 0.42], { turn: 0.4 });
  p.on(desk, 0.15, -0.1, 'papers', [0.24, 0.3, 0.03]);
  p.seat('adviser', "behind the adviser's desk", 'officeChair', ax, az - 0.76, 0, {
    size: [0.62, 0.62, 1.0],
    seat: 0.47,
    top: 0.74,
    role: 'adviser',
    must: true
  });
  for (const [i, dx] of [-0.36, 0.36].entries())
    p.seat(
      `client-${i + 1}`,
      `the ${i ? 'right' : 'left'} chair at the adviser's desk`,
      'meetingChair',
      ax + dx,
      az + 0.78,
      Math.PI,
      { size: [0.56, 0.56, 0.86], top: 0.74, role: 'customer', must: true }
    );
  p.add('glassScreen', ax - 1.35, az, quarter, [2.2, 0.06, 2.0]);

  const sx = w / 2 - 1.55;
  const sofa = p.add('sofa', sx, d / 2 - 0.55, Math.PI, [1.8, 0.82, 0.76], { variant: 2 });
  if (sofa)
    for (const [i, dx] of [0.42, -0.42].entries())
      p.spot(
        `waiting-${i + 1}`,
        `the waiting sofa, ${i ? 'left' : 'right'} side`,
        'seat',
        sx + dx,
        sofa.z - 0.05,
        Math.PI,
        { seat: 0.42, role: 'customer', from: [sx + dx * 2, sofa.z - 0.75] }
      );
  p.add('brochures', w / 2 - 0.25, 0.75, -quarter, [0.5, 0.36, 1.5]);
  p.against('front', -w / 2 + 1.7, 'atm', [0.72, 0.62, 1.55], { spotId: 'atm', clear: 0.6 });
  p.spot('atm', 'the cash machine', 'object', -w / 2 + 1.7, d / 2 - 1.15, 0);
  p.add('plant', w / 2 - 0.35, -d / 2 + 0.36, 0, [0.5, 0.5, r.float(1.4, 1.9)]);
  p.add('plant', w / 2 - 0.32, d / 2 - 0.35, 0, [0.44, 0.44, r.float(1.1, 1.6)]);
  p.add('pendant', cx - 0.8, cz, 0, [0.3, 0.3, 0.85], { y: 2.35, solid: false });
  p.add('pendant', cx + 0.8, cz, 0, [0.3, 0.3, 0.85], {
    y: 2.35,
    solid: false,
    variant: p.items.at(-1)?.variant
  });
  return {
    planner: p,
    describe: `A bank branch of about ${Math.round(w)} by ${Math.round(d)} metres: two teller windows behind glass, an adviser's desk with two chairs, a waiting sofa and a cash machine.`
  };
};

export const court: Draw = (r) => {
  const w = r.float(10, 11);
  const d = r.float(8.4, 9.2);
  const look = style(
    r,
    'formal',
    ['carpet', 'herringbone', 'walnut', 'marble'],
    ['wainscot', 'panel', 'wainscot']
  );
  if (look.floor === 'carpet') look.floorTint = r.pick(['#5a2f33', '#3a4a58', '#4a5344', '#6a6257']);
  look.accentWall = { wall: 'back', material: 'panel', tint: look.wood };
  look.metal = '#a98a55';
  const p = new Planner(r, w, d, 3.7, look);
  p.view = r.float(44, 58);
  p.door('left', d / 2 - 1.05, { width: 1.5, head: 2.4, panes: [2, 1] });
  for (const z of [-d / 2 + 1.7, -d / 2 + 3.6])
    p.open({ wall: 'left', kind: 'window', at: z, width: 1.1, sill: 1.35, head: 3.2, panes: [2, 3] });
  p.open({ wall: 'front', kind: 'window', at: 0, width: 4, sill: 1.3, head: 3.2 });

  const bz = -d / 2 + 1.15;
  p.must('judgeBench', 0, bz, 0, [2.7, 1.7, 1.55]);
  p.spot('judge', "the judge's bench", 'counter', 0, bz - 0.3, 0, {
    role: 'judge',
    seat: 0.92,
    top: 1.2,
    from: [1.7, bz - 0.1]
  });
  p.hang('back', 0, 2.25, 'seal', [0.95, 0.06, 0.95]);
  p.add('flag', -1.75, -d / 2 + 0.35, 0, [0.4, 0.4, 2.5], { variant: 1 });
  p.add('flag', 1.95, -d / 2 + 0.35, 0, [0.4, 0.4, 2.5], { variant: 2 });
  p.must('witnessStand', -2.35, bz + 0.45, 0.0, [1.0, 1.0, 1.0]);
  p.spot('witness', 'the witness stand', 'seat', -2.35, bz + 0.35, 0.25, {
    role: 'witness',
    seat: 0.6,
    top: 1,
    from: [-2.35, bz + 1.35]
  });
  const clerk = p.must('desk', 1.0, bz + 1.35, 0, [1.4, 0.6, 0.74], { variant: 2 });
  p.on(clerk, -0.35, 0, 'monitor', [0.5, 0.2, 0.4], { turn: Math.PI - 0.3 });
  p.on(clerk, 0.3, 0.05, 'papers', [0.24, 0.3, 0.06]);
  p.spot('clerk', "the clerk's desk", 'counter', 1.85, bz + 1.0, 0.5, { role: 'clerk' });

  const jz = 0.35;
  const jx = w / 2 - 1.05;
  p.must('juryBox', jx, jz - 0.7, -quarter, [3.6, 1.75, 1.0]);
  let juror = 0;
  for (const row of [0, 1])
    for (let i = 0; i < 4; i++)
      p.spot(
        `juror-${++juror}`,
        `the jury box, ${row ? 'back' : 'front'} row, seat ${i + 1}`,
        'seat',
        jx - 0.18 + row * 0.72,
        jz - 0.7 + (i - 1.5) * 0.78,
        -quarter,
        { role: 'juror', seat: 0.6 + row * 0.18, from: [jx - 1.3, jz - 0.7 + (i - 1.5) * 0.78] }
      );

  const tz = 0.75;
  for (const [side, x] of [
    ['plaintiff', -2.1],
    ['defendant', 0.75]
  ] as const) {
    const table = p.must('conferenceTable', x, tz, 0, [1.9, 0.8, 0.75], { variant: 1 });
    p.on(table, -0.45, 0.05, 'papers', [0.24, 0.3, 0.05]);
    p.on(table, 0.5, 0.05, r.pick(['laptop', 'papers', 'books']), [0.3, 0.23, 0.2], { turn: 0 });
    p.on(table, 0.05, -0.15, 'jug', [0.3, 0.18, 0.24]);
    for (const [i, dx] of [-0.45, 0.45].entries())
      p.seat(
        `${side}-${i + 1}`,
        `the ${side}'s table, ${i ? 'right' : 'left'} chair`,
        'dinerChair',
        x + dx,
        tz + 0.68,
        Math.PI,
        { size: [0.52, 0.52, 0.88], top: 0.75, role: i ? 'counsel' : side, must: true }
      );
  }
  p.must('lectern', -0.68, -0.55, Math.PI, [0.56, 0.45, 1.12]);
  p.spot('lectern', 'the lectern facing the bench', 'stand', -0.68, 0.0, Math.PI, {
    role: 'counsel',
    top: 1.1,
    from: [-0.68, 0.0]
  });

  const railZ = d / 2 - 1.85;
  p.add('rail', -w / 2 + 2.35 + 1.6, railZ, 0, [3.0, 0.1, 0.85]);
  p.add('rail', w / 2 - 1.75, railZ, 0, [3.3, 0.1, 0.85]);
  for (const [i, x] of [-w / 2 + 4.0, w / 2 - 1.9].entries()) {
    const bench = p.must('pew', x, d / 2 - 0.62, Math.PI, [2.9, 0.58, 0.95]);
    for (const [j, dx] of [0.9, 0, -0.9].entries())
      p.spot(
        `gallery-${i * 3 + j + 1}`,
        `the public gallery, ${i ? 'right' : 'left'} bench, seat ${j + 1}`,
        'seat',
        x + dx,
        bench.z - 0.03,
        Math.PI,
        { role: 'public', seat: 0.45, from: [x + dx, bench.z - 0.65] }
      );
  }
  p.spot('bailiff', 'by the wall next to the bench', 'stand', -w / 2 + 0.75, 0.3, quarter, {
    role: 'bailiff'
  });
  return {
    planner: p,
    describe: `A courtroom of about ${Math.round(w)} by ${Math.round(d)} metres: a raised judge's bench with a witness stand beside it, tables for plaintiff and defendant, a lectern, a jury box and two benches for the public behind a rail.`
  };
};

export const notary: Draw = (r) => {
  const w = r.float(5.8, 6.6);
  const d = r.float(5, 5.6);
  const look = style(
    r,
    r.pick(['formal', 'warm']),
    ['herringbone', 'walnut', 'carpet', 'oak'],
    ['wainscot', 'plaster', 'panel']
  );
  const p = new Planner(r, w, d, 2.95, look);
  p.view = r.float(40, 50);
  p.door('left', d / 2 - 0.85);
  p.open({
    wall: 'left',
    kind: 'window',
    at: -d / 2 + 1.5,
    width: 1.3,
    sill: 0.85,
    head: 2.5,
    panes: [2, 3],
    dress: r.pick(['curtain', 'blind'])
  });
  p.open({ wall: 'front', kind: 'window', at: 0, width: 1.6, sill: 0.8, head: 2.4 });
  const x = r.float(0.35, 0.6);
  const z = -d / 2 + r.float(1.6, 1.75);
  const desk = p.must('executiveDesk', x, z, 0, [1.75, 0.82, 0.76], { variant: r.int(0, 3) });
  p.on(desk, -0.6, -0.05, 'deskLamp', [0.2, 0.2, 0.46], { turn: 2.6 });
  p.on(desk, 0.55, -0.02, 'monitor', [0.5, 0.2, 0.4], { turn: Math.PI - 0.45 });
  p.on(desk, 0, 0.12, 'papers', [0.24, 0.3, 0.02], { variant: 1 });
  p.on(desk, 0.02, -0.2, 'papers', [0.24, 0.3, 0.05]);
  p.on(desk, -0.33, 0.12, 'sealPress', [0.12, 0.22, 0.2], { spotId: 'seal' });
  p.seat('desk', "behind the notary's desk", 'officeChair', x, z - 0.8, 0, {
    size: [0.64, 0.64, 1.12],
    seat: 0.48,
    top: 0.76,
    role: 'notary',
    variant: 90,
    must: true
  });
  for (const [i, dx] of [-0.42, 0.42].entries())
    p.seat(
      `visitor-${i + 1}`,
      `the ${i ? 'right' : 'left'} chair in front of the desk`,
      'dinerChair',
      x + dx,
      z + 0.8,
      Math.PI,
      { size: [0.54, 0.54, 0.88], top: 0.76, role: 'guest', must: true, under: 0.05 }
    );
  p.against('back', x + 0.95, 'bookcase', [1.7, 0.34, 2.15], { variant: 7 });
  p.against('back', x - 1.15, 'bookcase', [1.3, 0.34, 2.15], { variant: 7 });
  p.hang('back', x - 0.12, 1.45, 'certificates', [0.5, 0.03, 0.8]);
  p.seat('witness', 'the chair by the wall, for a witness', 'dinerChair', w / 2 - 0.45, 0.45, -quarter, {
    size: [0.54, 0.54, 0.88],
    role: 'witness'
  });
  p.add('sideTable', w / 2 - 0.4, 1.15, -quarter, [0.45, 0.45, 0.55]);
  const files = p.against('front', w / 2 - 1.5, 'filing', [1.4, 0.45, 1.05]);
  if (files) p.on(files, 0.3, 0, 'smallPlant', [0.24, 0.24, 0.34]);
  p.add('rug', x, z + 0.75, 0, [2.6, 2.3, 0.012], { solid: false, variant: 3 });
  p.add('plant', -w / 2 + 0.36, -d / 2 + 0.36, 0, [0.48, 0.48, r.float(1.1, 1.6)]);
  p.add('coatRack', -w / 2 + 0.3, d / 2 - 1.75, quarter, [0.4, 0.4, 1.7]);
  p.spot('seal', 'the desk with the embossing press', 'object', x - 1.25, z + 0.35, quarter, {
    from: [x - 1.35, z + 0.35]
  });
  return {
    planner: p,
    describe: `A notary's office of about ${Math.round(w)} by ${Math.round(d)} metres: a heavy desk with two chairs in front of it, shelves of bound volumes, an embossing press on the desk and a chair for a witness.`
  };
};

export const government: Draw = (r) => {
  const w = r.float(8.4, 9.4);
  const d = r.float(6.6, 7.4);
  const look = style(
    r,
    'plain',
    ['tile', 'terrazzo', 'carpet', 'tile'],
    ['plaster', 'tile', 'plaster', 'panel']
  );
  if (look.floor === 'tile') look.floorTint = r.pick(['#cfccc2', '#b9bcb8', '#c9c0ae']);
  const p = new Planner(r, w, d, 3, look);
  p.view = r.float(40, 50);
  p.door('left', d / 2 - 1.0, { width: 1.5, head: 2.2, panes: [2, 1] });
  p.open({
    wall: 'left',
    kind: 'window',
    at: -0.4,
    width: 1.9,
    sill: 1.0,
    head: 2.5,
    panes: [3, 1],
    dress: 'blind'
  });
  p.open({ wall: 'front', kind: 'window', at: 0, width: 4, sill: 1, head: 2.5 });
  const n = 3;
  const pitch = r.float(1.75, 1.9);
  const cz = -d / 2 + 2.05;
  const cx = 0.25;
  for (let i = 0; i < n; i++) {
    const x = cx + (i - 1) * pitch;
    const desk = p.must('serviceDesk', x, cz, 0, [pitch - 0.02, 0.8, 0.76], {
      variant: i + 1,
      tint: look.accent,
      text: String(i + 1)
    });
    p.on(desk, 0.42, -0.12, 'monitor', [0.5, 0.2, 0.42], { turn: Math.PI - 0.35 });
    p.on(desk, -0.3, -0.15, 'papers', [0.24, 0.3, r.float(0.02, 0.09)]);
    p.seat(`officer-${i + 1}`, `behind counter ${i + 1}`, 'officeChair', x, cz - 0.78, 0, {
      size: [0.6, 0.6, 0.95],
      seat: 0.47,
      top: 0.76,
      role: 'officer',
      must: true
    });
    p.seat(`counter-${i + 1}`, `the chair at counter ${i + 1}`, 'dinerChair', x, cz + 0.82, Math.PI, {
      size: [0.5, 0.5, 0.84],
      top: 0.76,
      role: 'visitor',
      must: true,
      under: 0.05
    });
  }
  p.against('back', cx - 1.0, 'filing', [2.2, 0.45, 1.3]);
  p.against('back', cx + 1.5, 'filing', [1.6, 0.45, 1.3]);
  p.hang('back', cx + 0.2, 1.85, 'numberDisplay', [1.1, 0.07, 0.36]);
  p.hang('back', cx - 1.6, 1.75, 'seal', [0.62, 0.05, 0.62]);
  p.add('flag', w / 2 - 0.4, -d / 2 + 0.38, 0, [0.4, 0.4, 2.3], { variant: 1 });
  let k = 0;
  for (const [row, z] of [d / 2 - 0.55, d / 2 - 1.75].entries()) {
    const bench = p.add('beamSeats', w / 2 - 2.35, z, Math.PI, [2.3, 0.62, 0.84], { variant: 4 });
    if (!bench) continue;
    for (let i = 0; i < 4; i++)
      p.spot(
        `waiting-${++k}`,
        `the waiting area, ${row ? 'front' : 'back'} row, seat ${4 - i}`,
        'seat',
        bench.x + (i - 1.5) * 0.57,
        z - 0.02,
        Math.PI,
        { role: 'visitor', seat: 0.44, from: [bench.x + (i - 1.5) * 0.57, z - 0.6] }
      );
  }
  p.must('ticketMachine', -w / 2 + 1.95, d / 2 - 0.35, Math.PI, [0.4, 0.4, 1.35], { spotId: 'tickets' });
  p.spot('tickets', 'the machine for queue numbers', 'object', -w / 2 + 1.95, d / 2 - 1.0, 0);
  const forms = p.against('left', d / 2 - 2.6, 'formsTable', [1.2, 0.45, 1.05], { spotId: 'forms' });
  if (forms)
    p.spot('forms', 'the standing table with forms', 'object', -w / 2 + 0.85, d / 2 - 2.6, -quarter, {
      top: 1.05
    });
  else p.failed = true;
  p.hang('left', -d / 2 + 1.3, 1.1, 'noticeBoard', [1.3, 0.05, 0.95]);
  p.add('plant', -w / 2 + 0.36, -d / 2 + 0.4, 0, [0.5, 0.5, r.float(1.2, 1.7)]);
  return {
    planner: p,
    describe: `A public authority's service hall of about ${Math.round(w)} by ${Math.round(d)} metres: three numbered counters with officers behind them, a machine for queue numbers, ${k} waiting seats and a table with forms.`
  };
};
