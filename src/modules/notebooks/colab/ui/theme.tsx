import { os } from '@/os/api';
import { colab } from '../engine/store';
import type { CSSProperties } from 'react';

/** Measured on colab.research.google.com, December 2026. */
const LIGHT = {
  page: '#f8fafd',
  bar: '#f0f4f9',
  card: '#ffffff',
  raised: '#ffffff',
  text: '#1f1f1f',
  quiet: '#444746',
  faint: '#747775',
  line: '#c4c7c5',
  soft: '#e1e3e1',
  link: '#0b57d0',
  'on-rail': '#004a77',
  rail: '#d3e3fd',
  tonal: '#c2e7ff',
  'on-tonal': '#004a77',
  primary: '#0b57d0',
  'on-primary': '#ffffff',
  hover: 'rgb(31 31 31 / 0.08)',
  code: '#f0f4f9',
  error: '#b3261e',
  'error-bg': '#fcefee',
  ok: '#146c2e',
  play: '#1f1f1f',
  'on-play': '#ffffff',
  'code-number': '#116644'
};
const DARK: typeof LIGHT = {
  page: '#131314',
  bar: '#1e1f20',
  card: '#282a2c',
  raised: '#333537',
  text: '#e3e3e3',
  quiet: '#c4c7c5',
  faint: '#8e918f',
  line: '#5c5f5e',
  soft: '#444746',
  link: '#a8c7fa',
  'on-rail': '#c2e7ff',
  rail: '#0842a0',
  tonal: '#004a77',
  'on-tonal': '#c2e7ff',
  primary: '#a8c7fa',
  'on-primary': '#062e6f',
  hover: 'rgb(227 227 227 / 0.1)',
  code: '#1e1f20',
  error: '#f2b8b5',
  'error-bg': '#3b2322',
  ok: '#6dd58c',
  play: '#e3e3e3',
  'on-play': '#1f1f1f',
  'code-number': '#b5cea8'
};

const variables = (palette: typeof LIGHT): CSSProperties =>
  Object.fromEntries(Object.entries(palette).map(([name, value]) => [`--c-${name}`, value])) as CSSProperties;
const STYLES = { light: variables(LIGHT), dark: variables(DARK) };

export function useColabTheme(): 'light' | 'dark' {
  const device = os.use((s) => s.theme);
  const chosen = colab.use((s) => s.settings.theme);
  return chosen === 'adaptive' ? device : chosen;
}
export const themeStyle = (theme: 'light' | 'dark'): CSSProperties => ({
  ...STYLES[theme],
  colorScheme: theme
});

/** Overrides of the shared editor's palette, on the element around it. */
export const editorColours = (theme: 'light' | 'dark'): CSSProperties =>
  ({
    '--code-bg': 'transparent',
    '--code-number': theme === 'light' ? LIGHT['code-number'] : DARK['code-number'],
    '--code-line': 'transparent',
    '--code-variable': theme === 'light' ? '#1f1f1f' : '#d4d4d4',
    '--code-punctuation': theme === 'light' ? '#1f1f1f' : '#d4d4d4',
    '--code-fg': theme === 'light' ? '#1f1f1f' : '#d4d4d4'
  }) as CSSProperties;
