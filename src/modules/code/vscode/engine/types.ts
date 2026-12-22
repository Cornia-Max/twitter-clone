import type { Id, Ms } from '@/contracts/common';

/** A directory that is open in the window, and how a shell reaches it. */
export interface Folder {
  id: string;
  name: string;
  volume: string;
  /** Path of the folder on its volume. */
  root: string;
  machineId?: Id;
  /** Where a shell on that machine sees the volume: '/workspace', '/storage/emulated/0', '' for a container disk. */
  mount: string;
  user: string;
  host: string;
  /** 'SSH: old-gold-otter' in the title and the status bar. */
  remote?: string;
}

export type Tab =
  | { id: string; kind: 'file'; path: string; preview?: boolean }
  /** What a file was in a commit or in the index, against what it is now. */
  | { id: string; kind: 'diff'; path: string; from: string; to: string; label: string; preview?: boolean }
  | { id: string; kind: 'web' | 'markdown'; path: string; preview?: boolean }
  | { id: string; kind: 'extension'; extension: string; preview?: boolean }
  | { id: string; kind: 'welcome' | 'settings' | 'keys'; preview?: boolean };

export interface Group {
  tabs: Tab[];
  active: string | null;
}
export interface Layout {
  groups: Group[];
  focused: number;
  /** Directories that are unfolded in the explorer. */
  open: string[];
}

export type SideView = 'explorer' | 'search' | 'scm' | 'run' | 'remote' | 'extensions';
export type PanelView = 'problems' | 'output' | 'terminal';
export type ThemeId =
  'auto' | 'dark-modern' | 'light-modern' | 'monokai' | 'high-contrast' | 'solarized-light';

export interface Settings {
  theme: ThemeId;
  fontSize: number;
  tabSize: number;
  wordWrap: boolean;
  minimap: boolean;
  lineNumbers: boolean;
  autoSave: 'off' | 'afterDelay' | 'onFocusChange';
  trimOnSave: boolean;
  terminalFontSize: number;
  confirmDelete: boolean;
  confirmSync: boolean;
  welcome: boolean;
  inlineSuggest: boolean;
}

export interface Draft {
  text: string;
  /** What was on the disk when typing began, to notice that somebody else wrote the file. */
  base: string;
  at: Ms;
}

export interface Copilot {
  /** The player switched AI features on. */
  on: boolean;
  proUntil?: Ms;
  proId?: Id;
  /** The month the counters are for, '2026-12'. */
  month: string;
  chats: number;
  completions: number;
}
