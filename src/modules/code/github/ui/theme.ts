import type { CSSProperties } from 'react';

const LIGHT = {
  bg: '#ffffff',
  muted: '#f6f8fa',
  header: '#f6f8fa',
  line: '#d1d9e0',
  'line-soft': '#d1d9e0b3',
  fg: '#1f2328',
  fg2: '#59636e',
  link: '#0969da',
  btn: '#f6f8fa',
  'btn-hover': '#eff2f5',
  green: '#1f883d',
  'green-hover': '#1c8139',
  open: '#1a7f37',
  'open-bg': '#1f883d',
  danger: '#cf222e',
  'danger-bg': '#ffebe9',
  done: '#8250df',
  attention: '#9a6700',
  'attention-bg': '#fff8c5',
  pill: '#818b981f',
  hover: '#818b981a',
  chip: '#ddf4ff',
  folder: '#54aeff',
  tab: '#fd8c73',
  'diff-add': '#dafbe1',
  'diff-add-num': '#aceebb',
  'diff-add-word': '#aceebb',
  'diff-del': '#ffebe9',
  'diff-del-num': '#ffcecb',
  'diff-del-word': '#ffcecb',
  'diff-hunk': '#ddf4ff',
  cell0: '#eff2f5',
  cell1: '#aceebb',
  cell2: '#4ac26b',
  cell3: '#2da44e',
  cell4: '#116329'
};
const DARK: typeof LIGHT = {
  bg: '#0d1117',
  muted: '#151b23',
  header: '#010409',
  line: '#3d444d',
  'line-soft': '#3d444db3',
  fg: '#f0f6fc',
  fg2: '#9198a1',
  link: '#4493f8',
  btn: '#212830',
  'btn-hover': '#262c36',
  green: '#238636',
  'green-hover': '#29903b',
  open: '#3fb950',
  'open-bg': '#238636',
  danger: '#f85149',
  'danger-bg': '#f851491a',
  done: '#ab7df8',
  attention: '#d29922',
  'attention-bg': '#bb800926',
  pill: '#656c7633',
  hover: '#656c7633',
  chip: '#388bfd1a',
  folder: '#9198a1',
  tab: '#f78166',
  'diff-add': '#2ea04326',
  'diff-add-num': '#3fb9504d',
  'diff-add-word': '#2ea04366',
  'diff-del': '#f851491a',
  'diff-del-num': '#f851494d',
  'diff-del-word': '#f8514966',
  'diff-hunk': '#388bfd1a',
  cell0: '#151b23',
  cell1: '#033a16',
  cell2: '#196c2e',
  cell3: '#2ea043',
  cell4: '#56d364'
};

/** Primer's colours, with the code colours of the editor and snippets set to match. */
const CODE_LIGHT = {
  bg: 'transparent',
  fg: '#1f2328',
  gutter: '#59636e',
  keyword: '#cf222e',
  control: '#cf222e',
  string: '#0a3069',
  escape: '#0550ae',
  regexp: '#0a3069',
  number: '#0550ae',
  comment: '#59636e',
  function: '#6639ba',
  type: '#953800',
  variable: '#1f2328',
  constant: '#0550ae',
  tag: '#0550ae',
  attribute: '#0550ae',
  punctuation: '#1f2328'
};
const CODE_DARK: typeof CODE_LIGHT = {
  bg: 'transparent',
  fg: '#f0f6fc',
  gutter: '#9198a1',
  keyword: '#ff7b72',
  control: '#ff7b72',
  string: '#a5d6ff',
  escape: '#79c0ff',
  regexp: '#a5d6ff',
  number: '#79c0ff',
  comment: '#9198a1',
  function: '#d2a8ff',
  type: '#ffa657',
  variable: '#f0f6fc',
  constant: '#79c0ff',
  tag: '#7ee787',
  attribute: '#79c0ff',
  punctuation: '#f0f6fc'
};

const vars = (prefix: string, colors: Record<string, string>): CSSProperties =>
  Object.fromEntries(Object.entries(colors).map(([name, value]) => [`--${prefix}-${name}`, value]));

export const themeVars = (theme: 'light' | 'dark'): CSSProperties => ({
  ...vars('c', theme === 'dark' ? DARK : LIGHT),
  colorScheme: theme
});
/** Read by the shared editor and code snippets below this element. */
export const codeVars = (theme: 'light' | 'dark'): CSSProperties =>
  vars('code', theme === 'dark' ? CODE_DARK : CODE_LIGHT);
