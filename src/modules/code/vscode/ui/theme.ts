import { VSCODE_DARK, VSCODE_LIGHT } from '@/ui/terminal';
import type { CSSProperties } from 'react';
import type { TerminalTheme } from '@/ui/terminal';
import type { ThemeId } from '../engine/types';

const DARK = {
  chrome: '#181818',
  editor: '#1f1f1f',
  strip: '#2b2b2b',
  line: '#2b2b2b',
  frame: '#2b2b2b',
  fg: '#cccccc',
  strong: '#ffffff',
  dim: '#9d9d9d',
  icon: '#868686',
  link: '#4daafc',
  accent: '#0078d4',
  'accent-hover': '#026ec1',
  'on-accent': '#ffffff',
  select: '#37373d',
  focus: '#04395e',
  'on-focus': '#ffffff',
  hover: '#ffffff0d',
  input: '#313131',
  'input-line': '#3c3c3c',
  button: '#ffffff14',
  widget: '#202020',
  'widget-line': '#454545',
  card: '#2b2b2b',
  match: '#9e6a0399',
  strips: '#04395e',
  add: '#9bb95533',
  del: '#ff000033',
  'add-word': '#9bb9554d',
  'del-word': '#ff00004d',
  error: '#f14c4c',
  warning: '#cca700',
  modified: '#e2c08d',
  added: '#81b88b',
  untracked: '#73c991',
  removed: '#c74e39',
  conflict: '#e4676b'
};
type Tokens = typeof DARK;
const LIGHT: Tokens = {
  chrome: '#f8f8f8',
  editor: '#ffffff',
  strip: '#f8f8f8',
  line: '#e5e5e5',
  frame: '#e5e5e5',
  fg: '#3b3b3b',
  strong: '#1f1f1f',
  dim: '#6b6b6b',
  icon: '#616161',
  link: '#005fb8',
  accent: '#005fb8',
  'accent-hover': '#0258a8',
  'on-accent': '#ffffff',
  select: '#e4e6f1',
  focus: '#e8e8e8',
  'on-focus': '#000000',
  hover: '#0000000d',
  input: '#ffffff',
  'input-line': '#cecece',
  button: '#0000000d',
  widget: '#f8f8f8',
  'widget-line': '#cecece',
  card: '#f3f3f3',
  match: '#ea5c0055',
  strips: '#cce4f7',
  add: '#9ccc2c40',
  del: '#ff000026',
  'add-word': '#9ccc2c66',
  'del-word': '#ff000033',
  error: '#e51400',
  warning: '#9d7100',
  modified: '#895503',
  added: '#587c0c',
  untracked: '#007100',
  removed: '#ad0707',
  conflict: '#ad0707'
};

export interface Look {
  name: string;
  base: 'dark' | 'light';
  tokens: Tokens;
  /** `--code-*` that differ from VS Code's own colours. */
  code: Record<string, string>;
  terminal: TerminalTheme;
}

export const LOOKS: Record<Exclude<ThemeId, 'auto'>, Look> = {
  'dark-modern': {
    name: 'Dark Modern',
    base: 'dark',
    tokens: DARK,
    code: {},
    terminal: { ...VSCODE_DARK, background: DARK.chrome }
  },
  'light-modern': {
    name: 'Light Modern',
    base: 'light',
    tokens: LIGHT,
    code: {},
    terminal: { ...VSCODE_LIGHT, background: LIGHT.chrome }
  },
  monokai: {
    name: 'Monokai',
    base: 'dark',
    tokens: {
      ...DARK,
      chrome: '#1e1f1c',
      editor: '#272822',
      strip: '#1e1f1c',
      line: '#414339',
      frame: '#34352f',
      fg: '#f8f8f2',
      dim: '#a6a69c',
      icon: '#90908a',
      link: '#66d9ef',
      accent: '#75715e',
      'accent-hover': '#878370',
      select: '#414339',
      focus: '#75715e',
      input: '#414339',
      'input-line': '#5b5d4f',
      widget: '#1e1f1c',
      'widget-line': '#414339',
      card: '#34352f',
      strips: '#414339'
    },
    code: {
      bg: '#272822',
      fg: '#f8f8f2',
      gutter: '#90908a',
      'gutter-active': '#c2c2bf',
      line: '#3e3d32',
      selection: '#878b9180',
      cursor: '#f8f8f0',
      widget: '#1e1f1c',
      'widget-border': '#414339',
      input: '#414339',
      accent: '#a6e22e',
      keyword: '#f92672',
      control: '#f92672',
      string: '#e6db74',
      escape: '#ae81ff',
      regexp: '#e6db74',
      number: '#ae81ff',
      comment: '#88846f',
      function: '#a6e22e',
      type: '#66d9ef',
      variable: '#f8f8f2',
      constant: '#ae81ff',
      tag: '#f92672',
      attribute: '#a6e22e',
      punctuation: '#f8f8f2'
    },
    terminal: { ...VSCODE_DARK, background: '#1e1f1c', foreground: '#f8f8f2' }
  },
  'high-contrast': {
    name: 'Dark High Contrast',
    base: 'dark',
    tokens: {
      ...DARK,
      chrome: '#000000',
      editor: '#000000',
      strip: '#000000',
      line: '#6fc3df',
      frame: '#6fc3df',
      fg: '#ffffff',
      dim: '#d6d6d6',
      icon: '#ffffff',
      link: '#21a6ff',
      select: '#383a49',
      focus: '#0f4a85',
      input: '#000000',
      'input-line': '#6fc3df',
      widget: '#0c141f',
      'widget-line': '#6fc3df',
      card: '#0c141f',
      strips: '#0f4a85'
    },
    code: {
      bg: '#000000',
      fg: '#ffffff',
      gutter: '#ffffff',
      'gutter-active': '#f38518',
      line: '#1a1a1a',
      selection: '#0f4a85',
      cursor: '#ffffff',
      widget: '#0c141f',
      'widget-border': '#6fc3df',
      input: '#000000',
      comment: '#7ca668',
      variable: '#9cdcfe',
      punctuation: '#ffffff'
    },
    terminal: { ...VSCODE_DARK, background: '#000000', foreground: '#ffffff' }
  },
  'solarized-light': {
    name: 'Solarized Light',
    base: 'light',
    tokens: {
      ...LIGHT,
      chrome: '#eee8d5',
      editor: '#fdf6e3',
      strip: '#d9d2c2',
      line: '#ddd6c1',
      frame: '#ddd6c1',
      fg: '#586e75',
      strong: '#073642',
      dim: '#6f7f80',
      icon: '#6c7a7b',
      link: '#1f6f9f',
      accent: '#85701f',
      'accent-hover': '#735f16',
      select: '#dfca88',
      focus: '#dfca88',
      input: '#fdf6e3',
      'input-line': '#d3af86',
      widget: '#eee8d5',
      'widget-line': '#ddd6c1',
      card: '#eee8d5',
      strips: '#ddd6c1'
    },
    code: {
      bg: '#fdf6e3',
      fg: '#657b83',
      gutter: '#93a1a1',
      'gutter-active': '#567983',
      line: '#eee8d5',
      selection: '#dcd3b5',
      cursor: '#657b83',
      widget: '#eee8d5',
      'widget-border': '#ddd6c1',
      input: '#fdf6e3',
      accent: '#b58900',
      keyword: '#859900',
      control: '#859900',
      string: '#2aa198',
      escape: '#cb4b16',
      regexp: '#dc322f',
      number: '#d33682',
      comment: '#93a1a1',
      function: '#268bd2',
      type: '#b58900',
      variable: '#268bd2',
      constant: '#b58900',
      tag: '#268bd2',
      attribute: '#93a1a1',
      punctuation: '#657b83'
    },
    terminal: { ...VSCODE_LIGHT, background: '#eee8d5', foreground: '#586e75' }
  }
};

export const lookOf = (id: ThemeId, device: 'dark' | 'light'): Look =>
  LOOKS[id === 'auto' ? (device === 'dark' ? 'dark-modern' : 'light-modern') : id];
export const lookVars = ({ tokens, code }: Look): CSSProperties =>
  Object.fromEntries([
    ...Object.entries(tokens).map(([name, value]) => [`--v-${name}`, value]),
    ...Object.entries(code).map(([name, value]) => [`--code-${name}`, value])
  ]) as CSSProperties;
