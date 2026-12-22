import type { Rng } from '@/kernel/rng';
import type { FloorMaterial, Style, WallMaterial } from '../plan';

type Mood = 'warm' | 'cool' | 'formal' | 'plain';

const WOODS = {
  warm: ['#b98d5e', '#a9784a', '#8d5f3a', '#c7a071'],
  cool: ['#c9ad86', '#b7a182', '#7a5a41', '#d3bd9b'],
  formal: ['#5f3a24', '#6d452b', '#4b2f20', '#7c5334'],
  plain: ['#c2a37a', '#b08d64', '#cbb491', '#94714f']
};

const WALLS = {
  warm: ['#efe7da', '#e8dccb', '#e5d6c3', '#dcd3c2', '#d8c7ae', '#cdb9a0'],
  cool: ['#eeeeea', '#e4e6e4', '#dfe3e4', '#d7dcda', '#e9e7e1'],
  formal: ['#ece4d4', '#e3dac7', '#dcd6c8', '#e8e2d6'],
  plain: ['#eae8e2', '#e3e2dc', '#dee0dc', '#e6e0d2']
};

const ACCENTS = {
  warm: ['#7d8a68', '#a65a3c', '#c08a3e', '#5e6f64', '#8d4a3b', '#3f5a5a'],
  cool: ['#41606e', '#6f8791', '#87937f', '#b08a57', '#34495a', '#77616f'],
  formal: ['#23392f', '#5a2328', '#24334a', '#6b5a35'],
  plain: ['#4d6a86', '#6c7f6a', '#94673f', '#5b6068']
};

const FABRICS = {
  warm: ['#a3927b', '#6f7a5f', '#a86f4f', '#4e5b57', '#c4b7a3', '#7d4f3f'],
  cool: ['#6f7780', '#51626d', '#9aa09d', '#3b4650', '#b7b2a6', '#7c8a80'],
  formal: ['#46292a', '#2f3f37', '#2a3346', '#5a4a38'],
  plain: ['#5c6b78', '#7e837d', '#495563', '#8a7a66']
};

const METALS = ['#1f2022', '#2a2b2d', '#9b9c9d', '#a98a55', '#e6e5e1'];

/** A palette that hangs together; every room gets its own. */
export function style(
  r: Rng,
  mood: Mood,
  floors: readonly FloorMaterial[],
  walls: readonly WallMaterial[] = ['plaster']
): Style {
  const [fabric, fabric2] = r.sample(FABRICS[mood], 2);
  const floor = r.pick(floors);
  return {
    floor,
    floorTint: FLOOR_TINTS[floor][r.int(0, FLOOR_TINTS[floor].length - 1)],
    wall: r.pick(walls),
    wallTint: r.pick(WALLS[mood]),
    wood: r.pick(WOODS[mood]),
    metal: r.pick(METALS),
    fabric,
    fabric2,
    accent: r.pick(ACCENTS[mood]),
    stone: r.pick(['#e9e6e0', '#d8d4cc', '#3b3d3f', '#c9c3b8', '#8b8d8b', '#f0eeea']),
    lampWarmth: mood === 'plain' ? r.float(0.35, 0.55) : r.float(0.65, 1)
  };
}

const FLOOR_TINTS: Record<FloorMaterial, readonly string[]> = {
  oak: ['#c9a87c', '#b99468', '#d3b78f', '#a98660'],
  walnut: ['#7a553b', '#6a4730', '#8a6247'],
  herringbone: ['#b98f62', '#a77d52', '#c8a67a', '#8b6242'],
  concrete: ['#a9a7a2', '#b7b5af', '#969591'],
  terrazzo: ['#d9d4ca', '#cfcfca', '#c9bfb2'],
  marble: ['#e6e1d8', '#dcd8d2', '#d5cabb'],
  carpet: ['#6c7178', '#7f7a70', '#525c66', '#8b8272', '#5b4a45'],
  tile: ['#d8d3c7', '#b9bcb8', '#b4735a', '#5f6664'],
  raised: ['#c9ccce', '#b9bdc0'],
  paving: ['#a8a59e', '#9c9a96', '#b0a89b']
};
