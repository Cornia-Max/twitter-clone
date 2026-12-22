import { chaos } from '@/kernel/rng';

const ADJECTIVES = [
  'still',
  'icy',
  'quiet',
  'brave',
  'loyal',
  'tender',
  'legal',
  'bored',
  'wooden',
  'sharp',
  'magic',
  'rapid'
];
const COLORS = [
  'amber',
  'azure',
  'coral',
  'crimson',
  'cyan',
  'gold',
  'green',
  'indigo',
  'ivory',
  'lime',
  'olive',
  'plum'
];
const ANIMALS = [
  'badger',
  'bison',
  'crane',
  'falcon',
  'gecko',
  'heron',
  'koala',
  'lynx',
  'mole',
  'otter',
  'raven',
  'whale'
];

export const randomName = (): string =>
  `${chaos.pick(ADJECTIVES)}_${chaos.pick(COLORS)}_${chaos.pick(ANIMALS)}`;
