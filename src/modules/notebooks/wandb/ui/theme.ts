import { os } from '@/os/api';
import { wandb } from '../engine/state';
import type { CSSProperties } from 'react';

/** Light: measured on wandb.ai, December 2026. Dark: from the pictures in its documentation. */
const LIGHT = {
  page: '#f8f8f8',
  card: '#ffffff',
  bar: '#fdfdfd',
  line: '#dfe0e2',
  edge: '#c5c7cc',
  text: '#363a3d',
  strong: '#2b3038',
  quiet: '#4b535c',
  faint: '#676d78',
  primary: '#0541e9',
  'on-primary': '#ffffff',
  link: '#0541e9',
  on: '#d8edff',
  'on-text': '#1035c2',
  grey: '#f0f0f0',
  'grey-hover': '#e5e5e6',
  count: 'rgb(212 213 217 / 0.48)',
  info: '#e0edfe',
  ok: '#00733b',
  'ok-bg': '#d8f3e3',
  bad: '#b31412',
  'bad-bg': '#fde8e6',
  busy: '#1035c2',
  'busy-bg': '#d8edff'
};
const DARK: typeof LIGHT = {
  page: '#1a1c1f',
  card: '#1f2125',
  bar: '#1f2125',
  line: '#353638',
  edge: '#4a4d52',
  text: '#d6d8db',
  strong: '#f4f5f6',
  quiet: '#b4b8bf',
  faint: '#8e949e',
  primary: '#3d6bff',
  'on-primary': '#ffffff',
  link: '#85a5ff',
  on: '#1c3357',
  'on-text': '#a9c4ff',
  grey: '#2d3035',
  'grey-hover': '#393d43',
  count: 'rgb(140 146 158 / 0.28)',
  info: '#1c2f4d',
  ok: '#5fd39a',
  'ok-bg': '#12382a',
  bad: '#ff9c94',
  'bad-bg': '#45201f',
  busy: '#a9c4ff',
  'busy-bg': '#1c3357'
};
const variables = (palette: typeof LIGHT, theme: 'light' | 'dark'): CSSProperties =>
  ({
    ...Object.fromEntries(Object.entries(palette).map(([name, value]) => [`--w-${name}`, value])),
    '--chart-surface': palette.card,
    colorScheme: theme
  }) as CSSProperties;
export const STYLES = { light: variables(LIGHT, 'light'), dark: variables(DARK, 'dark') };

export function useWandbTheme(): 'light' | 'dark' {
  const device = os.use((s) => s.theme);
  const chosen = wandb.use((s) => s.theme);
  return chosen === 'system' ? device : chosen;
}
