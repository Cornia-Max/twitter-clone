import type { ITheme } from '@xterm/xterm';

export type TerminalTheme = ITheme;

/** The palette of the Linux console tradition that Termux, xterm and most web terminals start from. */
export const XTERM_COLORS: TerminalTheme = {
  foreground: '#ffffff',
  background: '#000000',
  cursor: '#ffffff',
  black: '#000000',
  red: '#cd0000',
  green: '#00cd00',
  yellow: '#cdcd00',
  blue: '#6495ed',
  magenta: '#cd00cd',
  cyan: '#00cdcd',
  white: '#e5e5e5',
  brightBlack: '#7f7f7f',
  brightRed: '#ff0000',
  brightGreen: '#00ff00',
  brightYellow: '#ffff00',
  brightBlue: '#5c5cff',
  brightMagenta: '#ff00ff',
  brightCyan: '#00ffff',
  brightWhite: '#ffffff'
};

/** What xterm.js draws when a page sets no theme: RunPod's and Vast.ai's web terminals. */
export const CONSOLE_DARK: TerminalTheme = {
  foreground: '#ffffff',
  background: '#000000',
  cursor: '#ffffff',
  selectionBackground: 'rgba(255, 255, 255, 0.3)',
  black: '#2e3436',
  red: '#cc0000',
  green: '#4e9a06',
  yellow: '#c4a000',
  blue: '#3465a4',
  magenta: '#75507b',
  cyan: '#06989a',
  white: '#d3d7cf',
  brightBlack: '#555753',
  brightRed: '#ef2929',
  brightGreen: '#8ae234',
  brightYellow: '#fce94f',
  brightBlue: '#729fcf',
  brightMagenta: '#ad7fa8',
  brightCyan: '#34e2e2',
  brightWhite: '#eeeeec'
};

/** The integrated terminal of VS Code, Dark Modern. */
export const VSCODE_DARK: TerminalTheme = {
  foreground: '#cccccc',
  background: '#181818',
  cursor: '#cccccc',
  selectionBackground: '#264f78',
  black: '#000000',
  red: '#cd3131',
  green: '#0dbc79',
  yellow: '#e5e510',
  blue: '#2472c8',
  magenta: '#bc3fbc',
  cyan: '#11a8cd',
  white: '#e5e5e5',
  brightBlack: '#666666',
  brightRed: '#f14c4c',
  brightGreen: '#23d18b',
  brightYellow: '#f5f543',
  brightBlue: '#3b8eea',
  brightMagenta: '#d670d6',
  brightCyan: '#29b8db',
  brightWhite: '#e5e5e5'
};

/** The same in Light Modern. */
export const VSCODE_LIGHT: TerminalTheme = {
  foreground: '#3b3b3b',
  background: '#f8f8f8',
  cursor: '#005fb8',
  selectionBackground: '#add6ff',
  black: '#000000',
  red: '#cd3131',
  green: '#107c10',
  yellow: '#949800',
  blue: '#0451a5',
  magenta: '#bc05bc',
  cyan: '#0598bc',
  white: '#555555',
  brightBlack: '#666666',
  brightRed: '#cd3131',
  brightGreen: '#14ce14',
  brightYellow: '#b5ba00',
  brightBlue: '#0451a5',
  brightMagenta: '#bc05bc',
  brightCyan: '#0598bc',
  brightWhite: '#a5a5a5'
};
