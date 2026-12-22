import type { CSSProperties } from 'react';
import type { Theme } from '../engine/types';

/** Discord's colours, one row per name: dark, ash, onyx, light. */
const TABLE = {
  lowest: ['#121214', '#2c2d32', '#000000', '#f3f3f4'],
  lower: ['#1a1a1e', '#323339', '#000000', '#fbfbfb'],
  low: ['#202024', '#36373e', '#000000', '#fbfbfb'],
  high: ['#242429', '#393a41', '#0a0a0c', '#ffffff'],
  higher: ['#28282d', '#3c3d45', '#121214', '#ffffff'],
  highest: ['#2c2d32', '#3f4048', '#17181b', '#ffffff'],
  composer: ['#222327', '#393a41', '#101013', '#ffffff'],
  text: ['#efeff1', '#f3f3f4', '#d4d5d8', '#2e2e34'],
  strong: ['#fbfbfb', '#ffffff', '#dcdcdf', '#28282d'],
  muted: ['#96979e', '#abacb2', '#81828a', '#6c6d76'],
  subtle: ['#abacb2', '#c5c6ca', '#96979e', '#595a63'],
  channel: ['#81828a', '#999aa1', '#7a7b83', '#666770'],
  faint: ['#4f505a', '#5f606a', '#41424a', '#c9cace'],
  placeholder: ['#8f9097', '#a4a5ab', '#7d7e87', '#696a73'],
  link: ['#4d96ee', '#76aff6', '#2781e7', '#006dd4'],
  positive: ['#5eb479', '#7ecb94', '#41a063', '#01713a'],
  critical: ['#f87e7a', '#ffa09b', '#eb5f5e', '#b92733'],
  warning: ['#ea9800', '#fcb529', '#ce8100', '#945300'],
  brandtext: ['#798df9', '#94a8ff', '#6374f4', '#525fe0'],
  mention: ['#a9bbff', '#cdd7ff', '#8ca0fd', '#2e3c88'],
  code: ['#e4e4e6', '#ffffff', '#c9cace', '#36373e'],
  spoiler: ['#666770', '#7d7e87', '#595a63', '#8f9097'],
  input: ['rgb(0 0 0/.12)', 'rgb(0 0 0/.08)', 'rgb(0 0 0/.12)', 'rgb(0 0 0/.02)'],
  scrim: ['rgb(0 0 0/.72)', 'rgb(0 0 0/.72)', 'rgb(0 0 0/.72)', 'rgb(0 0 0/.52)'],
  'line-muted': ['#97979f0a', '#97979f0a', '#97979f29', '#97979f33'],
  line: ['#97979f1f', '#97979f1f', '#97979f33', '#97979f47'],
  'line-normal': ['#97979f33', '#97979f33', '#97979f3d', '#97979f66'],
  'line-strong': ['#97979f70', '#97979f70', '#97979f70', '#97979f85'],
  hover: ['#97979f14', '#97979f14', '#97979f14', '#97979f14'],
  active: ['#97979f1f', '#97979f1f', '#97979f1f', '#97979f29'],
  selected: ['#97979f29', '#97979f29', '#97979f29', '#97979f3d'],
  thumb: ['#666770', '#7d7e87', '#4f505a', '#c1c2c6'],
  online: ['#3d9e60', '#43a25a', '#3d9e60', '#269153']
} satisfies Record<string, [string, string, string, string]>;

const INDEX: Record<Theme, number> = { dark: 0, ash: 1, onyx: 2, light: 3 };
const vars = (theme: Theme): CSSProperties =>
  ({
    ...Object.fromEntries(Object.entries(TABLE).map(([name, row]) => [`--d-${name}`, row[INDEX[theme]]])),
    colorScheme: theme === 'light' ? 'light' : 'dark',
    // Source Sans at the x-height of gg sans, which only Discord may ship.
    fontSizeAdjust: 0.5
  }) as CSSProperties;

export const THEMES: Record<Theme, CSSProperties> = {
  dark: vars('dark'),
  ash: vars('ash'),
  onyx: vars('onyx'),
  light: vars('light')
};
