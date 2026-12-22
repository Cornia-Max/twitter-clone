import { createSlice } from '@/kernel/slice';
import type { Id, Ms } from '@/contracts/common';
import type { CodeDiagnostic } from '@/ui/code-editor';
import type { Query } from './search';
import type { Copilot, Draft, Folder, Layout, PanelView, Settings, SideView } from './types';

export const DEFAULTS: Settings = {
  theme: 'auto',
  fontSize: 14,
  tabSize: 4,
  wordWrap: false,
  minimap: true,
  lineNumbers: true,
  autoSave: 'off',
  trimOnSave: false,
  terminalFontSize: 14,
  confirmDelete: true,
  confirmSync: true,
  welcome: true,
  inlineSuggest: true
};

/** Everything a window comes back with after a reload. */
export const code = createSlice(
  'vscode',
  () => ({
    folder: null as Folder | null,
    recent: [] as Folder[],
    /** By folder id; '' for a window without one. */
    layouts: {} as Record<string, Layout>,
    side: 'explorer' as SideView,
    sideOpen: true,
    sideWidth: 300,
    panel: 'terminal' as PanelView,
    panelOpen: false,
    panelHeight: 240,
    chatOpen: false,
    settings: DEFAULTS,
    /** Own shortcuts, by command. */
    keys: {} as Record<string, string>,
    /** Unsaved text by "<volume>:<path>". */
    drafts: {} as Record<string, Draft>,
    recentCommands: [] as string[],
    recentFiles: {} as Record<string, string[]>,
    disabled: [] as string[],
    messages: {} as Record<string, string>,
    inlineDiff: false,
    copilot: { on: false, month: '', chats: 0, completions: 0 } as Copilot
  }),
  { compact: (s) => ({ ...s, recent: s.recent.slice(0, 12) }) }
);

export interface Notice {
  id: Id;
  at: Ms;
  severity: 'info' | 'warning' | 'error';
  text: string;
  source?: string;
  actions: { label: string; run: () => void }[];
  /** Only in the bell's list any more. */
  hidden?: boolean;
  busy?: boolean;
}
export interface Term {
  id: Id;
  name: string;
}
export interface OutputLine {
  channel: string;
  text: string;
}

/** What only this page load knows. */
export const live = createSlice(
  'vscode_live',
  () => ({
    notices: [] as Notice[],
    /** Open terminals by folder id. */
    terms: {} as Record<string, Term[]>,
    activeTerm: {} as Record<string, Id>,
    output: [] as OutputLine[],
    channel: 'Git',
    cursor: null as { line: number; column: number; selected: number } | null,
    /** On a phone the side bar covers the editor. */
    drawer: false,
    /** The explorer shows a field for the name of a new file or folder. */
    create: null as 'file' | 'dir' | null,
    search: { text: '', caseSensitive: false, word: false, regex: false, include: '', exclude: '' } as Query,
    /** What was cut or copied in the explorer. */
    clip: null as { volume: string; path: string; cut: boolean } | null,
    replaceOpen: false,
    /** Goes up when the search field should take the focus. */
    searchFocus: 0,
    problems: {} as Record<string, CodeDiagnostic[]>
  }),
  { persist: false }
);

export const EMPTY: Layout = { groups: [{ tabs: [], active: null }], focused: 0, open: [] };
export const folderId = (): string => code.get().folder?.id ?? '';
export const layoutOf = (s = code.get()): Layout => s.layouts[s.folder?.id ?? ''] ?? EMPTY;

export function log(channel: string, text: string): void {
  live.set((s) => {
    s.output.push({ channel, text });
    if (s.output.length > 2000) s.output.splice(0, 500);
  });
}
