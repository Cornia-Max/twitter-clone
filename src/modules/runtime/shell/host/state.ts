import { createSlice } from '@/kernel/slice';
import type { Id, Ms } from '@/contracts/common';

export interface FileAttr {
  mode?: number;
  /** Target of a symbolic link; the file itself holds the same text. */
  link?: string;
  /** Explicit modification time (touch -d, cp -p, tar), valid while the content written at `base` is current. */
  time?: { at: Ms; base: Ms };
  /** Nominal size of something whose bytes are not kept (model weights). */
  size?: number;
}

/** A server that keeps going without a terminal and comes back after the browser was closed. */
export interface Daemon {
  pid: number;
  user: string;
  /** Command line as shown by ps. */
  command: string;
  startedAt: Ms;
  /** Which program resumes it. */
  kind: string;
  data: Record<string, string>;
  /** Where nohup or a redirect sent its output. */
  logPath?: string;
}

export interface SavedPane {
  cwd: string;
  /** Last lines on the screen, with colours. */
  screen: string;
}
export interface SavedMux {
  name: string;
  kind: 'tmux' | 'screen';
  createdAt: Ms;
  windows: { name: string; panes: SavedPane[] }[];
  active: number;
}

export interface HostRecord {
  bootedAt: Ms;
  seeded: boolean;
  /** Packages added with apt/pkg, and tools that arrive through npm, pip or an installer script. */
  packages: Record<string, string>;
  pip: Record<string, string>;
  daemons: Daemon[];
  mux: SavedMux[];
  services: Record<string, 'active' | 'inactive'>;
  lastLogin?: Ms;
  aptUpdated?: boolean;
  /** Packages the player asked for by name; the rest came along as dependencies. */
  manual?: string[];
}

export const shellState = createSlice('shell', () => ({
  hosts: {} as Record<Id, HostRecord>
}));

export const shellAttrs = createSlice('shellAttrs', () => ({
  volumes: {} as Record<string, Record<string, FileAttr>>
}));

export function attrsOf(volume: string): Record<string, FileAttr> {
  return shellAttrs.get().volumes[volume] ?? {};
}

export function setAttr(volume: string, path: string, patch: FileAttr | null): void {
  if (!patch && !shellAttrs.get().volumes[volume]?.[path]) return;
  shellAttrs.set((s) => {
    const attrs = (s.volumes[volume] ??= {});
    if (patch) attrs[path] = { ...attrs[path], ...patch };
    else delete attrs[path];
  });
}

/** Everything known about files at or below a path that is going away. */
export function dropAttrs(volume: string, path: string): void {
  const attrs = attrsOf(volume);
  const doomed = Object.keys(attrs).filter(
    (p) => p === path || p.startsWith(path === '/' ? '/' : `${path}/`)
  );
  if (!doomed.length) return;
  shellAttrs.set((s) => {
    for (const p of doomed) delete s.volumes[volume][p];
  });
}
