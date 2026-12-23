import { Planner } from '../plan';
import { style } from './styles';
import type { Draw } from '../plan';

const quarter = Math.PI / 2;

/** An empty hall that is for rent or for sale, as the last tenant left it. */
export const warehouse: Draw = (r) => {
  const w = r.float(11, 12.5);
  const d = r.float(8.6, 9.6);
  const look = style(r, 'plain', ['concrete'], ['metal', 'concrete', 'brick']);
  look.wallTint =
    look.wall === 'brick' ? r.pick(['#a5715c', '#b58a72']) : r.pick(['#d3d6d6', '#c6cbcd', '#dcd9d0']);
  look.metal = r.pick(['#4a5a66', '#8a3f34', '#5a5f62', '#b58a2e']);
  const p = new Planner(r, w, d, 4.7, look);
  p.view = r.float(38, 50);
  p.door('left', d / 2 - 1.1);
  const gate = -w / 2 + 2.6;
  p.hang('back', gate, 0, 'rollerDoor', [3.2, 0.12, 3.5]);
  p.reserve(gate, -d / 2 + 1.3, 3.2, 2.4);
  for (let i = 0; i < 3; i++)
    p.open({
      wall: 'back',
      kind: 'window',
      at: w / 2 - 1.2 - i * 1.75,
      width: 1.35,
      sill: 3.1,
      head: 4.1,
      panes: [3, 2]
    });
  p.hang('back', gate + 2.6, 1.0, 'breakerBox', [0.9, 0.24, 1.5], { spotId: 'power' });
  for (const x of [-w / 6, w / 4])
    for (const z of [-d / 2 + 0.6, d / 2 - 0.6])
      p.must('steelColumn', x + 0.8, z, 0, [0.24, 0.24, 4.6], { solid: true });
  const stacks: [number, number][] = [
    [w / 2 - 0.95, -d / 2 + 1.1],
    [w / 2 - 0.95, -d / 2 + 2.6],
    [w / 2 - 2.5, -d / 2 + 1.0],
    [w / 2 - 0.95, 0.3]
  ];
  for (const [i, [x, z]] of stacks.entries())
    if (i < 2 || r.chance(0.6))
      p.add('pallet', x, z, r.float(-0.06, 0.06), [1.2, 1.0, r.pick([0.15, 0.62, 1.1, 1.55])]);
  const desk = p.add('workbench', w / 24 + 0.8, d / 2 - 0.5, Math.PI, [1.7, 0.7, 0.9], { spotId: 'bench' });
  if (desk) {
    p.on(desk, -0.4, 0, 'papers', [0.24, 0.3, 0.03]);
    p.on(desk, 0.45, 0.05, 'cup', [0.13, 0.13, 0.07]);
  }
  p.add('extinguisher', -w / 2 + 0.15, 0.4, quarter, [0.18, 0.18, 0.55]);
  p.spot('gate', 'in front of the roller door', 'stand', gate, -d / 2 + 1.5, 0);
  p.spot('middle', 'the middle of the hall', 'stand', 0, 0.2, quarter / 2, { role: 'agent' });
  p.spot('middle-2', 'the middle of the hall, a step further', 'stand', 1.4, 0.9, -quarter);
  p.spot('column', 'at the steel column', 'stand', -w / 6 + 0.2, d / 2 - 1.2, Math.PI);
  p.spot('power', 'the electrical panel', 'object', gate + 2.6, -d / 2 + 0.85, Math.PI);
  p.spot('stacks', 'the pallets that were left behind', 'object', w / 2 - 2.1, -d / 2 + 2.5, quarter);
  if (desk)
    p.spot('bench', 'the workbench with the papers', 'object', desk.x, desk.z - 0.75, 0, { top: 0.9 });
  p.spot('corner', 'the far corner by the wall', 'stand', -w / 2 + 0.9, -d / 2 + 2.9, quarter);
  return {
    planner: p,
    describe: `Part of an empty hall, about ${Math.round(w)} by ${Math.round(d)} metres in view and nearly five high: bare concrete floor, steel columns, one big roller door, high windows, an electrical panel on the wall, some pallets the last tenant left${desk ? ' and a workbench with papers' : ''}.`
  };
};

/** Bare ground between other people's halls. */
export const plot: Draw = (r) => {
  const w = r.float(11, 12.5);
  const d = r.float(9, 10);
  const look = style(r, 'plain', ['concrete'], ['metal']);
  look.floorTint = r.pick(['#9c8e74', '#a39a86', '#8b8770']);
  look.wallTint = r.pick(['#c3c9cb', '#b9b4a6', '#a7b2b8']);
  look.accentWall = { wall: 'left', material: 'concrete', tint: '#b9b7b0' };
  const p = new Planner(r, w, d, 3.6, look);
  p.outdoor = true;
  p.view = r.float(40, 50);
  p.spot('door', 'the gap in the fence where the road comes in', 'door', -w / 2 + 0.8, d / 2 - 1, quarter, {
    from: [-w / 2 + 0.8, d / 2 - 1]
  });
  p.reserve(-w / 2 + 0.8, d / 2 - 1, 1.4, 1.4);
  p.must('streetLamp', w / 2 - 1, d / 2 - 0.8, Math.PI, [0.3, 0.3, 4.1]);
  p.add('tree', w / 2 - 1.4, -d / 2 + 1.5, 0, [1.1, 1.1, r.float(3.4, 4.6)]);
  p.add('tree', -w / 2 + 1.2, -d / 2 + 1.3, 0, [0.9, 0.9, r.float(2.6, 3.4)]);
  p.add('pallet', 1.1, -d / 2 + 1.1, 0.12, [1.2, 1.0, 0.45]);
  p.add('pallet', 2.7, -d / 2 + 1.3, -0.2, [1.2, 1.0, 0.15]);
  p.hang('back', -1.6, 0.5, 'breakerBox', [0.9, 0.24, 1.5], { spotId: 'power' });
  p.spot('middle', 'the middle of the plot', 'stand', 0, 0.2, quarter / 2, { role: 'agent' });
  p.spot('middle-2', 'the middle of the plot, a step further', 'stand', 1.5, 1, -quarter);
  p.spot('edge', 'the edge where the ground falls away', 'stand', w / 2 - 1.6, 0.4, -quarter);
  p.spot('power', 'the grid connection box on the wall next door', 'object', -1.6, -d / 2 + 0.9, Math.PI);
  p.spot('wall', "the neighbour's hall", 'stand', 0.2, -d / 2 + 1, 0);
  p.spot('road', 'beside the lamp post at the road', 'stand', w / 2 - 1.7, d / 2 - 1.2, Math.PI);
  return {
    planner: p,
    describe: `A corner of an industrial plot, bare compacted ground between a neighbour's hall and a concrete wall, with two trees, a grid connection box, a lamp post and the road beside it. There is no building on it.`
  };
};
