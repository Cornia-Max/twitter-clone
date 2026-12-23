import { Planner } from '../plan';
import { style } from './styles';
import type { Draw } from '../plan';

const quarter = Math.PI / 2;

/** The booths where a country looks at a passport. */
export const border: Draw = (r) => {
  const w = r.float(8.6, 9.6);
  const d = r.float(7, 7.8);
  const look = style(r, 'cool', ['terrazzo', 'tile', 'terrazzo'], ['panel', 'plaster']);
  look.wallTint = r.pick(['#dfe3e6', '#e6e8e8', '#e3e2dc']);
  if (look.floor === 'tile') look.floorTint = '#cfd1cf';
  const p = new Planner(r, w, d, 3.2, look);
  p.view = r.float(40, 50);
  p.door('left', d / 2 - 1.2, { kind: 'arch', width: 1.7, head: 2.5 });
  p.open({ wall: 'back', kind: 'arch', at: w / 2 - 1.2, width: 1.5, sill: 0, head: 2.5 });
  p.reserve(w / 2 - 1.2, -d / 2 + 1.2, 1.4, 2.4);
  const z = -d / 2 + 2.1;
  for (let i = 0; i < 3; i++) {
    const x = -w / 2 + 1.7 + i * 1.95;
    const desk = p.must('serviceDesk', x, z, 0, [1.7, 0.8, 1.04], {
      variant: i + 1,
      tint: look.accent,
      text: String(i + 1)
    });
    p.on(desk, 0.42, -0.12, 'monitor', [0.46, 0.2, 0.4], { turn: Math.PI - 0.3 });
    p.on(desk, -0.35, -0.15, 'papers', [0.2, 0.26, r.float(0.02, 0.05)]);
    p.spot(`officer-${i + 1}`, `inside booth ${i + 1}`, 'counter', x, z - 0.75, 0, {
      role: 'border officer',
      top: 1.04
    });
    p.spot(`booth-${i + 1}`, `the front of booth ${i + 1}`, 'stand', x, z + 0.85, Math.PI, {
      role: 'traveller',
      top: 1.04
    });
  }
  for (const [row, dz] of [2.15, 3.25].entries())
    for (let i = 0; i < 4; i++)
      p.add('queuePost', -w / 2 + 1.5 + row * 0.9 + i * 1.04, z + dz, 0, [0.3, 0.3, 0.95]);
  for (let i = 0; i < 3; i++)
    p.spot(
      `queue-${i + 1}`,
      `the queue, place ${i + 1}`,
      'stand',
      -w / 2 + 2.2 + i * 1.3,
      z + 2.7,
      i ? -quarter : Math.PI,
      { role: 'traveller' }
    );
  p.hang('back', -w / 2 + 2.6, 2.15, 'numberDisplay', [1.3, 0.07, 0.36]);
  p.hang('back', -w / 2 + 4.4, 1.9, 'seal', [0.62, 0.05, 0.62]);
  p.hang('left', -d / 2 + 1.4, 1.2, 'noticeBoard', [1.2, 0.05, 0.9]);
  p.add('flag', -w / 2 + 0.4, -d / 2 + 0.4, 0, [0.4, 0.4, 2.3], { variant: 1 });
  const forms = p.add('formsTable', w / 2 - 0.4, d / 2 - 2.2, -quarter, [1.2, 0.45, 1.05], {
    spotId: 'forms'
  });
  if (forms)
    p.spot('forms', 'the table with the entry forms', 'object', w / 2 - 1.05, d / 2 - 2.2, quarter, {
      top: 1.05
    });
  return {
    planner: p,
    describe: `A passport hall of about ${Math.round(w)} by ${Math.round(d)} metres: three numbered booths with border officers behind glass, a queue between belts in front of them and the way to the baggage behind. The player is a passenger who has just landed and still has to be let into the country.`
  };
};

interface Cabin {
  rows: number;
  /** Seats on either side of the aisle, and how wide each is. */
  pair: [number, number];
  wide: number;
  pitch: number;
  aisle: number;
  high: number;
  first: number;
  /** Windows: how many rows share one, and their size. */
  panes: { every: number; width: number; sill: number; head: number };
  crew: string;
  words: string;
}

const CABINS: Record<string, Cabin> = {
  plane: {
    rows: 6,
    pair: [3, 3],
    wide: 0.49,
    pitch: 0.92,
    aisle: 0.78,
    high: 2.2,
    first: 21,
    panes: { every: 1, width: 0.3, sill: 0.98, head: 1.42 },
    crew: 'cabin crew',
    words: 'The rear of the cabin of a full single-aisle airliner in the air'
  },
  train: {
    rows: 6,
    pair: [2, 2],
    wide: 0.54,
    pitch: 1.02,
    aisle: 0.86,
    high: 2.4,
    first: 11,
    panes: { every: 2, width: 1.5, sill: 0.8, head: 1.75 },
    crew: 'conductor',
    words: 'An open carriage of a moving train'
  },
  bus: {
    rows: 6,
    pair: [2, 1],
    wide: 0.47,
    pitch: 0.88,
    aisle: 0.86,
    high: 2.3,
    first: 1,
    panes: { every: 2, width: 1.45, sill: 0.85, head: 1.85 },
    crew: 'standing passenger',
    words: 'The inside of a city bus or a subway car on its way'
  }
};

const cabin =
  (name: keyof typeof CABINS): Draw =>
  (r) => {
    const { rows, pair, wide, pitch, aisle, high, first, panes, crew, words } = CABINS[name];
    const w = rows * pitch + 1.9;
    const d = (pair[0] + pair[1]) * wide + aisle + 0.12;
    const look = style(r, 'cool', ['carpet', name === 'bus' ? 'concrete' : 'carpet'], ['panel']);
    look.wallTint = r.pick(['#e9ebec', '#e4e6e4', '#eceae5']);
    look.floorTint = r.pick(['#3d454e', '#4a4d52', '#2f3b46']);
    look.fabric = r.pick(['#2a3a5c', '#33475a', '#5a2f38', '#37474a', '#26324a']);
    look.vehicle = true;
    look.metal = '#9b9c9d';
    look.wood = '#c6cace';
    const p = new Planner(r, w, d, high, look);
    p.view = r.float(30, 38);
    const middle = -d / 2 + 0.06 + pair[0] * wide + aisle / 2;
    p.door('left', middle, { width: 0.72, head: 1.98, panes: [1, 1] });
    for (const wall of ['back', 'front'] as const)
      for (let i = 0; i < rows; i += panes.every)
        p.open({
          wall,
          kind: 'window',
          at: -w / 2 + 1.55 + (i + (panes.every - 1) / 2) * pitch,
          width: panes.width,
          sill: panes.sill,
          head: panes.head
        });
    const letters = 'ABCDEF';
    const mine = { row: r.int(2, 3), side: 1 };
    for (let i = 0; i < rows; i++) {
      const x = -w / 2 + 1.55 + i * pitch;
      for (const side of [0, 1] as const) {
        const count = pair[side];
        const z = side ? middle + aisle / 2 + (count * wide) / 2 : middle - aisle / 2 - (count * wide) / 2;
        p.must('cabinSeats', x, z, quarter, [count * wide, 0.62, 1.14], { variant: i });
        for (let k = 0; k < count; k++) {
          const at = side ? middle + aisle / 2 + (k + 0.5) * wide : middle - aisle / 2 - (k + 0.5) * wide;
          const own = i === mine.row && side === mine.side && k === 0;
          const letter = letters[side ? pair[0] + k : pair[0] - 1 - k];
          p.spot(
            own ? 'own-seat' : `seat-${first + i}${letter}`,
            `seat ${first + i}${letter}, ${k === count - 1 ? 'at the window' : k ? 'in the middle' : 'on the aisle'}`,
            'seat',
            x + 0.02,
            at,
            quarter,
            { role: own ? 'the player' : 'passenger', seat: 0.45, from: [x + 0.1, middle] }
          );
        }
      }
    }
    if (name !== 'bus')
      p.add('overheadBins', 0.35, -d / 2 + 0.24, 0, [w - 1.2, 0.46, 0.36], { y: high - 0.56, solid: false });
    p.spot('aisle', 'the aisle', 'stand', w / 2 - 0.35, middle, -quarter, { role: crew });
    return {
      planner: p,
      describe: `${words}: rows ${first} to ${first + rows - 1}, a narrow aisle, windows on both sides. The player sits in the aisle seat of row ${first + mine.row}; whoever sits beside or across from them is within arm's reach.`
    };
  };

/** The inside of a car: a driver in front, the player behind. */
const cab: Draw = (r) => {
  const look = style(r, 'plain', ['carpet'], ['panel']);
  look.wallTint = r.pick(['#3a3d42', '#45413c', '#33383d']);
  look.floorTint = '#25272a';
  look.fabric = r.pick(['#4b4e53', '#5a5147', '#6a5a4a']);
  look.vehicle = true;
  const [w, d] = [3.4, 2.3];
  const p = new Planner(r, w, d, 1.75, look);
  p.view = 36;
  p.door('left', d / 2 - 0.55, { width: 0.7, head: 1.6 });
  for (const wall of ['back', 'front'] as const)
    for (const at of [-0.3, 0.8]) p.open({ wall, kind: 'window', at, width: 0.9, sill: 0.8, head: 1.45 });
  p.must('dashboard', w / 2 - 0.24, 0, -quarter, [1.7, 0.46, 0.86]);
  const z = 0.42;
  for (const [i, at] of [-z, z].entries()) {
    p.must('cabinSeats', 0.62, at, quarter, [0.58, 0.62, 1.14], { variant: 1 });
    p.spot(
      i ? 'driver' : 'front-seat',
      i ? 'the wheel' : 'the seat beside the driver',
      'seat',
      0.64,
      at,
      quarter,
      {
        role: i ? 'driver' : 'passenger',
        seat: 0.45,
        from: [0, 0.95]
      }
    );
  }
  p.must('cabinSeats', -0.7, -0.53, quarter, [1.1, 0.62, 1.14], { variant: 1 });
  for (const [i, at] of [-0.8, -0.26].entries())
    p.spot(
      i ? 'back-left' : 'own-seat',
      `the back seat, ${i ? 'left' : 'right'}`,
      'seat',
      -0.68,
      at,
      quarter,
      {
        role: i ? 'passenger' : 'the player',
        seat: 0.45,
        from: [-0.1, 0.95]
      }
    );
  return {
    planner: p,
    describe:
      'The inside of a cab in traffic: the driver at the wheel, the player on the back seat, the city going by outside.'
  };
};

/** Rooms on the way somewhere, by the word in the place's id: `on:plane:…`. */
export const ON_THE_WAY: Record<string, Draw> = {
  border,
  cab,
  plane: cabin('plane'),
  train: cabin('train'),
  bus: cabin('bus')
};
