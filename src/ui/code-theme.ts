import type { CSSProperties } from 'react';

export type CodeTheme = 'dark' | 'light';

/** VS Code's "Dark Modern" and "Light Modern". */
const PALETTES = {
  dark: {
    bg: '#1f1f1f',
    fg: '#cccccc',
    gutter: '#6e7681',
    'gutter-active': '#cccccc',
    line: '#282828',
    selection: '#264f78',
    cursor: '#aeafad',
    match: '#9e6a03',
    'match-other': '#ea5c0055',
    widget: '#202020',
    'widget-border': '#454545',
    input: '#313131',
    accent: '#0078d4',
    keyword: '#569cd6',
    control: '#c586c0',
    string: '#ce9178',
    escape: '#d7ba7d',
    regexp: '#d16969',
    number: '#b5cea8',
    comment: '#6a9955',
    function: '#dcdcaa',
    type: '#4ec9b0',
    variable: '#9cdcfe',
    constant: '#4fc1ff',
    tag: '#569cd6',
    attribute: '#9cdcfe',
    punctuation: '#cccccc',
    inserted: '#b5cea8',
    deleted: '#ce9178'
  },
  light: {
    bg: '#ffffff',
    fg: '#3b3b3b',
    gutter: '#6e7681',
    'gutter-active': '#171184',
    line: '#eeeeee',
    selection: '#add6ff',
    cursor: '#000000',
    match: '#a8ac94',
    'match-other': '#ea5c0055',
    widget: '#f8f8f8',
    'widget-border': '#cecece',
    input: '#ffffff',
    accent: '#005fb8',
    keyword: '#0000ff',
    control: '#af00db',
    string: '#a31515',
    escape: '#ee0000',
    regexp: '#811f3f',
    number: '#098658',
    comment: '#008000',
    function: '#795e26',
    type: '#267f99',
    variable: '#001080',
    constant: '#0070c1',
    tag: '#800000',
    attribute: '#e50000',
    punctuation: '#3b3b3b',
    inserted: '#098658',
    deleted: '#a31515'
  }
} satisfies Record<CodeTheme, Record<string, string>>;

export type CodeColour = keyof (typeof PALETTES)['dark'];

/** The defaults, to put on the element around the code. */
export const codePalette = (theme: CodeTheme): CSSProperties =>
  Object.fromEntries(
    Object.entries(PALETTES[theme]).map(([name, value]) => [`--code-default-${name}`, value])
  ) as CSSProperties;

/** A host page can change any colour with `--code-<name>`, e.g. className='[--code-bg:#0b0f19]'. */
export const codeColour = (name: CodeColour): string => `var(--code-${name}, var(--code-default-${name}))`;
